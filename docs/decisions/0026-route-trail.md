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
(a doorway), or it is painted onto the wall. Studio has no trail tool yet: trails are
authored data, like `paths3d` (assumption 60); a drawing tool in the Safety tab
(clicks on the floor in the preview, suggested from the plan line, confirmed by the
author) is next. The route-banner rule "covers no arrow" is now checked against each
chevron's shape; the nearest chevrons may pass under the bottom toolbar on small screens.
