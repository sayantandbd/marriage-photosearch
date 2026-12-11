/* Screens, the results grid and the lightbox.

   The two big downloads — ~7MB of models and ~900KB of index — start the moment
   the page loads, in parallel, long before anyone has framed a selfie. By the
   time a guest has taken one, the wait is usually already over. */

(() => {
  const $ = id => document.getElementById(id);

  const S = { shots: [], hits: [], view: [], at: 0, mode: PHOTOS.defaultMode || "strict" };

  /* ── Paper grain, made once on a canvas (as on the invitation) ────────── */
  function makeGrain() {
    const c = Object.assign(document.createElement("canvas"), { width: 180, height: 180 });
    const x = c.getContext("2d");
    const img = x.createImageData(180, 180);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = 43; img.data[i + 1] = 15; img.data[i + 2] = 12;
      img.data[i + 3] = Math.random() < .5 ? Math.random() * 16 : 0;
    }
    x.putImageData(img, 0, 0);
    document.documentElement.style.setProperty("--grain", `url(${c.toDataURL()})`);
  }

  /* ── Screens ─────────────────────────────── */
  const screens = { pick: "stepPick", busy: "stepBusy", res: "stepRes" };
  function show(name) {
    for (const [k, id] of Object.entries(screens)) $(id).hidden = k !== name;
    if (name !== "pick") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setStage(stage, state, pct) {
    const li = $("stages").querySelector(`[data-stage="${stage}"]`);
    if (!li) return;
    li.dataset.state = state;
    li.querySelector(".busy-pct").textContent =
      pct == null ? "" : `${Math.round(pct * 100)}%`;
  }
  const setBar = v => { $("bar").style.width = `${Math.max(0, Math.min(1, v)) * 100}%`; };

  /* ── Preload, straight away ─────────────────────────────── */
  let modelsP = null, indexP = null;
  const ready = (msg, set) => {
    const el = $("ready");
    el.textContent = msg;
    if (set) el.dataset.state = "set"; else delete el.dataset.state;
  };

  function preload() {
    /* Say what is happening. Without this, a guest who picks a selfie in the
       first few seconds just watches a button sit there while 7MB arrives. */
    ready("Getting ready — about 7MB of face models, once per device.");
    modelsP = Engine.loadGuestModels().then(
      () => { setStage("models", "done"); return true; },
      e => {
        console.error(e);
        ready("The face models could not be loaded. A reload usually fixes it.");
        throw new Error("The face models could not be loaded.");
      },
    );
    indexP = Match.load(p => { setStage("index", "run", p); setBar(p * .9); }).then(
      v => { setStage("index", "done"); setBar(.9); return v; },
    );
    indexP.catch(() => {});       // surfaced when the guest actually searches

    // Only call it ready once both are in — a missing index still counts as
    // settled, because that failure gets its own message when they search.
    Promise.allSettled([modelsP, indexP]).then(([m]) => {
      if (m.status === "fulfilled") ready("Ready.", true);
    });
  }

  /* ── Step 1 · collecting selfies ─────────────────────────────── */
  const err = msg => { const p = $("pickErr"); p.hidden = !msg; p.textContent = msg || ""; };

  function drawChips() {
    const wrap = $("shots");
    wrap.innerHTML = "";
    S.shots.forEach((s, i) => {
      const fig = document.createElement("figure");
      fig.className = "shot-chip polaroid";
      fig.style.setProperty("--r", `${(i % 2 ? 1 : -1) * (1.5 + i)}deg`);
      const img = document.createElement("img");
      img.src = s.thumb;
      img.alt = `Your photo ${i + 1}`;
      const cap = document.createElement("figcaption");
      cap.className = "cap";
      cap.textContent = i === 0 ? "you" : `and ${i + 1}`;
      const del = document.createElement("button");
      del.className = "shot-del";
      del.innerHTML = "✕";
      del.setAttribute("aria-label", `Remove photo ${i + 1}`);
      del.onclick = () => { S.shots.splice(i, 1); drawChips(); };
      fig.append(img, cap, del);
      wrap.append(fig);
    });
    $("goWrap").hidden = !S.shots.length;
    $("btnCam").textContent = S.shots.length ? "Add another angle" : "Take a selfie";
    const full = S.shots.length >= PHOTOS.maxSelfies;
    $("btnCam").disabled = full;
    $("btnFile").disabled = full;
  }

  // A canvas or File in, a descriptor on the pile out.
  async function addShot(source) {
    err("");
    const busyLabel = $("btnCam").textContent;
    $("btnCam").textContent = "Reading your face…";
    try {
      await modelsP;
      const canvas = source instanceof HTMLCanvasElement
        ? source
        : await Engine.decode(source, 1280);
      const face = await Engine.embedOne(canvas);
      if (!face) {
        err("We could not find a face in that one. Try a brighter, front-facing photo.");
        return;
      }
      // A thumbnail cropped to the detected face, so the chip shows what matched.
      const [bx, by, bw, bh] = face.box;
      const pad = bw * .35;
      const t = Object.assign(document.createElement("canvas"), { width: 180, height: 180 });
      t.getContext("2d").drawImage(
        canvas,
        Math.max(0, bx - pad), Math.max(0, by - pad), bw + pad * 2, bh + pad * 2,
        0, 0, 180, 180,
      );
      S.shots.push({ descriptor: face.descriptor, thumb: t.toDataURL("image/jpeg", .82) });
      if (face.extra > 0) err("That photo had more than one face — we used the largest.");
      drawChips();
    } catch (e) {
      console.error(e);
      err(e.message || "That photo could not be read.");
    } finally {
      $("btnCam").textContent = busyLabel;
      drawChips();
    }
  }

  /* ── Step 2 → 3 · search ─────────────────────────────── */
  async function run() {
    show("busy");
    setStage("models", "run");
    setStage("index", "run");
    setBar(.05);
    try {
      await modelsP;
      await indexP;
      setStage("match", "run");
      const t0 = performance.now();
      S.hits = Match.search(S.shots.map(s => s.descriptor));
      setStage("match", "done");
      setBar(1);
      console.info(`matched ${Match.stats().faces} faces in ${(performance.now() - t0).toFixed(1)}ms`);
      /* Each new search opens on the default band, but Strict with fewer than
         `balancedBelow` photos looks too thin, so open on Balanced instead.
         The guest can still switch back. */
      S.mode = PHOTOS.defaultMode || "strict";
      if (S.mode === "wide" && !PHOTOS.showWide) S.mode = "balanced";
      if (S.mode === "strict" &&
          S.hits.filter(h => h.dist <= PHOTOS.thresholds.strong).length < (PHOTOS.balancedBelow ?? 5)) {
        S.mode = "balanced";
      }
      render();
      show("res");
    } catch (e) {
      console.error(e);
      show("pick");
      err(e.message || "Something went wrong. Please try again.");
    }
  }

  /* ── Step 3 · results ─────────────────────────────── */
  function tile(hit, list, i) {
    const a = document.createElement("button");
    a.className = "tile";
    a.type = "button";
    const img = document.createElement("img");
    img.loading = "lazy";
    img.decoding = "async";
    img.src = Drive.displayUrl(hit.photo.id, 600);
    img.alt = hit.photo.name || "A photo from the wedding";
    img.onload = () => img.classList.add("in");
    a.append(img);
    /* Only Wide reaches this band, the hits closest to the stranger floor,
       so those tiles say so. */
    if (Match.band(hit.dist) === "maybe") {
      const b = document.createElement("span");
      b.className = "tile-badge";
      b.textContent = "maybe you";
      a.append(b);
    }
    a.onclick = () => openLb(list, i);
    return a;
  }

  function render() {
    /* The search already stops at the widest band; Strict and Balanced trim it
       back to `strong` and `likely`, so switching never re-runs the match. */
    const cutFor = m => m === "strict" ? PHOTOS.thresholds.strong
      : m === "balanced" ? PHOTOS.thresholds.likely : Infinity;
    /* Hits arrive sorted closest first, so each mode keeps its best
       `maxPhotos` and drops the rest. */
    const cap = m => (PHOTOS.maxPhotos || {})[m] ?? Infinity;
    const within = m => S.hits.filter(h => h.dist <= cutFor(m)).slice(0, cap(m));
    if (!PHOTOS.showWide && S.mode === "wide") S.mode = "balanced";
    const all = within(S.mode);
    S.view = all;

    for (const b of $("mode").querySelectorAll(".mode-opt")) {
      b.setAttribute("aria-checked", String(b.dataset.mode === S.mode));
      if (b.dataset.mode === "wide") b.hidden = !PHOTOS.showWide;
    }
    const next = { strict: "balanced", balanced: PHOTOS.showWide ? "wide" : null }[S.mode];
    const extra = next ? within(next).length - all.length : 0;
    const label = { balanced: "Balanced", wide: "Wide" }[next];
    $("modeNote").textContent = S.mode === "wide"
      ? "Wide adds the less certain matches, marked “maybe you”."
      : extra ? `${label} would show ${extra} more possible ${extra === 1 ? "match" : "matches"}.`
      : S.mode === "strict" ? "Only your closest matches." : "";

    // "Found you in 0 photos" reads badly; the empty block below says it better.
    $("resHead").hidden = !all.length;
    $("resCount").textContent = all.length;
    $("resSub").textContent = all.length === 1 ? "photo of you" : "photos of you";

    const g = $("grid");
    g.innerHTML = "";
    all.forEach((h, i) => g.append(tile(h, all, i)));

    $("empty").hidden = all.length > 0;

    if (PHOTOS.folderId) {
      const a = $("btnAlbum");
      a.hidden = false;
      a.href = Drive.folderUrl(PHOTOS.folderId);
      a.target = "_blank";
      a.rel = "noopener";
    }
  }

  /* ── Lightbox ─────────────────────────────── */
  function placeBox() {
    const hit = S.view[S.at];
    const box = $("lbBox"), img = $("lbImg");
    if (!hit?.box || !img.clientWidth) { box.hidden = true; return; }
    // Boxes were recorded against the downscaled canvas admin.js detected on,
    // whose size is in the manifest, so this is a straight ratio.
    const iw = hit.photo.iw || PHOTOS.indexWidth;
    const k = img.clientWidth / iw;
    const [x, y, w, h] = hit.box;
    Object.assign(box.style, {
      left: `${img.offsetLeft + x * k}px`,
      top: `${img.offsetTop + y * k}px`,
      width: `${w * k}px`,
      height: `${h * k}px`,
    });
    box.hidden = false;
  }

  function paintLb() {
    const hit = S.view[S.at];
    if (!hit) return;
    const img = $("lbImg");
    $("lbBox").hidden = true;
    img.classList.remove("swap");
    img.src = Drive.displayUrl(hit.photo.id, 1600);
    img.alt = hit.photo.name || "A photo from the wedding";
    void img.offsetWidth;
    img.classList.add("swap");
    // A cached photo may already be complete, in which case no load event comes.
    img.onload = placeBox;
    if (img.complete && img.naturalWidth) placeBox();
    $("lbCount").textContent = `${S.at + 1} / ${S.view.length}`;
    const d = $("lbDown");
    d.href = Drive.downloadUrl(hit.photo.id);
    d.setAttribute("download", hit.photo.name || "photo.jpg");
  }

  function openLb(list, i) {
    S.view = list; S.at = i;
    paintLb();
    $("lb").showModal();
  }
  const step = n => { S.at = (S.at + n + S.view.length) % S.view.length; paintLb(); };

  /* ── Wire up ─────────────────────────────── */
  function init() {
    makeGrain();
    Alpona?.mount?.();
    preload();
    drawChips();

    $("btnCam").onclick = async () => {
      if (!Camera.supported()) { const f = await Camera.pick(true); if (f) addShot(f); return; }
      const r = await Camera.capture();
      if (r === "file") { const f = await Camera.pick(true); if (f) addShot(f); }
      else if (r) addShot(r);
    };
    $("btnFile").onclick = async () => { const f = await Camera.pick(false); if (f) addShot(f); };
    $("btnGo").onclick = run;
    $("btnAgain").onclick = () => { show("pick"); err(""); };
    for (const b of $("mode").querySelectorAll(".mode-opt")) {
      b.onclick = () => { if (S.mode !== b.dataset.mode) { S.mode = b.dataset.mode; render(); } };
    }

    // Drop zone, plus paste for anyone on a laptop.
    const drop = $("drop");
    const over = on => e => { e.preventDefault(); drop.classList.toggle("over", on); };
    drop.addEventListener("dragover", over(true));
    drop.addEventListener("dragleave", over(false));
    drop.addEventListener("drop", e => {
      over(false)(e);
      const f = [...(e.dataTransfer?.files || [])].find(f => f.type.startsWith("image/"));
      if (f) addShot(f);
    });
    window.addEventListener("paste", e => {
      if ($("stepPick").hidden) return;
      const f = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith("image/"));
      if (f) addShot(f);
    });

    $("lbPrev").onclick = () => step(-1);
    $("lbNext").onclick = () => step(1);
    $("lbClose").onclick = () => $("lb").close();
    $("lb").addEventListener("keydown", e => {
      if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
    });
    window.addEventListener("resize", placeBox);

    let sx = 0;
    $("lb").addEventListener("touchstart", e => { sx = e.touches[0].clientX; }, { passive: true });
    $("lb").addEventListener("touchend", e => {
      const dx = e.changedTouches[0].clientX - sx;
      if (Math.abs(dx) > 48) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
