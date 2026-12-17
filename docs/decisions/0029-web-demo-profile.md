# 0029 — A web-demo profile for the showcase on evactis.ca

**Context.** The showcase (ADR 0025) is published on www.evactis.ca as an intranet
bundle. Like every package, it carried a README, a bilingual quick-start PDF and a
producer stamp ("EVACTIS 3DWORKFLOW 1.x (command-line packager)"), and it opened from
any web server. Evactis asked (2026-12-17) that the public demo say less about how it
was made and not simply work when its folder is copied to another site.

**Decision.** `buildDelivery({ webDemo: { hosts } })` (CLI `--web-demo host,host`) makes
an intranet bundle that:
- leaves out the README and the quick-start PDF, and writes an empty producer;
- records `demo.hosts` (1–8 lower-case host names) in the manifest;
- opens only when the page's host is one of them; elsewhere the player shows "This demo
  runs only at evactis.ca" (EN/FR) and loads nothing else from the package;
- shows a small "Demo · evactis.ca" note in the corner of the Viewer (no pointer events,
  above the toolbar), and no package stamp in the information panel.

It cannot be encrypted and only an intranet bundle can be a web demo. The showcase's
`website` script uses it with `evactis.ca,www.evactis.ca`; the e2e fixture still builds
an ordinary bundle so it opens at 127.0.0.1.

**What it is not.** The host check is a **deterrent against casual copying, not
protection**: the files are public, and anyone can edit `player.js` or the manifest's
`demo` entry and serve the copy elsewhere. Nothing in the docs or UI calls it protection.
The manifest itself stays public and readable: the player needs it to check every file,
so the file list, sizes and hashes are visible (as they are in the browser's network
panel anyway). The package format and player are unchanged apart from the optional
`demo` field, so a web demo is checked exactly like any other package.

**Consequences.** A copy of the website folder cannot be previewed from staging storage
or a CDN host name; it opens only on the listed hosts (or after rebuilding without
`--web-demo`). Signed packages (ADR 0030) are the separate answer to tampering.
