/**
 * Other scenes an equipment item can be seen from. Suggestions only: an item appears in
 * a scene when the author adds it there (CLAUDE.md: equipment locations are placed or
 * confirmed by a person), and Studio cannot know about walls (plans are images).
 *
 * From the floor plan: the item's position and each scene's camera on the same floor
 * give the direction (with the plan's north and the scene's north, as for link
 * suggestions). Its height comes from where the author placed it in another scene:
 * that placement's pitch and its distance on the plan give the height above the eye,
 * which then gives the pitch from every other scene. Without one, a sign 1.2 m above
 * the floor is assumed.
 */
import type { Environment, PlanPoint, Scene } from '@evactis-3dworkflow/schema';
import { wrapDeg } from './ops.ts';

export interface SceneSighting {
  sceneId: string;
  /** Metres on a calibrated plan. */
  distanceM?: number;
  yaw: number;
  pitch: number;
}

export interface SightOptions {
  /** Scenes further than this are not suggested (calibrated plans only). Default 15 m. */
  maxDistanceM?: number;
  /** Most suggestions, nearest first. Default 8. */
  limit?: number;
}

/** Camera height above the floor (m), as for links and route chevrons. */
const EYE_M = 1.6;
/** Height assumed when no scene shows the item yet (centre of a wall sign). */
const DEFAULT_HEIGHT_M = 1.2;

const deg = (r: number) => (r * 180) / Math.PI;
const round1 = (n: number) => Math.round(n * 10) / 10 + 0;

/** Scenes whose panorama a direction means something in (not GLB or splat models). */
const isPanorama = (s: Scene) => s.media.type !== 'glb' && s.media.type !== 'splat';

/** Why nothing can be suggested, when that is the case. */
export type SightBlocker = 'not-on-plan' | 'no-plan' | 'no-scenes-on-plan';

export function sightings(
  env: Environment,
  equipmentId: string,
  options: SightOptions = {},
): { sightings: SceneSighting[]; blocker?: SightBlocker } {
  const { maxDistanceM = 15, limit = 8 } = options;
  const item = env.equipment.find((e) => e.id === equipmentId);
  if (!item?.planPosition) return { sightings: [], blocker: 'not-on-plan' };
  const at = item.planPosition;
  const floor = env.buildings.flatMap((b) => b.floors).find((f) => f.id === item.floorId);
  const plan = floor?.plan;
  if (!plan) return { sightings: [], blocker: 'no-plan' };
  const ppm = plan.pixelsPerMetre;

  const onPlan = env.scenes.filter(
    (s) => s.floorId === item.floorId && s.planPosition && isPanorama(s),
  );
  if (onPlan.length === 0) return { sightings: [], blocker: 'no-scenes-on-plan' };

  /** Plan vector from a scene's camera to the item: bearing (true north) and length. */
  const vector = (from: PlanPoint) => {
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    return { bearing: deg(Math.atan2(dx, -dy)) - plan.northDeg, px: Math.hypot(dx, dy) };
  };

  // Height above the eye, in plan pixels (no calibration needed): from the nearest scene
  // where the author placed it, else the default (needs a calibrated plan).
  let rise: number | null = null;
  let nearest = Infinity;
  for (const p of item.placements) {
    const s = onPlan.find((x) => x.id === p.sceneId);
    if (!s || p.position.kind !== 'spherical') continue;
    const v = vector(s.planPosition!);
    if (v.px < 1 || v.px >= nearest) continue;
    nearest = v.px;
    rise = v.px * Math.tan((p.position.pitch * Math.PI) / 180);
  }
  if (rise === null && ppm) rise = (DEFAULT_HEIGHT_M - EYE_M) * ppm;

  const placed = new Set(item.placements.map((p) => p.sceneId));
  const out: (SceneSighting & { px: number })[] = [];
  for (const s of onPlan) {
    if (placed.has(s.id)) continue;
    const v = vector(s.planPosition!);
    if (v.px < 1) continue;
    const distanceM = ppm ? v.px / ppm : undefined;
    if (distanceM !== undefined && distanceM > maxDistanceM) continue;
    out.push({
      sceneId: s.id,
      ...(distanceM !== undefined && { distanceM: round1(distanceM) }),
      yaw: round1(wrapDeg(s.northOffsetDeg + v.bearing)),
      pitch: rise === null ? -10 : round1(deg(Math.atan2(rise, v.px))),
      px: v.px,
    });
  }
  out.sort((a, b) => a.px - b.px);
  return {
    sightings: out.slice(0, limit).map((s) => ({
      sceneId: s.sceneId,
      ...(s.distanceM !== undefined && { distanceM: s.distanceM }),
      yaw: s.yaw,
      pitch: s.pitch,
    })),
  };
}
