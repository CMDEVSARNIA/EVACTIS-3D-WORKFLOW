import { demoEnvironment } from '@evactis-3dworkflow/demo-facility/environment';
import type { Environment } from '@evactis-3dworkflow/schema';
import { describe, expect, it } from 'vitest';
import { MergeRefused, planMerge } from './merge.ts';
import * as ops from './ops.ts';
import * as so from './safetyOps.ts';

const copy = (e: Environment): Environment => structuredClone(e);
const who = { by: 'A. Tester', at: '2026-12-15T10:00:00-05:00' };

describe('merging a colleague’s copy', () => {
  it('combines work split by floor without asking anything', () => {
    const base = demoEnvironment();
    const mine = copy(base);
    const theirs = copy(base);

    // Me: the ground floor. Rename the lobby, confirm a new extinguisher there.
    ops.renameScene(mine, 'lobby', 'en', 'Front lobby');
    const fe = so.addEquipment(mine, 'fire-extinguisher', 'f1');
    so.placeEquipmentOnPlan(mine, fe, 'f1', { x: 500, y: 1300 });
    so.confirmEquipment(mine, fe, who);
    mine.settings.defaultLanguage = 'fr';

    // Colleague: the second floor, a new floor in the same building, a removed hotspot.
    ops.renameScene(theirs, 'office', 'fr', 'Bureaux ouverts');
    const roof = ops.addFloor(theirs, mine.buildings[0]!.id, { en: 'Roof', fr: 'Toit' }, 2);
    const gone = theirs.hotspots.find((h) => h.sceneId === 'office')!.id;
    ops.removeHotspot(theirs, gone);
    theirs.settings.lockAudience = true;

    const plan = planMerge(base, mine, theirs);
    expect(plan.conflicts).toEqual([]);
    expect(plan.changes.map((c) => [c.key, c.change])).toEqual(
      expect.arrayContaining([
        ['settings:lockAudience', 'changed'],
        [`floors:${base.buildings[0]!.id}/${roof}`, 'added'],
        ['scenes:office', 'changed'],
        [`hotspots:${gone}`, 'removed'],
      ]),
    );
    const { environment: env, problems, kept } = plan.build({});
    expect(problems).toEqual([]);
    expect(kept).toEqual([]);
    expect(env.scenes.find((s) => s.id === 'lobby')!.name.en).toBe('Front lobby');
    expect(env.scenes.find((s) => s.id === 'office')!.name.fr).toBe('Bureaux ouverts');
    expect(env.buildings[0]!.floors.map((f) => f.id)).toEqual(['f1', 'f2', roof]);
    expect(env.hotspots.some((h) => h.id === gone)).toBe(false);
    // My confirmed item arrives whole, confirmation included.
    expect(env.equipment.find((e) => e.id === fe)?.confirmed).toEqual(who);
    expect(env.settings).toMatchObject({ defaultLanguage: 'fr', lockAudience: true });
    // Scene order is mine; nothing else moved.
    expect(env.scenes.map((s) => s.id)).toEqual(base.scenes.map((s) => s.id));
  });

  it('asks only where both changed the same item, and takes it whole', () => {
    const base = demoEnvironment();
    const mine = copy(base);
    const theirs = copy(base);
    so.updateEquipment(mine, 'fe-101', { tag: 'FE-101A' });
    so.placeEquipmentOnPlan(theirs, 'fe-101', 'f1', { x: 300, y: 300 });
    // The same change on both sides is no conflict.
    ops.renameScene(mine, 'stairwell', 'en', 'Stairs');
    ops.renameScene(theirs, 'stairwell', 'en', 'Stairs');

    const plan = planMerge(base, mine, theirs);
    expect(plan.conflicts.map((c) => [c.key, c.why])).toEqual([
      ['equipment:fe-101', 'both-changed'],
    ]);
    const m = plan.build({}).environment.equipment.find((e) => e.id === 'fe-101')!;
    expect(m.tag).toBe('FE-101A');
    expect(m.confirmed).toEqual(base.equipment.find((e) => e.id === 'fe-101')!.confirmed);
    const t = plan
      .build({ 'equipment:fe-101': 'theirs' })
      .environment.equipment.find((e) => e.id === 'fe-101')!;
    // Their move cleared the confirmation; their version comes as a whole (old tag).
    expect(t.tag).toBe(base.equipment.find((e) => e.id === 'fe-101')!.tag);
    expect(t.confirmed).toBeUndefined();
    expect(plan.build({}).environment.scenes.find((s) => s.id === 'stairwell')!.name.en).toBe(
      'Stairs',
    );
  });

  it('keeps a removed item while the merged project still uses it', () => {
    const base = demoEnvironment();
    const mine = copy(base);
    const theirs = copy(base);
    // The colleague removes the drill scene; I add an information point in it.
    ops.removeScene(theirs, 'drill');
    const info = ops.addHotspot(mine, 'drill', { yaw: 10, pitch: 0 }, 'info');
    const plan = planMerge(base, mine, theirs);
    const { environment: env, kept, problems } = plan.build({});
    expect(env.hotspots.some((h) => h.id === info)).toBe(true);
    expect(env.scenes.some((s) => s.id === 'drill')).toBe(true);
    expect(kept.map((k) => k.key)).toContain('scenes:drill');
    expect(problems).toEqual([]);

    // Removed on one side, edited on the other: the author chooses.
    const mine2 = copy(base);
    ops.renameScene(mine2, 'drill', 'en', 'Fire drill');
    const plan2 = planMerge(base, mine2, theirs);
    expect(plan2.conflicts.find((c) => c.key === 'scenes:drill')?.why).toBe('they-removed');
    const removed = plan2.build({ 'scenes:drill': 'theirs' });
    expect(removed.problems).toEqual([]);
    expect(removed.environment.scenes.some((s) => s.id === 'drill')).toBe(false);
  });

  it('flags two different items added under one id', () => {
    const base = demoEnvironment();
    const mine = copy(base);
    const theirs = copy(base);
    const a = ops.addHotspot(mine, 'lobby', { yaw: 1, pitch: 0 }, 'info');
    const b = ops.addHotspot(theirs, 'lobby', { yaw: 90, pitch: 0 }, 'info');
    expect(a).toBe(b);
    const plan = planMerge(base, mine, theirs);
    expect(plan.conflicts).toEqual([
      expect.objectContaining({ key: `hotspots:${a}`, why: 'both-added' }),
    ]);
  });

  it('refuses a copy of another project', () => {
    const base = demoEnvironment();
    const other = { ...copy(base), id: 'someone-else' };
    expect(() => planMerge(base, copy(base), other)).toThrow(MergeRefused);
  });
});
