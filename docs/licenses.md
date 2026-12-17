# Licences — EVACTIS 3DWORKFLOW

Every dependency, font and binary that ships in, or is used to build, EVACTIS
3DWORKFLOW is recorded here. `pnpm check` fails if a shipped dependency uses a licence
outside the allowed set (`tools/guardrail/check-licenses.mjs`) or if the generated
tables below are stale.

**Allowed:** MIT, MIT-0, Apache-2.0, BSD-2/3-Clause, ISC, 0BSD, Zlib, Unicode-3.0,
Unicode-DFS-2016, Unlicense, CC0-1.0, BSL-1.0, MPL-2.0 (file-level copyleft; shipped
unmodified), OFL-1.1 (fonts). Anything else needs a `docs/decisions/` entry first.

**Runtime network rule:** no dependency may make network calls at runtime. Each
entry below was added with that checked; the offline guardrail tests enforce it.

## Generated dependency tables

- [npm production dependencies](licenses/npm-production.md) (Studio and Viewer UIs, Site Server)
- [Rust crates in the Windows build](licenses/rust-crates.md)

## Key runtime libraries

| Library | Use | Licence | Network at runtime |
| --- | --- | --- | --- |
| three 0.186.1 | Viewer panorama rendering (WebGL) | MIT | None. Documentation comments are stripped from the shipped bundle; one citation remains inside a shader comment string (allowlisted). |
| zod 4.1.13 | Environment validation | MIT | None. Configured `jitless` so it never probes `eval`/`new Function`. |
| image 0.25.8 (+ zune-jpeg, png, tiff, hdr decoders) | Studio media import: decode, resize, encode tiles | MIT OR Apache-2.0 | None (no network code). |
| kamadak-exif 0.6.1 | Studio: capture date, GPS, camera from EXIF | BSD-2-Clause | None. |
| rayon 1.11.0 | Studio: parallel tile rendering | MIT OR Apache-2.0 | None. |
| rfd 0.16.0 | Studio: native open / folder dialogs (Windows COM dialogs; GTK on Linux) | MIT | None. Used directly instead of tauri-plugin-dialog, which also bundles tauri-plugin-fs. |
| pdf-lib 1.17.1 (+ pako, @pdf-lib/standard-fonts, @pdf-lib/upng) | Studio: printed evacuation plans and register PDFs (`packages/print`); Viewer and packaged player: training certificates (lazy chunk, Phase 8) | MIT (pako: MIT AND Zlib) | None. No network code (its `fetch` mentions are documentation comments). |
| @pdf-lib/fontkit 1.1.1 | Embeds subsets of the bundled Inter in those PDFs (plans, registers, certificates) | MIT | None. |
| three/examples GLTFLoader (part of three 0.186.1) | Viewer: GLB scenes (Phase 9; lazy chunk). Draco and meshopt decoders are not included (they need WebAssembly/workers) | MIT | None: loads only the package file it is given. |
| @noble/hashes 2.4.0, @noble/ciphers 2.4.0 | Delivery packages (`packages/package-format`): SHA-256 integrity manifest, Argon2id key from the passphrase, AES-256-GCM, where WebCrypto is unavailable (plain-http intranets); audited, no dependencies | MIT | None. Pure JavaScript, no WebAssembly or workers; URLs in the source are citation comments. |
| aes-gcm 0.10.3, argon2 0.5.3 (RustCrypto) | Desktop Viewer: opening encrypted `.evx` packages in memory (`crates/evx-package`) | Apache-2.0 OR MIT | None (no network code). |
| @noble/curves 2.4.0 | Package signatures (`packages/package-format`, ADR 0030): Ed25519 signing in Studio and the packager, verification in every player and the Site Server | MIT | None. Pure JavaScript (depends only on @noble/hashes). |
| ed25519-dalek 2.2.0, curve25519-dalek 4.1.3 (dalek-cryptography) | Desktop Viewer: verifying a package's Ed25519 signature (`crates/evx-package`) | BSD-3-Clause | None (no network code). |
| pdfjs-dist 4.10.38 | Viewer: local PDF reader (loaded on first use, separate chunks) | Apache-2.0 (LICENSE text to ship with the Viewer; no NOTICE file) | None as used: no worker URL, `isEvalSupported: false`, no font/CMap/wasm downloads, no streaming or range fetches; only the package file it is given. Its optional native `@napi-rs/canvas` is removed by a pnpm override. |
| fastify 5.12.5 (+ its dependencies in the generated table) | Site Server (Phase 11): HTTPS server, routing, JSON | MIT | None outbound: it only answers requests. Bundled into `dist/server.cjs` with esbuild; `NOTICES.txt` beside the program carries the licence text of each of the ~48 bundled packages (made by `scripts/bundle.mjs` from the bundle's inputs; the build fails if one has none). |
| ws 8.22.0 | Site Server: live updates and guided-session signalling (WebSocket `/live`) | MIT | None outbound: server side only. Its optional native add-ons are not installed. |
| ldapts 9.2.0 | Site Server: optional sign-in against the site's LDAP / Active Directory | MIT | Connects only to the directory the administrator configures, and only if its address is on the site network (checked before connecting). Off unless configured. |
| node:sqlite (part of Node.js 22) | Site Server database | MIT (Node.js) | None. |

## Fonts (bundled — never loaded from Google Fonts or a CDN)

| Font | Use | Licence | Embedding / redistribution |
| --- | --- | --- | --- |
| Inter (variable, Latin + Latin Ext.), via `@fontsource-variable/inter` 5.2.8 | UI body and headings in Studio, Viewer, brand sheet | SIL OFL 1.1 — `packages/brand/fonts/Inter-OFL.txt` | Allowed: OFL permits bundling and redistribution with software, including commercial, provided the licence travels with the font and the font is not sold by itself. |
| Inter static Regular/SemiBold/Bold/ExtraBold (Latin), via `@fontsource/inter` 5.2.8 — `packages/brand/fonts/print/` | Embedded (subset) in printed PDFs; PDF fonts must be static | SIL OFL 1.1 — same licence file as above | Allowed: OFL permits embedding in documents. |
| Poppins ExtraBold, via `@fontsource/poppins` 5.2.7 | Converted to outlines for the "VACTIS" wordmark and "3DWORKFLOW" in the lockups. The font file itself is not shipped. | SIL OFL 1.1 — `packages/brand/fonts/Poppins-OFL.txt` | Allowed: OFL places no restriction on artwork (logos) created with the font. |

## Binaries and runtimes

| Component | Where | Licence / terms | Notes |
| --- | --- | --- | --- |
| Microsoft Edge WebView2 Runtime (offline installer) | Embedded in Studio and Viewer installers | Microsoft WebView2 Runtime distribution terms (redistribution permitted) | Installed only if missing. The exact file is pinned by SHA-256 (`packaging/windows/webview2-pin.json`, ADR 0023). See ADR 0003. |
| Microsoft Visual C++ runtime | Statically linked (`+crt-static`) | Part of the MSVC toolchain licence | No redistributable is shipped or downloaded. |
| NSIS 3 (via Tauri bundler) | Build-time; stub embedded in each setup .exe, including the combined setup (ADR 0022). Since Phase 10 also **redistributed with Studio** (`<install>\nsis\`: makensis, stubs, headers, plugins) to build per-facility installers; their stub is embedded in each generated setup | zlib/libpng licence (bzip2 and LZMA portions under their own permissive terms, per NSIS `COPYING`) | Keep NSIS's `COPYING` in the bundled folder. No network code; makensis reads only the local script and files. |
| Microsoft Edge WebView2 Fixed Version runtime (optional) | Studio `<install>\webview2\` when built with `-WebView2FixedRuntime`; copied into portable viewers and per-facility installers | Microsoft WebView2 Runtime distribution terms (redistribution with an app permitted) | Not bundled by default (ADR 0018). Used by the Viewer when `webview2\msedgewebview2.exe` sits beside it. |
| 3DWORKFLOW Viewer program | Inside Studio (`<install>\viewer\`), copied into portable viewers and per-facility installers | Evactis (this product) | The signed release build; Studio never rebuilds or re-signs it. |
| Node.js 22 runtime | Site Server: inside the standalone program (`evactis-3dworkflow-site-server[.exe]`, a Node single executable application) and the Docker image | MIT, with the third-party notices of its bundled components (OpenSSL: Apache-2.0, ICU, V8, libuv, …) in Node's `LICENSE` — shipped as `NODE-LICENSE.txt` beside the program | The program is the unmodified runtime of the build machine with the server injected (`scripts/sea.mjs`); nothing is downloaded. Node makes no network calls of its own. |
| Docker base image `node:22.22.0-bookworm-slim` (pinned by digest) | Site Server container image | Node.js: MIT; Debian packages under their own licences (`/usr/share/doc/*/copyright` in the image) | Built once where a registry is reachable, then moved with `docker save` / `docker load`. Nothing in the image calls out at runtime. |
| WiX Toolset 3 (via Tauri bundler) | Build-time only | MS-RL | Not redistributed. |
| FFmpeg — `ffmpeg.exe`, `ffprobe.exe` (BtbN/FFmpeg-Builds static win64 **LGPL** build) | Studio only, `<install>\ffmpeg\`; run as separate processes for 360 video import | GNU LGPL (2.1 or later; v3 when built with `--enable-version3`) — `ffmpeg\LICENSE.txt` ships beside it | `scripts/windows/get-ffmpeg.ps1` refuses any build configured with `--enable-gpl` or `--enable-nonfree`; the Windows smoke test re-checks the installed copy. The exact archive, URL and SHA-256 are recorded in `ffmpeg\SOURCE.txt`, which also carries Evactis's written offer of the corresponding source (see ADR 0010, assumption 14). Signed with the Evactis key so application-control policies accept it. Every invocation is limited to `-protocol_whitelist file,pipe`. |

## Build and test tools (not shipped)

TypeScript (Apache-2.0), Vite (MIT), Vitest (MIT), Playwright (Apache-2.0), ESLint
(MIT), typescript-eslint (MIT), Prettier (MIT), Turborepo (MPL-2.0; telemetry disabled
via `TURBO_TELEMETRY_DISABLED=1`), Tailwind CSS (MIT), React plugin for Vite (MIT),
jsdom (MIT), Testing Library (MIT), resvg-js (MPL-2.0), opentype.js (MIT), pngjs
(MIT), jpeg-js (BSD-3-Clause; demo and showcase panorama encoding), esbuild (MIT; library minification), Tauri CLI (Apache-2.0 OR MIT), Rust toolchain (Apache-2.0 OR MIT),
postject 1.0.0-alpha.6 (MIT; injects the Site Server into the Node runtime at build time),
OpenLDAP `slapd` (OpenLDAP Public License; a throw-away directory for the Site Server's
LDAP tests, installed by CI only).
IWER 2.5.0 (Immersive Web Emulation Runtime, Meta; MIT) with gl-matrix (MIT) and
webxr-layers-polyfill (Apache-2.0): a WebXR headset emulator injected into Playwright
pages only (`e2e/fixtures/iwer.mjs`), never bundled into Studio or the Viewer. No network
code (URLs in it are comments).
axe-core 4.14.0 with @axe-core/playwright 4.14.0 (Deque; MPL-2.0): accessibility rules run
inside Playwright pages only (`e2e/a11y.spec.ts`), never shipped. Its only network code
re-reads a page's own cross-origin stylesheets, which our pages do not have; the e2e
network guard blocks anything off loopback regardless.
Anthropic TypeScript SDK `@anthropic-ai/sdk` 1.0.0 (Apache-2.0) with its dependencies
`@babel/runtime`, `json-schema-to-ts`, `ts-algebra`, `standardwebhooks`,
`@stablelib/base64` (MIT), `@opentelemetry/api` (Apache-2.0) and `fast-sha256`
(Unlicense): the CI bug scanner only (`tools/bug-scanner/`, its own lockfile, ADR 0021).
It calls Anthropic's API by design and is never installed into or shipped with a product.

## Vendored source

| Source | Licence | Notes |
| --- | --- | --- |
| `packaging/windows/upstream/` — `installer.nsi`, `main.wxs` from tauri-bundler 2.10.2 | Apache-2.0 OR MIT | Modified copies generated into `apps/*/src-tauri/windows/`. |
| `crates/evx-media/tests/fixtures/insta360/x5_indexed.insv` — X5 metadata test file from insta360py (© 2026 ReignBock) | MIT | Test only, never shipped; licence and provenance in the folder's `README.md` (ADR 0028). |

## Reference artwork

`brand/` holds Evactis's own reference images (logo, button kit, website captures).
They are the source of truth for the brand package and are © Evactis.
