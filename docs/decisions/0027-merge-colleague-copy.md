# 0027 — Splitting the work: copy for a colleague, then merge back

**Context.** One project is often built by two people (for example, one person takes the
ground floor and another the upper floors). Projects are folders on the author's own
computer with no server, so there is no shared live document. Evactis asked for a way
to merge two people's work (2026-12-15) and chose "copy, then merge back" over merging
two unrelated projects or splitting by floor into sub-projects.

**Decision.**
- **Copy for a colleague** (Versions tab) saves the project, then a permanent version
  named "Copy for a colleague", then copies the whole project folder (project file,
  media, versions) to a folder the author picks: a USB drive or a shared folder. The
  copy is written to a hidden folder and renamed when complete; it never overwrites a
  folder that exists. Nothing goes over a network unless the author picks a network
  folder.
- **Merge a colleague's copy** opens the copy read only and finds the **base**: the
  newest version both projects hold with identical content (the "Copy for a colleague"
  one, unless both kept working from a later shared one). Without a shared version the
  merge is refused: Studio cannot tell who changed what. A copy of another project (a
  different environment id) is refused too.
- **Three-way merge, item by item** (`apps/studio/src/editor/merge.ts`): scenes,
  hotspots, equipment, routes, postings, modules and the other collections by id;
  floors inside their building; settings key by key; title, facility, start scene,
  autopilot and skin as single values. An item changed on one side only takes that
  side's version (added, changed or removed); changed the same way on both sides is
  taken; changed differently on both sides (or edited on one, removed on the other) is
  a **conflict** the author resolves: "Keep mine" or "Take theirs" (mine by default),
  shown with both names when they differ.
- **Items are taken whole**, never mixed field by field, so a safety confirmation
  always stays with the version of the item it confirmed (ADR 0012). A new item from
  the colleague arrives as they left it: unconfirmed unless they confirmed it.
- **A removal is not applied while the merged project still refers to the item** (a
  scene a new hotspot links to); it is kept and listed. The merged project is validated
  with the schema; any problem blocks the merge and is listed.
- **Applying** saves a version "Before merging …", copies the colleague's media that
  this project lacks (asset folders by plain hex id only, through a staging folder,
  cancellable), then replaces the document in one undo step and saves.

**Consequences.**
- After a merge the base is still the original copy's version, so merging the same copy
  again would show the first round's edits again as conflicts. For another round, make a
  fresh copy (the guide says so; the success message too).
- Two people adding different items under the same id (rare: Studio makes ids from names
  and checks them) is a conflict and only one can be kept.
- Media is never removed by a merge; unused media can be removed in the library.
- No server, no lock and no live co-editing: the Site Server (ADR 0019) is for notes
  and guided sessions on delivered environments, not authoring.
