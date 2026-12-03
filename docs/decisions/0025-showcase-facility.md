# 0025 — A fictional showcase facility for sales and the website

**Context.** Evactis needs something to show prospective clients without sharing any
real facility: every client's photos, plans and equipment locations are sensitive
(positioning requirement 4). The request (2026-12) was a simple L-shaped building with
4–6 rooms, two emergency exits, a safe room, a couple of AEDs, fire extinguishers, water
and gas shut-offs and a hotspot with the full fire safety plan, and possibly a version on
the Evactis website that visitors can try.

**Decision.**
- **A separate package, `packages/showcase`**, beside the demo facility. The demo stays
  the test fixture every e2e test and visual baseline depends on; the showcase is made to
  sell, and can change without moving a baseline.
- **Drawn, furnished rooms** from our own small ray tracer (boxes, cylinders, spheres,
  painted wall items, soft ambient occlusion, edge supersampling), rendered with Node
  worker threads: no photographs, no 3D assets from elsewhere, no new dependencies, and
  the same geometry gives the panoramas, the floor plan, equipment directions and the
  printed plan. Deterministic: the same commit renders the same files.
- **The building:** reception, boardroom, open office, break room, shelter-in-place room
  (interior, no windows) and mechanical room on one L-shaped floor, a corridor, two exits
  (main entrance and east exit) and an assembly point on the west lawn. 21 equipment
  items: 2 AEDs, 6 extinguishers, 2 pull stations, the fire alarm panel, 3 first-aid kits,
  water, gas (main and kitchen range), electrical main, sprinkler riser, both exits and the
  shelter-in-place room. Panel, riser and electrical main are for first responders only.
- **Each equipment sign appears in every scene that sees the item** (a ray from the
  camera reaches it, in the item's own room), so nothing is signed through a wall.
- **Two primary routes, one per exit,** each with starts only in the scenes it passes
  (as Studio suggests them). The Viewer then sends each half of the building to its
  nearer exit; the other exit is one tap away.
- **The fire safety plan** is a six-page letter PDF (English then French): building
  information, the floor plan with equipment and both routes, and procedures, each page
  marked as a sample for a fictional building, with the verify-on-site note and a date.
  Contact numbers are fictional 555 numbers.
- **Confirmations** carry a fixed name, "Evactis showcase data (fictional building, not a
  real site)": the safety rules (only confirmed content routes or prints) are kept, and
  the data never pretends a person checked a real building.
- **The website version is the intranet bundle** made by the real packager: static files,
  relative paths, strict CSP, no network calls. `pnpm --filter
  @evactis-3dworkflow/showcase website` renders at full resolution and writes the folder
  to `target/showcase-website/`. Hosting notes: `docs/showcase.md`.
- Rendering is a script (`render`), not `build`, so `pnpm check` does not spend minutes on
  it; the unit tests cover the data, and `e2e/showcase.spec.ts` renders quickly (512 px
  faces) and packages it, with the network blocked.

**Consequences.** Rooms look drawn, not photographed: the point is the product, not
the picture. Inspection dates show only the last inspection (a fixed "next" date would
read as overdue weeks after publishing). Changing the building means editing
`building.ts` and re-rendering (about four minutes on 4 cores for the full set).
