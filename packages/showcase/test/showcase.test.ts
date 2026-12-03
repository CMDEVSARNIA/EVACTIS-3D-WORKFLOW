import { findMissingTranslations, routesForScene } from '@evactis-3dworkflow/schema';
import { PDFDocument } from 'pdf-lib';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { EQUIPMENT, ROOMS, SCENES, sceneDef, world } from '../src/building.ts';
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

  it('sends each part of the building to its nearest exit, with a start in every scene', () => {
    for (const r of env.routes) {
      expect(r.priority).toBe('primary');
      expect(r.assemblyPointId).toBe('ap-1');
    }
    const started = new Set(env.routes.flatMap((r) => r.starts.map((s) => s.sceneId)));
    expect([...started].sort()).toEqual(SCENES.map((s) => s.id).sort());
    const nearest = (sceneId: string) => routesForScene(env, sceneId, 'staff').primary?.id;
    for (const id of ['reception', 'boardroom', 'corridor-west', 'office'])
      expect(nearest(id), id).toBe('route-main');
    for (const id of ['corridor-east', 'breakroom', 'shelter', 'mechanical'])
      expect(nearest(id), id).toBe('route-east');
  });

  it('keeps shut-offs and the fire alarm panel for first responders only', () => {
    for (const id of ['facp', 'riser', 'elec-main'])
      expect(env.equipment.find((e) => e.id === id)!.audienceIds).toEqual(['first-responders']);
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
