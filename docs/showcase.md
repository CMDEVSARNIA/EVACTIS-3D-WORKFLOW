# Showcase facility — for demonstrations and the website

The showcase is a **fictional** building made to show EVACTIS 3DWORKFLOW to prospective
clients without sharing any real facility. Every room, piece of equipment, route,
contact and inspection date in it is invented; every page of its fire safety plan says
so. Never replace any of it with a client's data, and never put a client's environment
on a public website.

## What is in it

- One L-shaped floor: reception, boardroom, open office, break room, shelter-in-place
  room, mechanical room and a corridor; an outdoor scene at the assembly point.
- Two exits (main entrance, east exit), each with its evacuation route; the Viewer
  shows the nearer one from wherever the visitor stands, the other one tap away. In each
  scene the route is a trail on the floor from the visitor's feet, drawn along the route
  line from the building's geometry and ending where the floor leaves sight (ADR 0026).
- Two AEDs, six extinguishers, pull stations, first-aid kits, the water and gas shut-offs
  (main and kitchen range), the electrical main, the sprinkler riser and the fire alarm
  panel. Audiences: General, Staff & contractors (the default), Emergency services and
  Complete. Switch to **Emergency services** (or Complete) to see the panel, riser and
  electrical main.
- The full fire safety plan (PDF, English and French) from the button in reception and
  in the east corridor; a posted evacuation plan on the wall in both places.
- A training module ("New staff safety orientation"): find the AED, the range's gas shut-off,
  leave by the nearest exit, and a shelter-in-place question.
- Equipment signs at 65 % of the kit size (`settings.hotspotSize.equipment`), so they
  read on a full-HD screen without covering the rooms; Studio's "Hotspot sizes" changes it.
- A fire drill ("Sound the alarm (drill)" by the pull station in reception) and the smoke
  view (menu → settings → Conditions).

## Making the website folder

On a developer machine with the repository set up (`pnpm install`):

```
pnpm --filter @evactis-3dworkflow/showcase website
```

This renders every scene at full resolution (2048 px cube faces; about four minutes on
a 4-core PC) and packages it with the same packager Studio uses, as an
**intranet bundle** with the web-demo profile (ADR 0029), in
`target/showcase-website/Evactis showcase facility/`. Nothing is downloaded. The folder
is about 30 MB (some 1,200 files). It has no README, quick start or producer stamp, and
it opens only on `evactis.ca` and `www.evactis.ca`; anywhere else it says "This demo
runs only at evactis.ca". That is a deterrent against casual copying, not protection:
the files are public. To try the folder on another server, build it without
`--web-demo` (as the e2e fixture does).

Like every package it is signed (ADR 0030). Until Evactis has made its package key, the
build is signed with the repository's test key and its player (a development build)
trusts that key. Once the key exists, build the player as a release
(`EVX_RELEASE=1 pnpm --filter @evactis-3dworkflow/viewer build`) and add
`--sign-key <Evactis key file>` to the `website` script's packaging step, so the public
demo is signed by Evactis and its player trusts nothing else.

To only render (for example to open it in Studio's preview or the Viewer demo page):
`pnpm --filter @evactis-3dworkflow/showcase render` (into `packages/showcase/dist/`).

## Putting it on the website

The folder is plain static files with relative paths: it works from any folder of the
evactis.ca web server, with no server code, database or configuration. Previews from a
staging bucket or a CDN host name show the "runs only at evactis.ca" screen.

1. Upload the **contents** of the folder to its own folder on the web server, for
   example `/showcase/` (then `https://www.evactis.ca/showcase/`). A subdomain such as
   `demo.evactis.ca` needs that name added to the `--web-demo` list first.
2. Link to its `index.html`, or show it in a page with a frame:

   ```html
   <iframe src="/demo/index.html" title="EVACTIS 3DWORKFLOW showcase"
           style="width:100%;aspect-ratio:16/9;border:0"
           allow="fullscreen; autoplay; xr-spatial-tracking"></iframe>
   ```

3. Use HTTPS. Make sure the server sends the usual types for `.json`, `.jpg`, `.png`,
   `.pdf`, `.wav`, `.woff2` and `.js` files (every common server does by default).
4. Send every file with `Cache-Control: no-cache` (on S3: upload with
   `--cache-control no-cache`). File names do not change between versions, so a browser
   that kept an old file for a few minutes would pair it with the new manifest and stop
   on "altered file". `no-cache` still lets browsers reuse a file after a quick check.

**Keep the showcase pages free of trackers.** The pages make no requests outside their
own folder and collect nothing; that is the product's promise, and a visitor who opens
the browser's network panel will see it. Do not add the website's analytics, chat or
cookie scripts to the showcase's `index.html`; put them on the page that frames it, if
anywhere.

To update it, rebuild and replace the whole folder (files are checked against the
package's manifest; a mix of old and new files is refused).

## Changing the building

The geometry lives in `packages/showcase/src/building.ts` (rooms, doors, furniture,
equipment positions) and the tour, equipment text, routes and training in
`src/environment.ts`. Sign directions, the floor plan and the printed plan follow the
geometry. Run the package's tests (`pnpm --filter @evactis-3dworkflow/showcase test`)
after a change: they check that every sign lands on its item, that each part of the
building is sent to its nearest exit, and that the plan and PDF are made.
