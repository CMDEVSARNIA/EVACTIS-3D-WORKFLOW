# 0026 — The Windows smoke test samples Studio's Tour preview

**Context.** A Studio build reached a tester's PC with a black Tour preview. On Windows
the page is `http://tauri.localhost` and project files come from `http://asset.localhost`,
another origin: tiles loaded without CORS reached WebGL as tainted images, which WebGL
refuses, while the library thumbnails (plain `<img>`) still showed. The fix
(`corsMode` in `packages/viewer/src/assets.ts`) is covered by a Playwright test that
imitates the origin split in Chromium, but no test ran the installed app's preview in
WebView2: the Windows smoke test proved start-up (`--smoke-test`) and the Rust import
pipeline (`--smoke-import`) only.

**Options.**
| Option | For | Against |
| --- | --- | --- |
| WebView2 screenshot from Rust (`CapturePreview`) | The composited window, exactly as seen | Windows-only COM code in the shell; needs the window visible and unobstructed on a CI desktop; nothing to test it with off Windows |
| Read the Viewer's frame back in the page (`Viewer.snapshot()`, then `getImageData`) | Same code path on every platform; testable in Playwright; a WebGL canvas is never tainted, so the read always works and shows what WebGL drew | Not the composited window (overlays and CSS are not in it) |
| Compare the preview against a reference image | Stronger than "not black" | Brittle across GPUs, drivers and software rendering on CI runners |

**Decision.** Read the frame back in the page. A new flag, `--smoke-preview`, goes with
`--smoke-import <panorama>`: after the import (and the library thumbnail), Studio adds the
panorama as a scene in its scratch project, opens the Tour tab, waits for the preview to
be ready and idle, renders the view with `Viewer.snapshot()` (new public method) and
counts the share of pixels whose R + G + B is above 60 (the clear colour is ~30). The
share goes into the report as `previewLit`. A report with `previewLit` below 0.5 fails
(exit code 1), and a `--smoke-preview` run that reports no sample fails too, so a run
that skipped the preview can never pass. `smoke-test.ps1` passes the flag for the 12K
panorama and checks the share for every Studio install, now including NSIS per-user.
The flag is opt-in: other callers (the Linux real-app smoke test) keep their behaviour.

**Consequences.** Windows CI fails when the installed Studio cannot draw a panorama in
its preview, whatever the cause (origin, CSP, WebGL unavailable, a Viewer error). The
check is "drawn", not "drawn correctly": orientation is covered by the compass e2e test
(Phase 3). The browser e2e build can run the same flow (`?smoke-import=…&smoke-preview`,
`apps/studio/src/testing/smokeRun.ts`, never shipped), tested in
`e2e/studio-preview-origin.spec.ts`.

**Found while building it (2026-12-03).** The real Studio on Linux (WebKitGTK, page
`tauri://localhost`, files from `asset://localhost`) shows the same black preview:
`--smoke-preview` reports 0 % lit, and a screenshot of the window agrees. `corsMode` asks
for CORS on http(s) only; asking for it on `asset:` too made the same run report 99.5 %.
Linux builds are used only by the real-app smoke test, so it is not added to that test
until the Viewer is fixed for that scheme (and macOS, which uses it too).
