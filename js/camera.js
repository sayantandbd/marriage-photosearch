/* The selfie sheet.

   The preview is mirrored in CSS so it behaves like a mirror, but drawImage
   reads the true sensor frame, so the captured canvas and the face box drawn on
   it stay in the same un-mirrored space the index uses. Nothing to undo.

   A face has to be found before the shutter unlocks. Catching a bad selfie here
   is much kinder than explaining an empty result screen later. */

const Camera = (() => {
  const el = {};
  let stream = null, loop = 0, settle = null;

  const supported = () => !!navigator.mediaDevices?.getUserMedia;

  function bind() {
    if (el.dlg) return;
    el.dlg = document.getElementById("cam");
    el.video = document.getElementById("camVideo");
    el.hint = document.getElementById("camHint");
    el.err = document.getElementById("camErr");
    el.shoot = document.getElementById("camShoot");
    el.cancel = document.getElementById("camCancel");
    el.file = document.getElementById("camFile");
  }

  function stop() {
    clearTimeout(loop);
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
    el.dlg.classList.remove("ready");
    el.video.srcObject = null;
  }

  // ~4 checks a second is plenty to feel live without starving the main thread.
  function watch() {
    let busy = false;
    const tick = async () => {
      if (!stream) return;
      if (!busy) {
        busy = true;
        try {
          const small = Engine.toCanvas(el.video, 320);
          const box = small.width ? await Engine.detectBox(small) : null;
          const big = box && box.width / small.width > 0.18;
          el.dlg.classList.toggle("ready", !!big);
          el.shoot.disabled = !big;
          el.hint.textContent = !box
            ? "Looking for your face…"
            : big ? "Looks good — take the shot" : "Come a little closer";
        } catch (e) { /* a dropped frame is not worth reporting */ }
        busy = false;
      }
      loop = setTimeout(tick, 250);
    };
    tick();
  }

  /* Resolves with a canvas, or null if the guest backed out. `onFallback` is
     called instead when the camera cannot be used at all, so the caller can
     show the plain file picker. */
  function capture() {
    bind();
    return new Promise(async resolve => {
      let done = false;
      const finish = v => { if (done) return; done = true; stop(); el.dlg.close(); resolve(v); };

      el.err.hidden = true;
      el.shoot.disabled = true;
      el.hint.textContent = "Starting the camera…";
      // A dialog that is somehow already open would throw here, and an
      // unsettled promise would leave the button dead for the rest of the visit.
      try { el.dlg.showModal(); } catch (e) { return finish(null); }

      el.cancel.onclick = () => finish(null);
      el.file.onclick = () => finish("file");
      el.dlg.onclose = () => finish(null);
      el.shoot.onclick = () => {
        const c = Engine.toCanvas(el.video, 1280);
        finish(c.width ? c : null);
      };

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } },
          audio: false,
        });
        el.video.srcObject = stream;
        await el.video.play();
        watch();
      } catch (e) {
        // Denied, absent, or already in use — all mean "offer the file picker".
        el.err.hidden = false;
        el.err.textContent = e?.name === "NotAllowedError"
          ? "Camera permission was declined. You can pick a photo from your files instead."
          : "No camera available here. You can pick a photo from your files instead.";
        el.hint.textContent = "";
        settle = setTimeout(() => finish("file"), 2600);
      }
    }).finally(() => clearTimeout(settle));
  }

  // One shared hidden input, for both the picker and the capture fallback.
  function pick(useCamera) {
    return new Promise(resolve => {
      const inp = Object.assign(document.createElement("input"), { type: "file", accept: "image/*" });
      if (useCamera) inp.capture = "user";
      inp.onchange = () => resolve(inp.files?.[0] || null);
      inp.click();
    });
  }

  return { supported, capture, pick };
})();
