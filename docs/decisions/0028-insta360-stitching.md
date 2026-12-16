# 0028 — Insta360 X5 photos stitched in Studio, from clean sources

**Context.** Evactis asked that Insta360 originals drop straight into Studio
(2026-10-15), photos only (`.insp`, Insta360 X5; 2026-11-23). An `.insp` file is a JPEG
holding the two unstitched fisheye images side by side, followed by Insta360's metadata,
which includes each lens's factory calibration. Insta360's own SDK was ruled out (its
offline use, redistribution and administrator-rights terms are unknown). Stitching
without the calibration would need a per-camera calibration session by Evactis.

**Decision.** Studio reads the calibration from the file and stitches with its own code
(`crates/evx-media/src/insp.rs`, `rig.rs`). Only clean sources were used:
- **File layout and calibration fields**: the format as documented by open-source
  readers under permissive licences, in particular Gyroflow's `telemetry-parser`
  (MIT/Apache-2.0), and exiftool's tag tables. The 72-byte footer, the record directory
  read backwards, the protobuf metadata record and its `offset_v6` calibration string.
- **Lens model**: the unified sphere (Mei) model, a published camera model, with the
  13 distortion terms as the calibration string orders them; the rotation convention
  from `telemetry-parser`.
- **Seam**: our own work. Near the seam, the distance at which the two lenses agree is
  measured per direction (180 directions, 40 candidate distances, smoothed by a weighted
  median); parallax is corrected with it within 4° of the seam and faded out by 12°;
  the lenses are matched in brightness there and feathered over 4°.
- **Not used**: an open-source project (`insta360-stitch`) that says it ports the
  internals of Insta360's own desktop application. None of its code, constants or
  structure was read into this implementation.

**Validation.** Four real X5 photos from a public research dataset (CrossRow, on the EIDF data
catalogue entry: CC BY 4.0), each with the dataset's own Insta360 Studio export, were
stitched and compared at 2976 px wide. Mean luminance difference: 3.6, 7.6, 7.2 and 4.9
levels (of 255) away from the poles, and 3.0–6.4 in the band along the seam. The
heading matches within 0.7°. The remaining difference is mostly Insta360's own colour
processing, not geometry (local displacement is about 1 px). A 12K photo stitches in about 3 s and
imports in about 10 s on 4 cores. The sample photos are **not** in the repository: they
contain GPS positions, and the comparison test (`rig::tests::matches_insta360_exports`)
runs by hand on a folder given by `EVX_INSP_SAMPLES`. The repository holds only a tiny
X5 metadata fixture under the MIT licence (`crates/evx-media/tests/fixtures/insta360/`).

**Consequences.**
- `.insp` imports as a normal panorama (previews and tiles from the stitched picture).
  The original stays in the project as `source.insp`, so it can be stitched again with
  later improvements.
- The library notes that Studio stitched the photo, and asks the author to check close
  objects at the sides of the camera. Lens guards and cropped sensor modes were not in
  the samples; such photos import with an extra note.
- Refused with an EN/FR message that says to export from Insta360 Studio: `.insv`
  videos, other calibration versions, mirrored captures and files without a readable
  calibration. Studio does not level the horizon from the camera's motion sensor,
  as Insta360 Studio's exports in the samples were not levelled either.
- Other Insta360 models that write the same calibration version may work, but only the
  X5 has been checked.
