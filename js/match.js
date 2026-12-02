/* The index, and the search over it.

   data/index.bin is an Int8 matrix of 128-d face descriptors, stride 128, in
   photo order. Quantised as q = round(d / scale * 127) against one global
   scale stored in the manifest, computed from the actual data at build time
   so it adapts rather than assuming a range.

   Measured on real descriptors, components reach ±0.55, giving a step of
   0.0043; across 253 real pairs the resulting distance error came out at a
   mean of 0.0011 and a worst case of 0.0042. Against thresholds of 0.45-0.68
   that is free, and it cuts the download 4x: ~900KB for 7000 faces instead of
   3.6MB of Float32.

   Which photo a face belongs to is implicit: photos[i].faces is consumed in
   order, so there is no per-face JSON. We expand that into a lookup once at
   load time and then never think about it again. */

const Match = (() => {
  const CACHE = "mphotos-index-v1";
  let state = null;

  async function fetchWithProgress(url, onProgress) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} → ${r.status}`);
    const total = Number(r.headers.get("content-length")) || 0;
    if (!r.body || !total || !onProgress) return { res: r, buf: await r.arrayBuffer() };
    const chunks = [];
    let got = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress(got / total);
    }
    const buf = new Uint8Array(got);
    let at = 0;
    for (const c of chunks) { buf.set(c, at); at += c.length; }
    return { res: r, buf: buf.buffer };
  }

  /* index.bin is immutable for a given build, so it is worth keeping in the
     Cache API — keyed by the manifest's builtAt, which makes a re-index bust it
     on its own. The models beside it are covered by immutable HTTP caching from
     netlify.toml instead, since face-api fetches those itself. */
  async function loadBinary(url, version, onProgress) {
    let cache = null;
    const key = `${url}?v=${encodeURIComponent(version || "0")}`;
    try {
      cache = await caches.open(CACHE);
      const hit = await cache.match(key);
      if (hit) return hit.arrayBuffer();
    } catch (e) { /* private window, or no secure context — just fetch it */ }

    const { buf } = await fetchWithProgress(url, onProgress);
    try {
      if (cache) {
        const keys = await cache.keys();
        await Promise.all(keys.map(k => cache.delete(k)));   // drop older builds
        await cache.put(key, new Response(buf.slice(0)));
      }
    } catch (e) {}
    return buf;
  }

  async function load(onProgress) {
    if (state) return state;

    const mr = await fetch(PHOTOS.manifestUrl, { cache: "no-cache" });
    if (!mr.ok) throw new Error(`No index yet (manifest ${mr.status}). Build one with admin.html.`);
    const man = await mr.json();
    if (!man.photos?.length) throw new Error("The index is empty — re-run admin.html.");
    /* A descriptor only means something against the net that produced it. If the
       index was built with a different recognition model, every distance would be
       quietly meaningless — better to refuse than to show someone wrong photos. */
    if (man.model && man.model !== MODEL_ID) {
      throw new Error(`The index was built with ${man.model}, this page expects ${MODEL_ID}. Rebuild it.`);
    }

    const buf = await loadBinary(PHOTOS.indexUrl, man.builtAt, onProgress);
    const dims = man.dims || 128;
    const q = new Int8Array(buf);
    const faceCount = Math.floor(q.length / dims);
    if (man.faceCount && man.faceCount !== faceCount) {
      throw new Error(`index.bin holds ${faceCount} faces, manifest claims ${man.faceCount} — rebuild.`);
    }

    // Dequantise once into one flat Float32Array (~3.6MB for 7000 faces).
    const k = (man.scale || 1) / 127;
    const vectors = new Float32Array(q.length);
    for (let i = 0; i < q.length; i++) vectors[i] = q[i] * k;

    // Face index → photo index, and where each photo's faces begin.
    const owner = new Int32Array(faceCount);
    const start = new Int32Array(man.photos.length);
    let at = 0;
    man.photos.forEach((p, pi) => {
      start[pi] = at;
      for (let j = 0; j < (p.faces || 0) && at < faceCount; j++) owner[at++] = pi;
    });

    state = { man, photos: man.photos, dims, faceCount, vectors, owner, start };
    return state;
  }

  /* Compare every indexed face against every selfie and keep the closest, then
     reduce faces to photos keeping each photo's best. Distances stay squared
     through the hot loop — ordering is identical and it saves 7000 sqrts.

     7000 faces x 128 dims is ~900K multiply-adds per selfie: a millisecond or
     two. There is no need for an approximate index at this size, and the result
     is sorted once, nearest first, and the page renders it as it comes. */
  function search(queries) {
    if (!state) throw new Error("index not loaded");
    const { dims, faceCount, vectors, owner, start, photos } = state;
    const n = photos.length;
    const best = new Float32Array(n).fill(Infinity);
    const bestFace = new Int32Array(n).fill(-1);

    for (let f = 0; f < faceCount; f++) {
      const off = f * dims;
      let lo = Infinity;
      for (const q of queries) {
        let s = 0;
        for (let d = 0; d < dims; d++) {
          const t = vectors[off + d] - q[d];
          s += t * t;
        }
        if (s < lo) lo = s;
      }
      const p = owner[f];
      if (lo < best[p]) { best[p] = lo; bestFace[p] = f; }
    }

    const cut = PHOTOS.thresholds.maybe ** 2;
    const hits = [];
    for (let p = 0; p < n; p++) {
      if (best[p] > cut) continue;
      const photo = photos[p];
      const local = bestFace[p] - start[p];
      hits.push({
        photo,
        dist: Math.sqrt(best[p]),
        box: photo.boxes ? photo.boxes.slice(local * 4, local * 4 + 4) : null,
      });
    }
    hits.sort((a, b) => a.dist - b.dist);
    return hits;
  }

  const band = d => (d <= PHOTOS.thresholds.strong ? "strong"
    : d <= PHOTOS.thresholds.likely ? "likely" : "maybe");

  const stats = () => state && {
    photos: state.photos.length, faces: state.faceCount, builtAt: state.man.builtAt,
  };

  return { load, search, band, stats };
})();
