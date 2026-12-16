# Insta360 test data

`x5_indexed.insv` is a real Insta360 X5 metadata trailer with the video removed (the
camera serial was already replaced by `TESTSERIAL0000`; no location data). It comes from
the insta360py project's tests (`tests/resources/x5_indexed.insv`,
https://github.com/ReignBock/insta360py), MIT License, Copyright (c) 2026 ReignBock.
SHA-256 `5805fe49781336b9987b4e8851afd9cfd6a422f7db417bab36d80ea056619937`.

It is test data only and is never shipped. Used by `src/insp.rs` to check that the
trailer reader handles a real camera's layout (ADR 0028).

No `.insp` photo is committed: the sample shots used to check the stitcher against
Insta360 Studio (CrossRow dataset, CC BY 4.0) stay outside the repository; see
`stitch.rs`, test `matches_insta360_exports`.
