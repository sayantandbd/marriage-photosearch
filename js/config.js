/* What guests see, and the knobs that decide how generous the face matching is.
   There is deliberately NO API key in this file: the guest page never calls the
   Drive API. It only reads data/manifest.json + data/index.bin (built once by
   admin.html) and shows photos through Drive's public thumbnail endpoint.
   The key lives in admin.html, entered at run time and kept in localStorage. */

/* The recognition net that produced every descriptor in the index. Both pages
   read this: admin.js stamps it into the manifest, and match.js refuses an index
   that was built with anything else, because a descriptor is only comparable
   against the model that made it. */
const MODEL_ID = "face_recognition_model@1";

const PHOTOS = {
  // The public Drive folder, for the "open the full album" link only.
  folderId: "",
  couple: "Madhumita & Sayantan",
  dates: "25 & 27 November 2026",

  /* Euclidean distance between two 128-d face descriptors. Lower = stricter.

     The guest page has a Strict / Balanced / Wide switch on the results.
     Strict (the default — guests found the wider bands returned too much)
     shows hits out to `strong`; Balanced out to `likely`; Wide everything out
     to `maybe`, for a guest who would rather sift a few look-alikes than miss a
     photo, and marks the hits beyond `likely` as "maybe you" on the tile.

     Measured on real photos, comparing a selfie-style crop against that same
     face in the album: genuine matches landed at 0.21-0.39, while two different
     people never came closer than 0.611 (with faces under admin.js MIN_FACE
     excluded; 0.555 without, which is what that filter buys).

     Wide used to run out to 0.68, past that gap, and returned far too many
     photos. It now stops at 0.60, just short of the 0.611 stranger floor, so
     it is the most a search will ever show while still admitting no measured
     stranger. Strict and Balanced were then narrowed further, to 0.40 and 0.47:
     Strict now sits just past the worst genuine match measured (0.389), so it
     shows only near-certain photos, and Balanced leaves a little room beyond
     that. Hits beyond `likely` keep the "maybe you" badge. */
  thresholds: { strong: 0.40, likely: 0.47, maybe: 0.60 },

  // Which band the results open on: "strict" (to `strong`), "balanced" (to `likely`) or "wide" (to `maybe`).
  // When Strict finds fewer than `balancedBelow` photos, a search opens on Balanced instead.
  defaultMode: "strict",
  balancedBelow: 5,

  // Most photos each mode shows: the closest ones, best match first.
  maxPhotos: { strict: 20, balanced: 100 },

  // The Wide option is hidden from guests; set true to offer it again.
  showWide: false,

  // More angles means better recall: the distance kept is the best of them all.
  maxSelfies: 3,

  /* Width admin.js downscaled each photo to before detecting. The face boxes in
     the manifest are in that coordinate space, so the lightbox needs it to put
     the gold box in the right place. Change it in admin.js, not here. */
  indexWidth: 2048,

  // Where the built index lives, relative to this page.
  manifestUrl: "data/manifest.json",
  indexUrl: "data/index.bin",
};
