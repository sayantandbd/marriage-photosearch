/* Face detection and embedding, on this device. A thin layer over the global
   `faceapi` from js/vendor/face-api.js.

   The indexer and the guest page MUST share the same recognition net and the
   same 68-point landmark net: a descriptor only means anything relative to the
   model that produced it, and the landmarks decide how the crop is aligned
   before embedding. Detectors may differ — a detector only draws the box — so
   admin loads the heavy SSD MobileNet for small faces buried in group shots
   while guests load the 193KB tiny detector for one clear selfie. */

const Engine = (() => {
  const DIR = "models";
  let backend = null;

  async function ready() {
    if (backend) return backend;
    try {
      await faceapi.tf.setBackend("webgl");
      await faceapi.tf.ready();
    } catch (e) {
      await faceapi.tf.setBackend("cpu");
      await faceapi.tf.ready();
    }
    backend = faceapi.tf.getBackend();
    return backend;
  }

  // Shared by both sides. ~6.8MB, and the reason the guest page starts
  // fetching the moment it loads rather than when a selfie is picked.
  const loadShared = () => Promise.all([
    faceapi.nets.faceLandmark68Net.loadFromUri(DIR),
    faceapi.nets.faceRecognitionNet.loadFromUri(DIR),
  ]);

  async function loadGuestModels() {
    await ready();
    await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(DIR), loadShared()]);
  }

  async function loadAdminModels() {
    await ready();
    await Promise.all([faceapi.nets.ssdMobilenetv1.loadFromUri(DIR), loadShared()]);
  }

  // face-api takes an element, not an ImageBitmap, and we want a known width
  // anyway so the boxes we store land in a predictable coordinate space.
  function toCanvas(source, maxWidth) {
    const sw = source.width || source.videoWidth;
    const sh = source.height || source.videoHeight;
    const scale = maxWidth && sw > maxWidth ? maxWidth / sw : 1;
    const c = Object.assign(document.createElement("canvas"), {
      width: Math.round(sw * scale),
      height: Math.round(sh * scale),
    });
    c.getContext("2d", { alpha: false }).drawImage(source, 0, 0, c.width, c.height);
    return c;
  }

  /* Phone photos are usually stored rotated, with the upright orientation only
     in their EXIF, so the orientation hint matters. Not every Safari honours the
     options argument, and some older ones lack createImageBitmap entirely, so
     fall back twice rather than losing the selfie: plain createImageBitmap, then
     an <img>, which applies EXIF orientation itself. */
  async function decode(blobOrFile, maxWidth) {
    if (typeof createImageBitmap === "function") {
      for (const opts of [{ imageOrientation: "from-image" }, undefined]) {
        try {
          const bmp = await createImageBitmap(blobOrFile, opts);
          const c = toCanvas(bmp, maxWidth);
          bmp.close?.();
          return c;
        } catch (e) { /* try the next way in */ }
      }
    }
    const url = URL.createObjectURL(blobOrFile);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return toCanvas(img, maxWidth);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const guestOpts = () => new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 });
  // Lower than the 0.5 default on purpose: a spurious face costs one row in the
  // index, a missed face costs a guest their photo.
  const adminOpts = () => new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 });

  const area = d => d.detection.box.width * d.detection.box.height;

  /* One descriptor from a selfie. If the guest hands us a group photo instead,
     take the biggest face — that is far more likely to be them than the
     highest-scoring one. Returns null when there is no face at all. */
  async function embedOne(canvas) {
    const faces = await faceapi
      .detectAllFaces(canvas, guestOpts())
      .withFaceLandmarks()
      .withFaceDescriptors();
    if (!faces.length) return null;
    const best = faces.reduce((a, b) => (area(b) > area(a) ? b : a));
    const { x, y, width, height } = best.detection.box;
    return {
      descriptor: best.descriptor,
      box: [Math.round(x), Math.round(y), Math.round(width), Math.round(height)],
      extra: faces.length - 1,
      canvas,
    };
  }

  /* Every face in an album photo, for the index.

     Faces narrower than `minWidth` are dropped, and the reason is specific: a
     small face is not worse at matching itself, it is worse at being UNLIKE
     other people. Measured on real photos, the closest any two different people
     came was 0.555 with sub-48px faces in the set, but 0.611 once they were
     excluded — while genuine same-person pairs sat at 0.21-0.39 either way. So
     small faces do not lose their own identity, they crowd everyone else's, and
     keeping them narrows the gap the thresholds live in. */
  async function embedAll(canvas, minWidth = 0) {
    const all = await faceapi
      .detectAllFaces(canvas, adminOpts())
      .withFaceLandmarks()
      .withFaceDescriptors();
    const kept = all.filter(f => f.detection.box.width >= minWidth);
    const faces = kept.map(f => {
      const { x, y, width, height } = f.detection.box;
      return {
        descriptor: f.descriptor,
        box: [Math.round(x), Math.round(y), Math.round(width), Math.round(height)],
      };
    });
    return { faces, skipped: all.length - kept.length };
  }

  // Cheap box-only pass, for the camera's "is there a face yet" loop.
  async function detectBox(source) {
    const d = await faceapi.detectSingleFace(source, guestOpts());
    if (!d) return null;
    const { x, y, width, height } = d.box;
    return { x, y, width, height, score: d.score };
  }

  return { ready, loadGuestModels, loadAdminModels, toCanvas, decode, embedOne, embedAll, detectBox };
})();
