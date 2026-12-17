# 0030 — Delivery packages are signed with Evactis's offline key

**Context.** Since Phase 10 every package lists each file's SHA-256 in its manifest, and
readers refuse a file that does not match (ADR 0018). Readers did not check the manifest
itself, though. Anyone could edit a package, recompute the hashes in the manifest, and
hand it on; the security review (Phase 12) listed this as an open item (assumption 82).
Evactis asked (2026-12-17) that packages be signed, so that a Viewer refuses anything
Evactis did not make or that was changed afterwards. Two constraints applied: no cloud
signing ("completely offline"), and nothing secret in CI.

**Decision.**
- **Signature.** `evx-manifest.sig`, next to the manifest in every package kind, holds an
  Ed25519 signature (JSON: format, `alg`, `keyId`, signature) over the manifest's exact
  bytes, prefixed with `EVACTIS 3DWORKFLOW package manifest v1\n`. The manifest lists
  every other file with its hash, so the signature covers the whole package. Encrypted
  packages are signed too: the manifest is not secret.
- **Readers.** `PackageReader.open` in TypeScript (every player, the Site Server's upload
  check and pages) and `Package::open` in Rust (the desktop Viewer) check the signature
  first. They refuse an unsigned package, a package signed with a key they do not trust,
  and a manifest changed after signing, before they read anything else. Verification is
  strict RFC 8032 on both sides (`zip215: false`, `verify_strict`). The info panel names
  the key ("Signed with: …"). A shared vector (`crates/evx-package/tests/vector.json`)
  keeps the two implementations in step.
- **Trusted keys.** `packages/package-format/keys/release.json` lists Evactis's public
  keys and is compiled into every reader (TypeScript import, Rust `include_str!`).
  `keys/test.json` is a test key whose private half is in the repository
  (`test-signing-key.json`, passphrase `evactis-test-signing-key`). CI and development
  builds use it, in the same way CI uses a test code-signing certificate.
- **Release builds trust only Evactis's keys.** With `EVX_RELEASE=1`
  (`build-installers.ps1 -Release`), the bundlers swap `release-build.ts` for its
  `.release.ts` twin (`tools/release-keys.mjs`) and the Rust build sets
  `cfg(evx_release)`. The test key is then not in the build at all, and the build fails
  while `release.json` is empty. Each build writes `package-keys.json` with the keys it
  trusts. `tools/release-kit.mjs` refuses a delivery kit whose installers or Site Server
  programs trust the test key.
- **The private key** is made and kept offline by Evactis:
  Studio's **Create a signing key…** (Package dialog), or `node tools/package-key.mjs new`,
  on the signing station writes a key file. The 32-byte seed is sealed with a passphrase
  (Argon2id 64 MiB + AES-256-GCM, as in encrypted packages), and its public half is saved
  beside it as `<name>.public.json`, which `node tools/package-key.mjs trust` adds to
  `release.json`. Studio makes it so the station needs no Node.js or repository (added
  2026-12-17). Keep the file on
  removable media with a backup, never on a networked PC or in the repository. Studio's
  Package dialog (and the Training tab's SCORM export) asks for the key file and its
  passphrase on every run. It reads the file's text, opens the key in memory for that
  package, and never stores the path or the passphrase. The command-line packager takes
  `--sign-key` and falls back to the test key with a warning.

**What it does and does not do.**
- It stops a changed or substituted `.evx` (or portable, installer, intranet, SCORM)
  package from opening in a Viewer built by Evactis. It also stops the Site Server from
  accepting one. The desktop Viewer is the strong case: its trusted keys are inside a
  code-signed program.
- In the browser kinds, the player ships inside the package. Someone who edits the
  player can make it skip the check. There, the signature protects people who open the
  package as delivered and catches accidental mixing of packages. It cannot stop a
  determined forger who controls the files. The same holds for the web-demo host check
  (ADR 0029). Neither is called "protection" in the product.
- It is not copy protection: a signed package can be copied freely.
- Losing the key file or its passphrase means making a new key. Keep the old public
  entry in `release.json` for as long as packages signed with it are in use. A stolen key
  file is still protected by its passphrase. If both are lost or stolen, remove the entry
  and rebuild the Viewers.

**Consequences.** Packages made before this change, which are unsigned, no longer open.
Schema v1 and the package format are unreleased, so nothing in the field is affected.
Rebuild any test deliveries. The public showcase on evactis.ca needs a rebuild with the
release key once Evactis has made it. Every packaging run in Studio needs the key file at
hand. The players carry @noble/curves (MIT) for the check. The desktop Viewer gains
`ed25519-dalek` (BSD-3-Clause).
