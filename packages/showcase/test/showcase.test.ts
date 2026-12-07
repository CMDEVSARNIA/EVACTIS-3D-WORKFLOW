import { findMissingTranslations, routesForScene } from '@evactis-3dworkflow/schema';
import { PDFDocument } from 'pdf-lib';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { DOORWAYS, EQUIPMENT, ROOMS, SCENES, sceneDef, wallPlane, world } from '../src/building.ts';
import { PLAN_H, PLAN_W, SHOWCASE_CONFIRMATION, showcaseEnvironment } from '../src/environment.ts';
import { fireSafetyPlan } from '../src/fire-safety-plan.ts';
import { drawPlan } from '../src/plan.ts';
import { dir, tracer } from '../src/render.ts';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs') as typeof import('pngjs');

describe('showcase facility', () => {
  const env = showcaseEnvironment();
  const count = (typeId: string) => env.equipment.filter((e) => e.typeId === typeId).length;

  it('is the requested building: L-shaped, 4–6 rooms, 2 exits, a safe room, AEDs, extinguishers, shut-offs', () => {
    const rooms = Object.values(ROOMS).filter((r) => r.id !== 'corridor');
    expect(rooms.length).toBeGreaterThanOrEqual(4);
    expect(rooms.length).toBeLessThanOrEqual(6);
    // An L: the boardroom wing sticks out north of the main bar.
    expect(ROOMS.boardroom.z0).toBeLessThan(
      Math.min(...rooms.filter((r) => r.id !== 'boardroom').map((r) => r.z0)),
    );
    expect(count('exit')).toBe(2);
    expect(count('shelter-in-place')).toBeGreaterThanOrEqual(1);
    expect(count('aed')).toBeGreaterThanOrEqual(2);
    expect(count('fire-extinguisher')).toBeGreaterThanOrEqual(4);
    expect(count('water-shutoff')).toBeGreaterThanOrEqual(1);
    expect(count('gas-shutoff')).toBeGreaterThanOrEqual(1);
    expect(findMissingTranslations(env)).toEqual([]);
  });

  it('draws equipment signs smaller than the kit default, still above the 50 % floor', () => {
    expect(env.settings.hotspotSize.equipment).toBe(0.65);
  });

  it('opens the full fire safety plan from a hotspot', () => {
    expect(env.documents.map((d) => d.id)).toContain('fire-safety-plan');
    const opening = env.hotspots.filter((h) =>
      h.actions.some((a) => a.type === 'openDocument' && a.documentId === 'fire-safety-plan'),
    );
    expect(opening.map((h) => h.sceneId)).toContain('reception');
  });

  it('says it is fictional, and every confirmation says so too', () => {
    expect(env.facility.address).toMatch(/fictional/i);
    expect(SHOWCASE_CONFIRMATION.by).toMatch(/fictional/i);
    for (const item of [...env.equipment, ...env.routes])
      expect(item.confirmed).toEqual(SHOWCASE_CONFIRMATION);
  });

  it('every scene can be reached from reception', () => {
    const seen = new Set([env.initialSceneId]);
    const queue = [env.initialSceneId];
    while (queue.length) {
      const id = queue.shift()!;
      for (const h of env.hotspots.filter((x) => x.sceneId === id))
        for (const a of h.actions)
          if (a.type === 'goToScene' && !seen.has(a.sceneId)) {
            seen.add(a.sceneId);
            queue.push(a.sceneId);
          }
    }
    expect([...seen].sort()).toEqual(env.scenes.map((s) => s.id).sort());
  });

  it('places each equipment sign on the rendered item, from every scene that shows it', () => {
    const t = tracer(world());
    for (const item of EQUIPMENT) {
      const placed = env.equipment.find((e) => e.id === item.id)!;
      expect(placed.placements.length, item.id).toBeGreaterThan(0);
      for (const p of placed.placements) {
        if (p.position.kind !== 'spherical') throw new Error('spherical placements only');
        const cam = sceneDef(p.sceneId).camera;
        const distance = Math.hypot(
          item.point[0] - cam[0],
          item.point[1] - cam[1],
          item.point[2] - cam[2],
        );
        const hit = t.trace(cam, dir(p.position.yaw, p.position.pitch));
        expect(hit.t, `${item.id} from ${p.sceneId}`).toBeGreaterThan(distance - 0.35);
      }
    }
  });

  it('points each door arrow through the doorway into the room it leads to', () => {
    const roomOf = (sceneId: string) => sceneDef(sceneId).room;
    let checked = 0;
    for (const h of env.hotspots) {
      if (h.appearance.kind !== 'floor-arrow' || h.position.kind !== 'spherical') continue;
      const go = h.actions.find((a) => a.type === 'goToScene')!;
      const [from, to] = [roomOf(h.sceneId), roomOf(go.sceneId)];
      if (from === to) continue; // along the corridor: straight ahead is right
      const door = DOORWAYS.find(
        (d) =>
          (d.from === from && d.to === (to === 'outside' ? 'outside' : to)) ||
          (d.to === from && d.from === to),
      )!;
      expect(door, h.id).toBeDefined();
      const plane = wallPlane(ROOMS[door.from], door.wall);
      const centre = door.wall === 'n' || door.wall === 's' ? [door.at, plane] : [plane, door.at];
      // The arrow's spot on the floor and the way it points (yaw 0 = north = -z).
      const cam = sceneDef(h.sceneId).camera;
      const dist = 1.6 / Math.tan((-h.position.pitch * Math.PI) / 180);
      const a = (h.position.yaw * Math.PI) / 180;
      const spot = [cam[0] + Math.sin(a) * dist, cam[2] - Math.cos(a) * dist];
      const b = ((h.position.yaw + (h.appearance.turn ?? 0)) * Math.PI) / 180;
      const way = [Math.sin(b), -Math.cos(b)];
      // Walking on from the spot passes through the doorway (within 0.35 m of its centre).
      let nearest = Infinity;
      for (let k = 0; k <= 4; k += 0.05)
        nearest = Math.min(
          nearest,
          Math.hypot(spot[0]! + way[0]! * k - centre[0]!, spot[1]! + way[1]! * k - centre[1]!),
        );
      expect(nearest, h.id).toBeLessThan(0.35);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it('sends each part of the building to its nearest exit, with a start in every scene', () => {
    for (const r of env.routes) {
      expect(r.priority).toBe('primary');
      expect(r.assemblyPointId).toBe('ap-1');
    }
    const started = new Set(env.routes.flatMap((r) => r.starts.map((s) => s.sceneId)));
    expect([...started].sort()).toEqual(SCENES.map((s) => s.id).sort());
    const nearest = (sceneId: string) =>
      routesForScene(env, sceneId, 'staff-contractors').primary?.id;
    for (const id of ['reception', 'boardroom', 'corridor-west', 'office'])
      expect(nearest(id), id).toBe('route-main');
    for (const id of ['corridor-east', 'breakroom', 'shelter', 'mechanical'])
      expect(nearest(id), id).toBe('route-east');
  });

  it('draws each route on the floor from the reader in every scene it starts in, never onto a wall', () => {
    const tr = tracer(world());
    for (const r of env.routes)
      for (const st of r.starts) {
        const trail = r.trails.find((t) => t.sceneId === st.sceneId);
        expect(trail, `${r.id} ${st.sceneId}`).toBeDefined();
        const c = sceneDef(st.sceneId).camera;
        // Floor points (x, z) under the trail's directions, from under the camera.
        const line: [number, number][] = [
          [c[0], c[2]],
          ...trail!.points.map((p) => {
            const d = c[1] / Math.tan((-p.pitch * Math.PI) / 180);
            const yaw = (p.yaw * Math.PI) / 180;
            return [c[0] + Math.sin(yaw) * d, c[2] - Math.cos(yaw) * d] as [number, number];
          }),
        ];
        let length = 0;
        for (let i = 0; i < line.length - 1; i++) {
          const [ax, az] = line[i]!;
          const [bx, bz] = line[i + 1]!;
          const len = Math.hypot(bx - ax, bz - az);
          length += len;
          // Every 20 cm of the line is floor in sight from the camera.
          for (let t = 0; t <= len; t += 0.2) {
            const x = ax + ((bx - ax) * t) / len;
            const z = az + ((bz - az) * t) / len;
            const v: [number, number, number] = [x - c[0], 0.02 - c[1], z - c[2]];
            const dist = Math.hypot(...v);
            const hit = tr.trace(c, [v[0] / dist, v[1] / dist, v[2] / dist]);
            expect(
              hit.t,
              `${r.id} ${st.sceneId} at ${x.toFixed(1)}, ${z.toFixed(1)}`,
            ).toBeGreaterThan(dist - 0.1);
          }
        }
        // At least two chevrons (0.45 m, then every 0.75 m); indoors, at least three.
        expect(length, st.sceneId).toBeGreaterThan(st.sceneId === 'assembly' ? 1.2 : 1.95);
      }
  });

  it('keeps shut-offs and the fire alarm panel for emergency services (and the complete view)', () => {
    for (const id of ['facp', 'riser', 'elec-main'])
      expect(env.equipment.find((e) => e.id === id)!.audienceIds).toEqual([
        'emergency-services',
        'complete',
      ]);
    for (const id of ['aed-1', 'water-main', 'gas-main', 'gas-range'])
      expect(env.equipment.find((e) => e.id === id)!.audienceIds).toEqual([]);
  });

  it('draws the floor plan at the size the environment declares, and a six-page bilingual fire safety plan', async () => {
    const plan = drawPlan();
    expect([plan.width, plan.height]).toEqual([PLAN_W, PLAN_H]);
    const png = new PNG({ width: plan.width, height: plan.height });
    png.data = Buffer.from(plan.rgba);
    const pdf = await PDFDocument.load(
      await fireSafetyPlan(env, PNG.sync.write(png, { colorType: 2 })),
    );
    expect(pdf.getPageCount()).toBe(6);
    for (const page of pdf.getPages()) expect(page.getSize()).toEqual({ width: 612, height: 792 });
  }, 30_000);
});
