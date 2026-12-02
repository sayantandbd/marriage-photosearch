/* The one-time index builder.

   Run this once, from the deployed site or a local server, and drop the two
   files it hands back into data/. Guests never come here.

   Shape of the run: fetches go four at a time, because the network is the slow
   part, but detection is serialised behind a lock — the TF.js WebGL backend is
   not safely reentrant, and overlapping detections corrupt results rather than
   speeding anything up. Progress is written to IndexedDB after every photo, so
   a closed tab costs one photo instead of the whole album. */

/* MODEL_ID comes from js/config.js, shared with the guest page. */
/* Wider than it looks like it needs to be, on purpose — but not because big
   faces embed better (measured, they do not: same-person distance is flat at
   0.28-0.31 from 40px to 100px+). It is because faces under MIN_FACE get thrown
   away, and a wider index puts more of the album's faces above that line. A
   wedding original is 4000-6000px, so 2048 rescues background and group-shot
   faces that 1600 would drop, for one extra pass of one-time bandwidth.
   Keep js/config.js indexWidth equal to this. */
const INDEX_WIDTH = 2048;
const MIN_FACE = 48;             // see Engine.embedAll — below this is noise
const FETCH_AT_ONCE = 4;
const DIMS = 128;

(() => {
  const $ = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let stopped = false;

  /* ── Log and stats ─────────────────────────────── */
  function log(msg, bad) {
    const line = document.createElement("div");
    if (bad) line.className = "bad";
    line.innerHTML = msg;
    const box = $("admLog");
    box.append(line);
    while (box.childElementCount > 400) box.firstElementChild.remove();
    box.scrollTop = box.scrollHeight;
  }
  const stat = (k, v) => { $(`st-${k}`).textContent = v; };

  /* ── IndexedDB: the resumable scratch pad ─────────────────────────────── */
  const DB = "mphotos-admin";
  function open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains("faces")) db.createObjectStore("faces", { keyPath: "id" });
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  function tx(db, store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const out = fn(t.objectStore(store));
      t.oncomplete = () => res(out?.result ?? out);
      t.onerror = () => rej(t.error);
    });
  }
  const put = (db, rec) => tx(db, "faces", "readwrite", s => s.put(rec));
  const allRecs = db => tx(db, "faces", "readonly", s => s.getAll());
  const keys = db => tx(db, "faces", "readonly", s => s.getAllKeys());
  const setMeta = (db, k, v) => tx(db, "meta", "readwrite", s => s.put(v, k));
  const getMeta = (db, k) => tx(db, "meta", "readonly", s => s.get(k));
  const wipe = db => tx(db, "faces", "readwrite", s => s.clear());

  /* ── Pull one photo's pixels ───────────────────────────────
     Walks the fallback chain from drive.js: the CORS-open resized copy first,
     the official thumbnail token next, the full original last. */
  async function grab(file, key) {
    const urls = Drive.detectUrls(file, INDEX_WIDTH, key);
    for (const url of urls) {
      for (let a = 0; a < 3; a++) {
        if (stopped) return null;
        try {
          const r = await fetch(url);
          if (r.status === 429 || r.status >= 500) { await sleep(500 * 2 ** a); continue; }
          if (!r.ok) break;
          const blob = await r.blob();
          if (!blob.type.startsWith("image/")) break;
          return blob;
        } catch (e) {
          await sleep(400 * 2 ** a);
        }
      }
    }
    return null;
  }

  // Serialise the detector; let the fetches race.
  function makeLock() {
    let last = Promise.resolve();
    return fn => {
      const next = last.then(() => fn());
      last = next.then(() => {}, () => {});
      return next;
    };
  }

  async function pool(items, n, fn) {
    let i = 0;
    await Promise.all(Array.from({ length: n }, async () => {
      while (i < items.length && !stopped) {
        const k = i++;
        await fn(items[k], k);
      }
    }));
  }

  /* ── The run ─────────────────────────────── */
  async function start(resume) {
    stopped = false;
    const folderId = Drive.parseFolderId($("folder").value);
    const key = $("key").value.trim();
    if (!folderId) return log("That does not look like a Drive folder link or id.", true);
    if (!key) return log("An API key is needed to list the folder.", true);
    localStorage.setItem("mphotos-key", key);
    localStorage.setItem("mphotos-folder", folderId);

    $("btnStart").disabled = true;
    $("btnResume").disabled = true;
    $("btnStop").disabled = false;
    $("btnSave").disabled = true;

    const db = await open();
    if (!resume) { await wipe(db); log("Starting a fresh pass."); }
    await setMeta(db, "folderId", folderId);

    try {
      log("Loading the face models…");
      await Engine.loadAdminModels();
      log(`Models ready on <b>${await Engine.ready()}</b>.`);

      log("Listing the folder…");
      const files = await Drive.listImages(folderId, key, p => stat("found", p.found));
      log(`Found <b>${files.length}</b> JPEGs.`);
      if (files.skipped) log(`Ignored <b>${files.skipped}</b> non-JPEG files — only .jpg and .jpeg are indexed.`);
      stat("found", files.length);
      if (!files.length) throw new Error("No .jpg or .jpeg files in that folder — is it shared with 'anyone with the link'?");

      const done = new Set(await keys(db));
      const todo = files.filter(f => !done.has(f.id));
      if (done.size) log(`Skipping <b>${done.size}</b> already indexed.`);

      const lock = makeLock();
      const t0 = performance.now();
      let n = 0, faces = 0, bad = 0, tiny = 0;
      // Faces already banked from an earlier pass count towards the readout.
      for (const r of await allRecs(db)) faces += r.faces.length;
      stat("faces", faces);

      await pool(todo, FETCH_AT_ONCE, async file => {
        const blob = await grab(file, key);
        if (!blob) {
          bad++; stat("failed", bad);
          log(`could not fetch ${file.name}`, true);
          await put(db, { id: file.id, name: file.name, w: file.w, h: file.h, iw: 0, ih: 0, faces: [] });
          return;
        }
        try {
          await lock(async () => {
            const canvas = await Engine.decode(blob, INDEX_WIDTH);
            const { faces: found, skipped } = await Engine.embedAll(canvas, MIN_FACE);
            faces += found.length;
            tiny += skipped;
            await put(db, {
              id: file.id, name: file.name, w: file.w, h: file.h,
              iw: canvas.width, ih: canvas.height,
              faces: found.map(f => ({ d: f.descriptor, box: f.box })),
            });
          });
        } catch (e) {
          bad++; stat("failed", bad);
          log(`failed on ${file.name}: ${e.message}`, true);
          await put(db, { id: file.id, name: file.name, w: file.w, h: file.h, iw: 0, ih: 0, faces: [] });
        }
        n++;
        stat("done", `${done.size + n}`);
        stat("faces", faces);
        stat("tiny", tiny);
        const per = (performance.now() - t0) / n;
        const left = Math.max(0, todo.length - n);
        stat("eta", left ? `${Math.ceil((left * per) / 1000 / 60)}m` : "—");
        $("bar").style.width = `${((done.size + n) / files.length) * 100}%`;
      });

      log(stopped ? "Stopped. Resume picks up where this left off." : "<b>Pass complete.</b>");
      if (tiny) log(`Skipped <b>${tiny}</b> faces under ${MIN_FACE}px — too small to match on.`);
      $("btnSave").disabled = false;
    } catch (e) {
      console.error(e);
      log(e.message, true);
    } finally {
      $("btnStart").disabled = false;
      $("btnResume").disabled = false;
      $("btnStop").disabled = true;
    }
  }

  /* ── Export ───────────────────────────────
     Photos with no face are dropped: they can never match, and in a wedding
     album the decor and food shots are a large slice of the folder. */
  async function save(asFloat) {
    const db = await open();
    const recs = (await allRecs(db)).filter(r => r.faces?.length);
    recs.sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { numeric: true }));
    if (!recs.length) return log("Nothing to save yet.", true);

    let scale = 0, count = 0;
    for (const r of recs) for (const f of r.faces) {
      count++;
      for (let i = 0; i < DIMS; i++) scale = Math.max(scale, Math.abs(f.d[i]));
    }
    scale = scale || 1;

    const bin = asFloat ? new Float32Array(count * DIMS) : new Int8Array(count * DIMS);
    const k = 127 / scale;
    let at = 0;
    const photos = recs.map(r => {
      for (const f of r.faces) {
        for (let i = 0; i < DIMS; i++) {
          bin[at * DIMS + i] = asFloat ? f.d[i] : Math.max(-127, Math.min(127, Math.round(f.d[i] * k)));
        }
        at++;
      }
      return {
        id: r.id, name: r.name, w: r.w, h: r.h, iw: r.iw, ih: r.ih,
        faces: r.faces.length,
        boxes: r.faces.flatMap(f => f.box),
      };
    });

    const manifest = {
      version: 1,
      builtAt: new Date().toISOString(),
      folderId: await getMeta(db, "folderId"),
      model: MODEL_ID,
      scale, dims: DIMS, faceCount: count,
      indexWidth: INDEX_WIDTH, minFace: MIN_FACE,
      photos,
    };

    drop(asFloat ? "index.f32.bin" : "index.bin", new Blob([bin]));
    if (!asFloat) drop("manifest.json", new Blob([JSON.stringify(manifest)], { type: "application/json" }));
    log(`Saved <b>${photos.length}</b> photos and <b>${count}</b> faces · scale ${scale.toFixed(4)} · ${(bin.byteLength / 1024).toFixed(0)}KB`);
  }

  function drop(name, blob) {
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob), download: name,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ── Wire up ─────────────────────────────── */
  window.addEventListener("DOMContentLoaded", async () => {
    $("key").value = localStorage.getItem("mphotos-key") || "";
    $("folder").value = localStorage.getItem("mphotos-folder") || "";
    $("btnStart").onclick = () => start(false);
    $("btnResume").onclick = () => start(true);
    $("btnStop").onclick = () => { stopped = true; log("Stopping after the photos in flight…"); };
    $("btnSave").onclick = () => save(false);
    $("btnSaveF32").onclick = () => save(true);

    try {
      const db = await open();
      const n = (await keys(db)).length;
      if (n) {
        log(`A previous pass left <b>${n}</b> photos indexed. "Resume" continues it; "Start fresh" clears it.`);
        $("btnSave").disabled = false;
        stat("done", n);
      }
    } catch (e) { /* first visit */ }
  });
})();
