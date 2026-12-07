import {
  allFloors,
  distanceToPolyline,
  EnvironmentSchema,
  routesForScene,
  type Environment,
} from '@evactis-3dworkflow/schema';
import { demoEnvironment } from '@evactis-3dworkflow/demo-facility/environment';
import { describe, expect, it } from 'vitest';
import * as ops from './ops.ts';
import { EditError, InUseError } from './ops.ts';
import * as s from './safetyOps.ts';

const valid = (env: Environment) => {
  const r = EnvironmentSchema.safeParse(env);
  if (!r.success)
    throw new Error(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n'));
};
const who = { by: 'J. Tremblay', at: '2026-10-19T10:00:00-04:00' };

describe('safety editing operations', () => {
  it('places signs and hotspots on the model surface in GLB and splat scenes', () => {
    const env = demoEnvironment();
    const id = s.addEquipment(env, 'fire-extinguisher', 'f1');
    const point = { x: 1.23456, y: 0.98765, z: -2.5 };
    s.placeEquipmentInScene(env, id, 'dock', { yaw: 10, pitch: -5, point });
    expect(s.equipment(env, id).placements).toEqual([
      { sceneId: 'dock', position: { kind: 'world', x: 1.235, y: 0.988, z: -2.5 }, style: 'A' },
    ]);
    const h = ops.addHotspot(env, 'mechanical', { yaw: 0, pitch: 0, point }, 'info');
    expect(ops.hotspot(env, h).position).toEqual({ kind: 'world', x: 1.235, y: 0.988, z: -2.5 });
    // Dragged in the preview: onto the surface found there.
    ops.moveHotspot(env, h, { yaw: 0, pitch: 0, point: { x: 0, y: 1, z: -3 } });
    expect(ops.hotspot(env, h).position).toEqual({ kind: 'world', x: 0, y: 1, z: -3 });
    valid(env);
  });

  it('adds equipment, places it in a scene and on the plan, and needs confirming again after a move', () => {
    const env = demoEnvironment();
    const id = s.addEquipment(env, 'fire-extinguisher', 'f1');
    expect(id).toBe('fire-extinguisher');
    s.updateEquipment(env, id, { tag: 'FE-104', lastInspection: '2026-10-01', label: undefined });
    s.placeEquipmentInScene(env, id, 'corridor', { yaw: 270.004, pitch: -10 });
    s.placeEquipmentOnPlan(env, id, 'f1', { x: 520.04, y: 400 });
    s.confirmEquipment(env, id, who);
    const e = s.equipment(env, id);
    expect(e).toMatchObject({
      tag: 'FE-104',
      placements: [{ sceneId: 'corridor', position: { kind: 'spherical', yaw: -90, pitch: -10 } }],
      planPosition: { x: 520, y: 400 },
      confirmed: who,
    });
    // Details keep the confirmation; moving it does not.
    s.updateEquipment(env, id, { nextInspection: '2026-11-01' });
    expect(e.confirmed).toEqual(who);
    // So does its sign size (how it looks, not where it is).
    s.updateEquipment(env, id, { size: 1.5 });
    expect(e).toMatchObject({ size: 1.5, confirmed: who });
    s.updateEquipment(env, id, { size: undefined });
    expect(e.size).toBeUndefined();
    s.placeEquipmentInScene(env, id, 'corridor', { yaw: -80, pitch: -10 });
    expect(e.confirmed).toBeUndefined();
    expect(e.placements).toHaveLength(1);
    s.confirmEquipment(env, id, who);
    s.setEquipmentType(env, id, 'fire-alarm');
    expect(e.confirmed).toBeUndefined();
    expect(() => s.confirmEquipment(env, id, { by: '  ', at: who.at })).toThrow(EditError);
    valid(env);
    s.removePlacement(env, id, 'corridor');
    s.removeEquipment(env, id);
    expect(env.equipment.some((x) => x.id === id)).toBe(false);
    expect(() => s.removeEquipment(env, 'ap-a')).toThrow(/routes end here/);
  });

  it('adds custom types with a short symbol', () => {
    const env = demoEnvironment();
    const t = s.addEquipmentType(env, {
      name: { en: 'Gas shut-off', fr: 'Robinet de gaz' },
      category: 'utility',
      symbol: 'gas!',
    });
    expect(env.equipmentTypes.find((x) => x.id === t)).toMatchObject({
      id: 'gas-shut-off',
      symbol: 'GAS!',
    });
    s.addEquipment(env, t, 'f2');
    valid(env);
  });

  it('suggests the scenes a drawn route passes, in walking order, and their headings', () => {
    const env = demoEnvironment();
    const south = s.route(env, 'route-south');
    // The demo's own route: lines in order (the corridor branch is the last line), and
    // every heading comes back from the drawing.
    expect(s.suggestRouteScenes(env, south)).toEqual([
      'electrical',
      'office',
      'stairwell',
      'lobby',
      'assembly',
      'corridor',
    ]);
    for (const start of south.starts) {
      if (start.sceneId === 'assembly') continue;
      const h = s.suggestHeading(env, south, start.sceneId)!;
      const diff = Math.abs(((h.yaw - start.heading.yaw + 540) % 360) - 180);
      expect(diff, start.sceneId).toBeLessThan(1);
    }
    expect(s.suggestHeading(env, south, 'nope')).toBeNull();
  });

  it('builds a route from a drawing; any change needs confirming again', () => {
    const env = demoEnvironment();
    const north = s.route(env, 'route-north');
    const id = s.addRoute(env, {
      name: { en: 'West door', fr: 'Porte ouest' },
      priority: 'secondary',
      assemblyPointId: 'ap-a',
      floorId: 'f1',
      points: north.segments[2]!.points,
    });
    expect(() => s.confirmRoute(env, id, who)).toThrow(/scenes the route passes/);
    const r = s.route(env, id);
    s.setRouteScenes(env, id, s.suggestRouteScenes(env, r));
    expect(r.sceneSequence).toEqual(['stairwell', 'lobby', 'corridor', 'assembly']);
    for (const sc of r.sceneSequence) {
      const h = s.suggestHeading(env, r, sc);
      if (h) s.setRouteHeading(env, id, sc, h);
    }
    s.confirmRoute(env, id, who);
    valid(env);
    s.setRouteSegment(env, id, null, 'f2', north.segments[1]!.points);
    expect(r.confirmed).toBeUndefined();
    expect(() =>
      s.addRoute(env, {
        name: { en: 'X' },
        priority: 'primary',
        assemblyPointId: 'fe-101',
        floorId: 'f1',
        points: [
          { x: 1, y: 1 },
          { x: 2, y: 2 },
        ],
      }),
    ).toThrow(/assembly point/);
    expect(() => s.removeRouteSegment(env, 'route-south', 0)).not.toThrow();
    // Only confirmed routes reach the Viewer and print.
    s.unconfirm(env, 'route', 'route-south');
    expect(routesForScene(env, 'lobby', 'staff').primary?.id).toBe('route-north');
    s.removeRoute(env, id);
    valid(env);
  });

  it('suggests a floor trail along the plan line, from the reader onwards', () => {
    const env = demoEnvironment();
    const south = s.route(env, 'route-south');
    let checked = 0;
    for (const id of south.sceneSequence) {
      const trail = s.suggestTrail(env, south, id);
      if (!trail) continue;
      const sc = env.scenes.find((x) => x.id === id)!;
      const fl = allFloors(env).find((f) => f.id === sc.floorId)!;
      const scale = fl.plan!.pixelsPerMetre ?? 20;
      const lines = south.segments.filter((g) => g.floorId === sc.floorId);
      let prev = 0;
      let last = sc.planPosition!;
      for (const p of trail) {
        expect(p.pitch, id).toBeLessThan(-1);
        // Back to the plan: every point lies on the drawn line, ahead of the last one.
        const d = 1.6 / Math.tan((-p.pitch * Math.PI) / 180);
        const b = ((p.yaw - sc.northOffsetDeg + fl.plan!.northDeg) * Math.PI) / 180;
        const at = {
          x: sc.planPosition!.x + Math.sin(b) * d * scale,
          y: sc.planPosition!.y - Math.cos(b) * d * scale,
        };
        const off = Math.min(...lines.map((g) => distanceToPolyline(at, g.points))) / scale;
        expect(off, id).toBeLessThan(0.15);
        expect(d, id).toBeLessThanOrEqual(15.05);
        expect(d, id).toBeGreaterThanOrEqual(prev - 0.05);
        // A point every 2 m or closer, so undoing one shortens it a little.
        expect(Math.hypot(at.x - last.x, at.y - last.y) / scale, id).toBeLessThanOrEqual(2.05);
        last = at;
        prev = d;
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(2);
    expect(s.suggestTrail(env, south, 'nope')).toBeNull();
    // Capped: a short reach stops partway along the line.
    const short = s.suggestTrail(env, south, 'office', 3)!;
    const far = short.at(-1)!;
    expect(1.6 / Math.tan((-far.pitch * Math.PI) / 180)).toBeLessThanOrEqual(3.05);
  });

  it('sets a route trail the author drew; any change needs confirming again', () => {
    const env = demoEnvironment();
    const r = s.route(env, 'route-south');
    s.confirmRoute(env, r.id, who);
    const pts = [
      { yaw: 10.123, pitch: -40 },
      { yaw: 12, pitch: -20 },
    ];
    s.setRouteTrail(env, r.id, 'office', pts);
    expect(r.confirmed).toBeUndefined();
    expect(r.trails.find((t) => t.sceneId === 'office')?.points).toEqual([
      { yaw: 10.12, pitch: -40 },
      { yaw: 12, pitch: -20 },
    ]);
    valid(env);
    // Replaced, then removed (the Viewer falls back to a straight trail).
    s.setRouteTrail(env, r.id, 'office', [{ yaw: 0, pitch: -30 }]);
    expect(r.trails.filter((t) => t.sceneId === 'office')).toHaveLength(1);
    s.setRouteTrail(env, r.id, 'office', []);
    expect(r.trails.some((t) => t.sceneId === 'office')).toBe(false);
    // Refused: above the floor, a scene not on the route, a 3D scene.
    expect(() => s.setRouteTrail(env, r.id, 'office', [{ yaw: 0, pitch: -0.5 }])).toThrow(
      EditError,
    );
    expect(() => s.setRouteTrail(env, r.id, 'dock', pts)).toThrow(/add the scene/);
    s.setRouteScenes(env, r.id, [...r.sceneSequence, 'dock']);
    expect(s.sceneIs3d(env, 'dock')).toBe(true);
    expect(() => s.setRouteTrail(env, r.id, 'dock', pts)).toThrow(/3D path/);
    // Taking a scene off the route drops its trail.
    s.setRouteTrail(env, r.id, 'office', pts);
    s.setRouteScenes(
      env,
      r.id,
      r.sceneSequence.filter((x) => x !== 'office'),
    );
    expect(r.trails.some((t) => t.sceneId === 'office')).toBe(false);
    valid(env);
  });

  it('places postings and locks the audience', () => {
    const env = demoEnvironment();
    const p = s.addPosting(
      env,
      'f2',
      { x: 500, y: 600 },
      { en: 'Office door', fr: 'Porte du bureau' },
    );
    s.updatePosting(env, p, { facingDeg: -90, sceneId: 'office' });
    expect(env.postings.find((x) => x.id === p)).toMatchObject({
      facingDeg: 270,
      sceneId: 'office',
    });
    s.setAudienceLock(env, true, 'first-responders');
    expect(env.settings).toMatchObject({
      lockAudience: true,
      defaultAudienceId: 'first-responders',
    });
    expect(() => s.setAudienceLock(env, true, 'nobody')).toThrow(EditError);
    valid(env);
    s.removePosting(env, p);
    expect(InUseError).toBeDefined();
  });
});
