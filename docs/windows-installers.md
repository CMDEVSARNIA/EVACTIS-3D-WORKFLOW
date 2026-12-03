# Windows installers — build, behaviour and offline acceptance

## Build

```powershell
pnpm install
pnpm turbo run build
$env:EVX_SIGN_THUMBPRINT = scripts/windows/new-test-cert.ps1   # or the Evactis cert's thumbprint
scripts/windows/build-installers.ps1                             # → out\installers\
```

Unsigned local builds: skip `EVX_SIGN_THUMBPRINT`. CI: `.github/workflows/windows.yml`.

### The pinned WebView2 installer (ADR 0023)

The setups embed exactly the WebView2 offline installer named in
`packaging/windows/webview2-pin.json` (SHA-256, size, date). `get-webview2.ps1` checks
any copy in `target\webview2`, downloads a missing one, and stops the build if the file
is not the pinned one. CI keeps the file in a cache keyed by the pin.

If the build stops with "The pinned WebView2 installer ... is no longer available",
Microsoft now serves a newer file and no copy of the pinned one was kept. To move to it:

1. On a connected machine: `scripts\windows\get-webview2.ps1 -UpdatePin` (downloads the
   newest file, checks Microsoft's signature, rewrites the pin).
2. Build and test the installers (`build-installers.ps1`, smoke test, or let CI run).
3. Commit `packaging/windows/webview2-pin.json` and note the change in the release notes
   (the setups' size changes with it).

### Fully offline build and signing

1. On a connected machine, once per dependency change: `scripts\windows\prepare-offline-build.ps1`
   (fills the pnpm store, Cargo registry, `target\webview2` (the pinned WebView2 offline
   installer, SHA-256 and Microsoft signature checked) and `target\.tauri` tools: NSIS, WiX).
2. Move the repository folder, `%LOCALAPPDATA%\pnpm\store` and `%USERPROFILE%\.cargo` to
   the offline station (or disconnect this machine).
3. `scripts\windows\build-installers.ps1 -Offline` — Cargo/pnpm run offline and every
   toolchain HTTP request goes to a dead proxy, so a missing cache fails instead of
   downloading. Signing with the USB token works offline; timestamps are added later
   if wanted (`docs/code-signing.md`).

CI runs step 3 after every build to keep this path working.

Installer behaviour (both apps): branded EN/FR wizard (language selector, licence,
install mode, location, Start-menu folder, desktop shortcut option, finish); default
`C:\Program Files\EVACTIS\3DWORKFLOW\<App>`; per-user option; Start-menu folder
"EVACTIS 3DWORKFLOW"; Apps & features entry with publisher Evactis; `.evxproj` → Studio,
`.evx` → Viewer with branded icons; in-place upgrades; downgrades refused; uninstall
asks before deleting app data and never touches `Documents\EVACTIS 3DWORKFLOW`.
Details and the template changes: `docs/decisions/0006-installer-templates.md`.

## What CI proves (every push)

The combined setup (`EVACTIS-3DWORKFLOW-<version>-x64-Setup.exe`, ADR 0022) is built by the
same script and smoke-tested twice per runner: the Viewer per user, Studio for all users.
After a green run on a push, the job "Test build on the Releases page" replaces the
pre-release `v<version>-test` with that run's combined setup, the test-build installation
guide (EN/FR) and `SHA256SUMS.txt`, so testers download one file that does not expire.
It carries the test certificate and is titled "not for delivery". Windows 11 Smart App
Control blocks it (it accepts only certificates from authorities Microsoft trusts, and
offers no "Run anyway"), so testers use a PC where it is off, a VM or Windows Sandbox;
only the release signed at the offline station runs where it is on.

`windows.yml` builds and signs both installers, then on Windows Server 2022 and 2025:
NSIS per-machine, MSI per-machine and NSIS per-user (both apps) are each
installed silently, checked (path, signature, file properties, Start menu, Apps &
features, publisher, association, file icon), launched with `--smoke-test` (the app
must render its UI in WebView2, talk to the Rust core and report **zero** network
attempts), then uninstalled and checked for leftovers. Studio also imports a 12K
panorama and a 360 video (`--smoke-import`); the panorama run adds `--smoke-preview`:
the panorama becomes a scene, the Tour preview (the real Viewer, WebGL in WebView2) must
draw it, and at least 50 % of the preview's pixels must be lit (`previewLit` in the
report; ADR 0026). This is what catches a black preview, such as tiles refused by WebGL
because they come from `http://asset.localhost`, another origin than the page.

**Installer QA matrix** (`scripts/windows/installer-qa.ps1`, Phase 12), with the Viewer:

| Case | Checked |
| --- | --- |
| Upgrade | An older release (a copy of the MSI with version 0.0.1 and a new product code) is installed, then the real MSI upgrades it: one Apps & features entry, the new version, the signed program in place. |
| Downgrade | Installing the older MSI over the new one is refused; the new version stays. |
| French | The fr-FR MSI installs (Apps & features entry in French, language 1036) and uninstalls. |
| Accents and an apostrophe in the path | The MSI installs to `C:\Données d'Évactis\Visionneuse 3D` (`INSTALLDIR`); the app starts from there, renders and makes no network request; double-click points there; uninstall removes it. |
| Clean uninstall | After each case: no program folder, Start menu shortcut, Apps & features entry, ProgID, `.evx` association or remembered install location. Kept on purpose and listed as INFO: per-user app data and empty parent folders. |
| Per-user, then per-machine | The per-machine MSI installs to Program Files even after a per-user setup was installed and removed on the same account (it no longer reuses the setup's folder in AppData). |

Not covered by a hosted runner: a Windows installation whose display language is French
(the runners are English). That check is part of the release procedure on a French PC.

**Limits of a hosted runner:** the network adapter cannot be disabled without killing
the job, so "networking disabled" there means outbound traffic is firewalled for the
installer, msiexec, the app and all WebView2 processes, plus a dead WinHTTP proxy. The
runner images also already have WebView2, so the embedded offline WebView2 installer is
not exercised. Both gaps are closed by the acceptance run below.

## Air-gap acceptance (Windows Sandbox, networking off)

Windows Sandbox starts from a clean image with no WebView2 runtime on Windows 10 and
an older one on some Windows 11 builds — the closest thing to a fresh client machine.

1. Enable *Windows Sandbox* (Windows 10/11 Pro or Enterprise).
2. Put the installers and `scripts\windows\` in `C:\evx-test\` on the host.
3. Double-click `docs\testing\windows-sandbox-offline.wsb` (networking disabled,
   `C:\evx-test` mapped read-only).
4. In the sandbox, open PowerShell as administrator and run:
   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   C:\evx-test\scripts\windows\smoke-test.ps1 -App Viewer -Installer (Get-ChildItem C:\evx-test\EVACTIS-3DWORKFLOW-Viewer-*-setup.exe).FullName -LogDir $env:TEMP\smoke
   C:\evx-test\scripts\windows\smoke-test.ps1 -App Studio -Installer (Get-ChildItem C:\evx-test\EVACTIS-3DWORKFLOW-Studio-*-en-US.msi).FullName -LogDir $env:TEMP\smoke
   ```
   For a test-signed build, first import `signer.cer` into *Trusted Root* and *Trusted
   Publishers* inside the sandbox.
5. **Delivery packages (Phase 10).** Also copy the `delivery-packages` CI artifact
   (`Evactis Demo Centre Setup.exe`, `portable\`, `demo*.evx`) to
   `C:\evx-test\packages\`, then in the sandbox:
   ```powershell
   C:\evx-test\scripts\windows\package-acceptance.ps1 -Packages C:\evx-test\packages -ViewerInstaller (Get-ChildItem C:\evx-test\EVACTIS-3DWORKFLOW-Viewer-*-setup.exe).FullName -LogDir $env:TEMP\packages
   ```
   On Windows 10 the sandbox has no WebView2 Runtime, which is the point: the
   per-facility setup must install it from its embedded offline installer (the first
   check that matters). Before running the script, note whether
   `HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`
   exists. The script runs the portable viewer *after* that install, so it proves the
   portable folder runs, not that it runs without WebView2. To check that case, open a
   fresh sandbox and double-click `portable\EVACTIS-3DWORKFLOW-Viewer.exe` first.
   Without a bundled fixed runtime it is expected to fail (assumption 66, ADR 0018).
6. Repeat on Windows 10 22H2 and Windows 11 hosts. Record results in the phase notes.
