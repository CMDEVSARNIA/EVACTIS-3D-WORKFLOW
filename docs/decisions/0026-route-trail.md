# 0026 — The evacuation route as a trail on the floor from the reader's feet

**Context.** A route was shown in each scene as six flat chevrons in a straight column,
starting about 2 m ahead and pointing along one start heading. They faced the screen
rather than lying on the floor, and could not turn through a doorway or round a corner
inside a room. Evacuation route arrows should start where the reader stands and lie on
the floor the whole way (Evactis request, 2026-12-05, after a mock-up on the showcase).

**Decision.**
- **Trail** (`Route.trails`, additive to schema v1, default none): per panorama scene, a
  line of floor directions (yaw, pitch below the horizon) in walking order. The trail
  starts under the camera; the floor is assumed flat, 1.6 m below the eye, as for links.
  Like every route, it is drawn or accepted by a person, never generated.
- **Drawing:** chevrons every 0.75 m (the first 0.45 m from the feet), 0.5 m across close
  by and up to 0.9 m far away, laid flat and projected in true perspective (one SVG over
  the panorama), safety green with a white edge, lit one after another towards the exit
  (still with reduced motion). A chevron partly behind the reader is not drawn.
- **Without a trail** the Viewer draws a straight trail from the feet towards the
  scene's start heading, at most 8 m: every existing route gets the new look.
- **3D scenes** draw their `paths3d` the same way (flat on the model's floor).
- **Links under the trail:** a floor-arrow link the trail covers (within 0.9 m) is not
  drawn over it but still works by click and keyboard; keyboard focus shows it.
- **VR** receives the nearest 20 chevrons.
- **Showcase:** trails follow the route line from the building's geometry and stop before
  the first chevron that would land partly on a wall or furniture (checked by test).

**Consequences.** A panorama has no depth, so the trail is right only where the floor is
flat and the capture height is close to 1.6 m; it must end where the floor leaves sight
(a doorway), or it is painted onto the wall. The route-banner rule "covers no arrow" is now checked against each
chevron's shape; the nearest chevrons may pass under the bottom toolbar on small screens.

**Studio (amended 2026-12-07).** Each scene along a route has a **Trail** button in the
Safety tab: the preview turns to look down the walking direction, and the author clicks
points on the floor (a click at or above the horizon is refused with a note), or adds
the centre of the view by keyboard. **Suggest from the plan line** offers points every
2 m along the route line, up to 15 m from the scene; plans show no walls, so the note
asks the author to undo points until no chevron passes a wall or door. The preview draws
the trail as it is drawn; **Apply trail** saves it as one undoable step and, like a
redrawn line, clears the route's confirmation. An empty trail removes it (the straight
fallback). 3D scenes keep `paths3d`, still authored data (assumption 60).
