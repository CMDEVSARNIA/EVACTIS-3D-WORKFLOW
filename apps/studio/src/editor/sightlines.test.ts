import type { Environment } from '@evactis-3dworkflow/schema';
import { demoEnvironment } from '@evactis-3dworkflow/demo-facility/environment';
import { describe, expect, it } from 'vitest';
import * as s from './safetyOps.ts';
import { sightings } from './sightlines.ts';

/** The demo's ground floor (north up, 40 px per metre), with a test item on it. */
function scene() {
  const env = demoEnvironment();
  const id = s.addEquipment(env, 'fire-extinguisher', 'f1');
  return { env, id, item: s.equipment(env, id) };
}
const lobby = (env: Environment) => env.scenes.find((x) => x.id === 'lobby')!;

describe('scenes an equipment item can be seen from', () => {
  it('says what is missing before it can suggest anything', () => {
    const { env, id } = scene();
    expect(sightings(env, id).blocker).toBe('not-on-plan');
    s.placeEquipmentOnPlan(env, id, 'f1', { x: 480, y: 1080 });
    for (const x of env.scenes) delete x.planPosition;
    expect(sightings(env, id).blocker).toBe('no-scenes-on-plan');
  });

  it('works out direction and distance from the plan, and height from a placement', () => {
    const { env, id } = scene();
    // 3 m north of the lobby camera (480, 1200), a sign 0.4 m below the eye.
    s.placeEquipmentOnPlan(env, id, 'f1', { x: 480, y: 1080 });
    const pitch = (Math.atan2(-0.4, 3) * 180) / Math.PI;
    s.placeEquipmentInScene(env, id, 'lobby', { yaw: 0, pitch });
    const got = sightings(env, id).sightings;
    // Not suggested where it is already placed; other floors and 3D models are left out.
    expect(got.map((x) => x.sceneId)).not.toContain('lobby');
    expect(got.map((x) => x.sceneId)).not.toContain('office');
    expect(got.map((x) => x.sceneId)).not.toContain('dock');
    // From the corridor camera (560, 880): 2 m west, 5 m south of it.
    const corridor = got.find((x) => x.sceneId === 'corridor')!;
    expect(corridor.distanceM).toBe(5.4);
    expect(corridor.yaw).toBeCloseTo(-158.2, 1);
    // Same height (0.4 m below the eye) seen from 5.39 m away.
    expect(corridor.pitch).toBeCloseTo((Math.atan2(-0.4, Math.hypot(2, 5)) * 180) / Math.PI, 1);
    // Nearest first.
    const d = got.map((x) => x.distanceM!);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
  });

  it('turns with each scene’s north and the plan’s north', () => {
    const { env, id } = scene();
    s.placeEquipmentOnPlan(env, id, 'f1', { x: 480, y: 1080 });
    const before = sightings(env, id).sightings.find((x) => x.sceneId === 'corridor')!.yaw;
    env.scenes.find((x) => x.id === 'corridor')!.northOffsetDeg = 30;
    const turned = sightings(env, id).sightings.find((x) => x.sceneId === 'corridor')!.yaw;
    expect(turned).toBeCloseTo(before + 30, 1);
    env.buildings[0]!.floors.find((f) => f.id === 'f1')!.plan!.northDeg = 30;
    const both = sightings(env, id).sightings.find((x) => x.sceneId === 'corridor')!.yaw;
    expect(both).toBeCloseTo(before, 1);
  });

  it('works on an uncalibrated plan (no distances, no distance limit)', () => {
    const { env, id } = scene();
    delete env.buildings[0]!.floors.find((f) => f.id === 'f1')!.plan!.pixelsPerMetre;
    s.placeEquipmentOnPlan(env, id, 'f1', { x: 480, y: 1080 });
    s.placeEquipmentInScene(env, id, 'lobby', { yaw: 0, pitch: -10 });
    const got = sightings(env, id).sightings;
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((x) => x.distanceM === undefined)).toBe(true);
    // The height still comes from the lobby placement (pixel units): lower than -10°
    // seen from further away.
    const corridor = got.find((x) => x.sceneId === 'corridor')!;
    expect(corridor.pitch).toBeGreaterThan(-10);
    expect(corridor.pitch).toBeLessThan(0);
  });

  it('leaves out scenes beyond the distance limit', () => {
    const { env, id } = scene();
    s.placeEquipmentOnPlan(env, id, 'f1', { x: 480, y: 1080 });
    const near = sightings(env, id, { maxDistanceM: 6 }).sightings.map((x) => x.sceneId);
    expect(near).toContain('corridor'); // 5.4 m
    expect(near).not.toContain('assembly'); // 23 m
  });

  it('agrees with the demo facility’s own geometry for every placed item', () => {
    // The demo's panoramas and plans are drawn from one 3D model: the direction
    // predicted from the plan must match where each item really is in its scene.
    const env = demoEnvironment();
    let checked = 0;
    for (const e of env.equipment) {
      const p = e.placements[0];
      if (!e.planPosition || !p || p.position.kind !== 'spherical') continue;
      const own = env.scenes.find((x) => x.id === p.sceneId)!;
      if (!own.planPosition || own.floorId !== e.floorId) continue;
      // An item where the camera stands (the assembly point) has no direction to check.
      const away = Math.hypot(
        e.planPosition.x - own.planPosition.x,
        e.planPosition.y - own.planPosition.y,
      );
      if (away < 20) continue;
      const trial = structuredClone(env);
      trial.equipment.find((x) => x.id === e.id)!.placements = [];
      const predicted = sightings(trial, e.id, { maxDistanceM: 50 }).sightings.find(
        (x) => x.sceneId === p.sceneId,
      );
      expect(predicted, e.id).toBeDefined();
      const dyaw = Math.abs(((predicted!.yaw - p.position.yaw + 540) % 360) - 180);
      expect(dyaw, `${e.id} in ${p.sceneId}`).toBeLessThan(1.5);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(8);
    expect(lobby(env).planPosition).toEqual({ x: 480, y: 1200 });
  });
});
