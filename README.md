# Khuñje Nin · the wedding photo finder

A guest takes a selfie; the page shows them only the album photos they appear
in. Companion to the [invitation site](https://marriage-invitation-sayantan-madhu.netlify.app/),
and built the same way: plain HTML, CSS and JavaScript, no build step.

- **`index.html`** — what guests open. Ships no API key and no secrets.
- **`admin.html`** — run once by the couple to build the face index.

## How it is fast

The expensive work happens once, not per guest. `admin.html` walks the Drive
folder, finds every face and writes a compact index. A guest then downloads
that index (~900KB for a 2000-photo album) and does one selfie embedding plus
an in-memory vector scan — one or two milliseconds for 7000 faces. Nothing is
re-analysed per visitor, and nothing is uploaded: the matching runs on the
guest's own device, so no face data ever reaches a server.

The one-time cost a guest does pay is ~7MB of model weights. Those are fetched
the moment the page opens, in parallel with the index, and cached immutably, so
the wait is usually over before anyone has framed a selfie.

## Building the index

1. Share the Drive folder as **Anyone with the link**. Without this, listing it
   comes back empty.
2. Get a Google API key with the **Drive API** enabled, restricted to your
   site's referrer. (Add `localhost` too if you plan to run this locally.)
3. Serve the site and open `admin.html`:
   ```sh
   python3 -m http.server 8000
   # then http://localhost:8000/admin.html
   ```
   `file://` will not work — `fetch` of the model weights needs a real origin.
4. Paste the folder link and the key, press **Start fresh**. Expect roughly
   3-10 minutes for ~2000 photos. Subfolders are walked automatically.
   Only `.jpg` and `.jpeg` are indexed — `js/drive.js` passes over everything
   else, so RAW sidecars (`.NEF`, `.CR2`), PNG screenshots, HEIC strays and
   exported graphics never reach the detector. The log says how many it
   ignored.
   Progress is written to IndexedDB after every photo, so if the tab closes,
   **Resume** picks up where it stopped instead of starting over.
5. Press **Download index.bin + manifest.json**, drop both into `data/`, and
   redeploy.

The guest page keys its cache on the manifest's `builtAt`, so a rebuild
invalidates the old index by itself — no cache-busting to remember.

Adding photos later means re-running the pass. **Resume** skips everything
already indexed, so it only costs the new photos.

## Configuration

Guest-facing copy and the matching thresholds live in `js/config.js`.
`folderId` there is only used for the "open the full album" link.

Two values must stay in step: `PHOTOS.indexWidth` in `js/config.js` and
`INDEX_WIDTH` in `js/admin.js`. The face boxes in the manifest are recorded in
that coordinate space, and the lightbox uses it to draw the gold box.

## Why the thresholds are what they are

Measured with the current models on real photos, using labels that are true by
construction rather than guessed: a **same-person** pair is a selfie-style crop
of a face compared against that same face's indexed descriptor (exactly what the
product does), and a **different-person** pair is two non-overlapping faces
inside one frame.

| | same person | different people | gap |
|---|---|---|---|
| all faces | 0.211 – 0.389 | 0.555 and up | 0.165 |
| faces ≥48px only | 0.211 – 0.389 | **0.611** and up | **0.221** |

So `admin.js` drops faces under `MIN_FACE` (48px). The reason is worth being
precise about, because the obvious explanation is wrong: a small face is **not**
worse at matching itself — same-person distance is flat at 0.28–0.31 whether the
face is 40px or 100px+. A small face is worse at being *unlike other people*. It
crowds everyone, which is why the stranger floor rises from 0.555 to 0.611 once
those faces are excluded, widening the gap the thresholds live in.

That is also why `INDEX_WIDTH` is 2048: not to make large faces better, but to
lift more of the album's faces above the 48px line, so fewer are discarded.

Against that gap, the bands in `js/config.js` behave like this:

| band | distance | genuine matches caught | strangers admitted |
|---|---|---|---|
| **strict** (default) | **0.40** | **11 / 11** | **0** |
| balanced (guest option) | 0.47 | 11 / 11 | 0 |
| wide (guest option) | 0.60 | 11 / 11 | 0 |

The results screen has a **Strict / Balanced / Wide** switch and opens on
**Strict** (`defaultMode` in `js/config.js`), or on **Balanced** when Strict
finds fewer than five photos: guests found the wider bands
returned too many photos, and Strict still caught every genuine match in
calibration, with the most margin from strangers. A guest who thinks photos are
missing can step out to **Balanced**, or to **Wide**. Wide used to reach 0.68, past the gap, and
returned far too many photos (3 strangers in calibration); it now stops at 0.60,
just short of the 0.611 stranger floor. Hits beyond `likely` sit closest to that
floor, so they carry a small *maybe you* badge on the tile. The Wide option is currently
hidden from guests (`showWide: false` in `js/config.js`). Strict shows at most 20
photos and Balanced at most 100, the closest first (`maxPhotos`), and a search
opens on Balanced when Strict finds fewer than 5 (`balancedBelow`). Under Strict and Balanced the page says how
many more the next band would add. The search itself always runs out to Wide,
so switching is instant and needs no re-match.

These numbers come from five sample photos, so treat them as calibration rather
than a guarantee. Expect roughly 75–85% recall on a real album: small, profile,
motion-blurred and backlit faces are where in-browser recognition gives ground
to a cloud service. Letting a guest add two or three angles is the single
biggest lever, since the distance kept is the best across all of them.

## Why three different image URLs

Drive serves the same photo from three hosts and they are not interchangeable.
All three were checked against the live endpoints:

| host | CORS | used for |
|---|---|---|
| `www.googleapis.com/drive/v3` | echoes `Origin` | listing the folder; full-size fallback |
| `lh3.googleusercontent.com` | `*` | reading pixels while indexing (pre-resized, so ~250KB a photo instead of 5MB) |
| `drive.google.com/thumbnail` | **none** | `<img>` display only — it would taint a canvas |

`js/drive.js` keeps these apart: `detectUrls()` for pixels, `displayUrl()` for
display. The first rung of `detectUrls()` is undocumented, so it falls through
to the official thumbnail token and then to the full original.

## Verifying a build

```sh
python3 -m http.server 8000
```

- Index a throwaway folder of ~10 photos, then search with a selfie of someone
  known to be in 3 of them: those 3 should come back ranked first.
- **Also Float32** in `admin.html` writes an unquantised copy of the index.
  Searching against both should select the same photos; measured error on real
  descriptors is a mean of 0.0011 and a worst case of 0.0042, against thresholds
  of 0.40-0.60. Do not ship that file.
- Check the camera on iOS Safari and Android Chrome, including **declining**
  the permission — it must fall back to the file picker.
- Check the two paths that are easy to forget: a photo with no face in it, and
  a search that finds nothing.

## The share card

The link gets pasted into WhatsApp, so the preview is part of the product.
`assets/og.jpg` is that preview: 1200x630, ~180KB, built from
`assets/og-source.html` over `assets/og-source.jpg` (a 2400px render of
`DSC_5372.NEF`, since the RAW itself is gitignored — 12MB that Netlify would
otherwise serve as a public download).

WhatsApp is the fussiest of the crawlers, and `index.html` is written for it:

- **absolute URLs.** It will not resolve a relative `og:image`. Every URL in
  the head is fully qualified, which means the domain is hard-coded — change
  `marriage-photosearch.netlify.app` in all six places if the site moves.
- **declared dimensions.** Without `og:image:width` / `og:image:height` it can
  fall back to the small square thumbnail instead of the wide card.
- **a small file.** It fetches the image on a phone, so the card is kept under
  ~200KB rather than shipping a 1MB PNG.
- **a centre-safe composition.** Some clients crop the card square. Both faces
  and all the type sit inside the middle 630x630, so either crop works.

To rebuild it after editing `assets/og-source.html`:

```sh
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$CHROME" --headless --disable-gpu --hide-scrollbars \
  --allow-file-access-from-files --force-device-scale-factor=2 \
  --virtual-time-budget=6000 --window-size=1200,630 \
  --screenshot=/tmp/og-2x.png "file://$PWD/assets/og-source.html"
sips -z 630 1200 /tmp/og-2x.png --out /tmp/og.png
sips -s format jpeg -s formatOptions 78 /tmp/og.png --out assets/og.jpg
```

It renders at 2x and downsamples because the display face has fine hairlines
that alias badly at 1x. Afterwards, paste the link into
[Facebook's debugger](https://developers.facebook.com/tools/debug/) to force a
re-scrape; WhatsApp keeps its own cache for about a week, so a changed card on
an unchanged URL may not show up immediately.

## Layout

```
index.html              guest SPA
admin.html              one-time indexer
assets/og.jpg           the WhatsApp/link share card, 1200x630
assets/og-source.html   the card's source, rendered by headless Chrome
css/styles.css          mobile-first; invitation palette, sturdier display face
js/config.js            copy, thresholds, shared MODEL_ID
js/drive.js             folder crawl, URL builders
js/engine.js            model loading, detect + embed
js/match.js             index load, dequantise, vector search
js/camera.js            getUserMedia, file fallback
js/ui.js                screens, grid, lightbox
js/admin.js             crawl, index, resume, export
js/alpona.js            আল্পনা motifs, ported from the invitation
js/vendor/face-api.js   @vladmandic/face-api 1.7.15, IIFE with TF.js bundled
models/                 face-api weights (~12.6MB; guests fetch ~7MB of it)
data/                   manifest.json + index.bin, produced by admin.html
```
