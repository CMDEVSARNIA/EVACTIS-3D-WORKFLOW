# Release procedure — EVACTIS 3DWORKFLOW

*Phase 12. The order of work for a release, from a green CI run to the kit Evactis
delivers. Details live in the linked documents; this page is the checklist.*

## 1. Before building

- [ ] CI is green on the release commit: "CI" (pnpm check, real apps offline, Site Server
      on an isolated network, standalone program, Docker image) and "Windows installers"
      (build, signatures, offline rebuild, install → launch → uninstall and package
      acceptance on Windows Server 2022 and 2025).
- [ ] Version numbers raised in `apps/*/package.json` (the apps' `tauri.conf.json` reads
      them) and the `Cargo.toml` workspace version; release notes drafted (below).
- [ ] The CycloneDX SBOM of that commit (CI artifact `sbom`, or `pnpm sbom`) checked
      against a vulnerability advisory database on a connected machine. Only the SBOM
      leaves the building.
- [ ] Windows Sandbox air-gap check passed on the release candidate
      ([windows-installers.md](windows-installers.md#air-gap-acceptance-windows-sandbox-networking-off)),
      including a machine without the WebView2 Runtime.
- [ ] On a PC whose Windows display language is French: install Studio and the Viewer
      from the bilingual setups, check the installer and the apps open in French, open an
      `.evx`, uninstall ([windows-installers.md](windows-installers.md#what-ci-proves-every-push)
      covers the rest of the installer QA matrix in CI).
- [ ] Reference-PC checks done ([performance.md](performance.md#checked-by-hand-on-reference-pcs-evactis)).
- [ ] Evactis's package signing key exists (once; ADR 0030). At the signing station, in
      Studio: **Package…** → **Create a signing key…**, saved to removable media (a
      second copy on another drive; the passphrase written down apart from both). Or,
      with the repository there: `node tools/package-key.mjs new --label "Evactis <year>"
      --out <removable media>\evactis-package-key.evxkey`. Either way a
      `<name>.public.json` is saved beside the key; on a development machine run
      `node tools/package-key.mjs trust <that file>` and commit
      `packages/package-format/keys/release.json`. A release build refuses to start
      without it. (Studio from any build of this version can make the key; a release
      Studio cannot exist before the key does.)
- [ ] WebView2 pin reviewed: `packaging/windows/webview2-pin.json` is the file you mean to
      ship (move it with `get-webview2.ps1 -UpdatePin` before the release commit, not
      after; [windows-installers.md](windows-installers.md#the-pinned-webview2-installer-adr-0023)).

## 2. Build and sign at the offline signing station

Follow [windows-installers.md](windows-installers.md#fully-offline-build-and-signing) and
[code-signing.md](code-signing.md#signing-a-release-fully-offline):

- [ ] `scripts/windows/prepare-offline-build.ps1` on a connected machine, carried over on
      removable media; then `scripts/windows/build-installers.ps1 -Offline -Release` at the station
      with networking off and the USB token inserted (`EVX_SIGN_THUMBPRINT`). Every
      program is signed: Studio, Viewer, the Viewer inside Studio, FFmpeg, the installers.
- [ ] Site Server standalone program, as a release build (`EVX_RELEASE=1` for both
      `pnpm --filter @evactis-3dworkflow/site-server build` and
      `node apps/site-server/scripts/sea.mjs --check`; the release kit refuses one that
      trusts the test package key),
      then `scripts/windows/sign.ps1` on `evactis-3dworkflow-site-server.exe`. Docker
      image: built where the pinned base image is available, exported with
      `docker save`.
- [ ] `scripts/windows/timestamp-later.ps1` on a connected machine with copies of the
      signed files (hashes only leave; option A, ADR 0008), then back to the station.
- [ ] `Get-AuthenticodeSignature` on every `.exe` and `.msi`: signer Evactis, status Valid,
      timestamp present.

## 3. The release kit

`tools/release-kit.mjs` assembles the kit from the signed files and refuses to finish
if any item is missing or an installer carries another version than the apps'
`package.json`. It never downloads anything and never overwrites an earlier kit.

```sh
pnpm sbom
node tools/release-kit.mjs --installers out/installers \
  --site-windows <folder with the signed evactis-3dworkflow-site-server.exe> \
  --site-linux apps/site-server/dist/standalone \
  --docker evactis-3dworkflow-site-server-<version>.tar.gz --commit <sha>
node tools/release-kit.mjs --verify out/release/EVACTIS-3DWORKFLOW-<version>
```

| Item | In the kit | From |
| --- | --- | --- |
| Combined setup (Viewer and/or Studio, ADR 0022): the file people start with | `installers/` | `out/installers` |
| Studio setup (NSIS, per-user or all users) and MSI (EN, FR) | `installers/` | `out/installers` |
| Viewer setup (NSIS) and MSI (EN, FR) | `installers/` | `out/installers` |
| Site Server: Windows and Linux programs with `NOTICES.txt` and `NODE-LICENSE.txt`; Docker image archive | `site-server/` | `apps/site-server/dist/standalone`, `docker save … \| gzip` |
| FFmpeg source offer (`ffmpeg\SOURCE.txt`, inside Studio) or the source archive itself | (inside Studio) | assumption 14 |
| SBOM (`evactis-3dworkflow.cdx.json`) | `sbom/` | `pnpm sbom` |
| Guides: IT deployment, Windows installers, Site Server administration, Studio and Viewer user guides (EN/FR), release notes, licences, safety-sign note | `docs/` | `docs/` |
| Windows installation guide, branded PDF in English and French (`tools/install-guide.mjs`) | `docs/` | written by the script |
| Bilingual `README.txt` (contents, how to check the kit) | top | written by the script |
| SHA-256 of every file (`SHA256SUMS.txt`, `sha256sum -c` format) | top | written by the script |

Every push also makes a **test-signed** kit in CI (workflow "Windows installers", job
"Release kit (test-signed)", artifact `release-kit-test-signed`): the same script over the
CI's test-certificate installers, proving the kit is complete and the versions agree.
Its README opens with "TEST-SIGNED BUILD: NOT FOR DELIVERY"; it is never delivered.
Only a kit assembled from the signing station's files goes to a client.

## 4. Release notes (template)

- Version, date, commit.
- What changed for people (Studio, Viewer, Site Server), in English and French.
- Known limitations (from the Assumptions in CLAUDE.md that affect users).
- Measured on the reference PCs (performance.md).
- SBOM advisory check result.

## 5. Client deliveries (per facility)

Every package is signed with Evactis's package key in Studio's Package dialog (key file
and passphrase asked each time; ADR 0030); only a release-built Studio and Viewer should
make and open deliveries. Per-facility setups are not code-signed until they pass
through the signing station (assumption 65): sign each one there before it leaves
Evactis, and give the package passphrase through a different channel than the package.
