/* Google Drive, from the browser, with no backend.

   Three different hosts serve the same photo, and they are not
   interchangeable — each was checked against the live endpoints:

     www.googleapis.com      echoes Access-Control-Allow-Origin, so files.list
                             and ?alt=media are callable from a page.
     lh3.googleusercontent   sends Access-Control-Allow-Origin: *, and serves a
                             pre-resized copy. Canvas-safe and cheap, so this is
                             what indexing reads.
     drive.google.com        sends NO CORS headers at all. Fine in an <img>
                             (display needs no CORS), useless for canvas.

   Hence: detectUrl() for pixels, displayUrl() for <img>, and never swap them. */

const Drive = (() => {
  const API = "https://www.googleapis.com/drive/v3/files";
  const FOLDER = "application/vnd.google-apps.folder";

  // Accept a bare id, a /folders/<id> link, or anything with ?id=<id>.
  function parseFolderId(input) {
    const s = String(input || "").trim();
    if (!s) return "";
    const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/);
    if (m) return m[1];
    return /^[\w-]{10,}$/.test(s) ? s : "";
  }

  async function api(params, key) {
    const url = `${API}?${new URLSearchParams({ ...params, key })}`;
    const r = await fetch(url);
    if (!r.ok) {
      let detail = "";
      try { detail = (await r.json())?.error?.message || ""; } catch (e) {}
      throw new Error(`Drive ${r.status}${detail ? `: ${detail}` : ""}`);
    }
    return r.json();
  }

  async function listChildren(folderId, key) {
    const out = [];
    let pageToken;
    do {
      const page = await api({
        q: `'${folderId}' in parents and trashed=false`,
        fields: "nextPageToken,files(id,name,mimeType,imageMediaMetadata(width,height),thumbnailLink)",
        pageSize: "1000",
        ...(pageToken ? { pageToken } : {}),
      }, key);
      out.push(...(page.files || []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return out;
  }

  /* Indexing takes JPEGs and nothing else. A wedding album out of a camera is
     entirely .jpg / .jpeg; everything else in such a folder tends to be a PNG
     screenshot, an exported graphic, a RAW sidecar or a stray HEIC, none of
     which belongs in the index. The extension is the test, since that is the
     one thing Drive reports consistently. */
  const JPEG = /\.jpe?g$/i;
  const isJpeg = f => JPEG.test(f.name || "");

  /* Every JPEG under `folderId`, walking subfolders breadth-first — wedding
     albums usually arrive split into Biye/, BouBhat/, Reception/ and so on.
     `skipped` counts the non-JPEG files passed over, so admin.html can say so
     rather than leaving the operator to wonder where photos went. */
  async function listImages(folderId, key, onProgress) {
    const images = [];
    const queue = [{ id: folderId, path: "" }];
    const seen = new Set([folderId]);
    let skipped = 0;
    while (queue.length) {
      const { id, path } = queue.shift();
      const kids = await listChildren(id, key);
      for (const f of kids) {
        if (f.mimeType === FOLDER) {
          if (seen.has(f.id)) continue;      // a shortcut loop would hang us
          seen.add(f.id);
          queue.push({ id: f.id, path: path ? `${path}/${f.name}` : f.name });
        } else if (isJpeg(f)) {
          images.push({
            id: f.id,
            name: f.name,
            path,
            w: f.imageMediaMetadata?.width || 0,
            h: f.imageMediaMetadata?.height || 0,
            thumbnailLink: f.thumbnailLink || "",
          });
        } else {
          skipped++;
        }
      }
      onProgress?.({ found: images.length, pending: queue.length, skipped });
    }
    images.skipped = skipped;
    return images;
  }

  /* Candidate URLs for reading pixels, best first. admin.js walks the list and
     keeps the first that loads, because each rung fails differently:
       1. undocumented, but CORS-open and already resized
       2. official, CORS-open, though the token expires after a few hours
       3. official and reliable, but downloads the full-size original */
  function detectUrls(file, width, key) {
    const urls = [`https://lh3.googleusercontent.com/d/${file.id}=w${width}`];
    // The size suffix comes in a few shapes: =s220, =w200-h150, =s220-c.
    if (file.thumbnailLink) urls.push(file.thumbnailLink.replace(/=[swh]\d+(-[a-z]\d*)*$/, `=w${width}`));
    if (key) urls.push(`${API}/${file.id}?alt=media&key=${encodeURIComponent(key)}`);
    return urls;
  }

  // For <img> only. No CORS headers here, so this can never touch a canvas.
  const displayUrl = (id, w) => `https://drive.google.com/thumbnail?id=${id}&sz=w${w}`;
  const downloadUrl = id => `https://drive.google.com/uc?export=download&id=${id}`;
  const folderUrl = id => `https://drive.google.com/drive/folders/${id}`;

  return { parseFolderId, listImages, detectUrls, displayUrl, downloadUrl, folderUrl };
})();
