/**
 * Merging a colleague's copy of the project back into this one (ADR 0027).
 *
 * Both copies come from one project: Studio saved a version before the copy was made,
 * and both histories still hold it (the "base"). Against that base, each item (a scene,
 * a hotspot, a piece of equipment, a route, a floor inside its building, a setting…) is
 * merged on its own:
 *
 * - changed on one side only: that side's version is taken (an addition, an edit or a
 *   removal);
 * - changed the same way on both sides: taken;
 * - changed differently on both sides (or edited on one, removed on the other): a
 *   conflict, and the author chooses "mine" or "theirs" for it.
 *
 * Items are taken whole, never mixed field by field, so a safety confirmation always
 * belongs to the item it confirmed. A removal is not applied while anything left in
 * the merged project still refers to the item (it is kept and reported instead), and
 * the result is validated before Studio offers to apply it.
 */
import {
  EnvironmentSchema,
  type Environment,
  type LocalizedText,
} from '@evactis-3dworkflow/schema';

/** Collections of items with an `id`, merged item by item. Floors are merged inside buildings. */
export const MERGED_COLLECTIONS = [
  'scenes',
  'hotspots',
  'variables',
  'liveLayers',
  'animatedRegions',
  'audio',
  'albums',
  'equipmentTypes',
  'equipment',
  'routes',
  'zones',
  'postings',
  'audiences',
  'modules',
  'documents',
] as const satisfies readonly (keyof Environment)[];

/** Single values merged as a whole. */
const FIELDS = ['title', 'facility', 'initialSceneId', 'autopilot', 'skin'] as const;

export type MergeKind =
  | (typeof MERGED_COLLECTIONS)[number]
  | 'buildings'
  | 'floors'
  | (typeof FIELDS)[number]
  | 'settings';

export interface MergeItem {
  /** Unique within a merge: `<kind>:<id>` (floors: `floors:<building>/<floor>`). */
  key: string;
  kind: MergeKind;
  id: string;
  /** A name to show: the item's own name, label, tag or title, else its id. */
  label: LocalizedText | string;
}

/** A change the colleague made that merges cleanly. */
export interface MergeChange extends MergeItem {
  change: 'added' | 'changed' | 'removed';
}

/** Both sides changed an item differently: the author chooses. */
export interface MergeConflict extends MergeItem {
  /** `both-added`: each side added a different item under the same id (one is kept). */
  why: 'both-changed' | 'both-added' | 'you-removed' | 'they-removed';
  /** Each side's name for it (undefined where that side removed it). */
  mineLabel?: LocalizedText | string;
  theirsLabel?: LocalizedText | string;
}

export type Choice = 'mine' | 'theirs';

export interface MergePlan {
  changes: MergeChange[];
  conflicts: MergeConflict[];
  /** Builds the merged project with a choice per conflict (missing: "mine"). */
  build(choices: Record<string, Choice>): MergeResult;
}

export interface MergeResult {
  environment: Environment;
  /** Removals not applied because the merged project still refers to the item. */
  kept: MergeItem[];
  /** Validation problems of the merged project; it is applied only without any. */
  problems: string[];
}

export class MergeRefused extends Error {
  constructor(readonly reason: 'other-project') {
    super(reason);
  }
}

type Json = unknown;

/** JSON with sorted keys, so equal content compares equal whatever the key order. */
function stable(v: Json): string {
  if (v === undefined) return '~';
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : x,
  );
}
const same = (a: Json, b: Json) => stable(a) === stable(b);

function labelOf(id: string, ...values: Json[]): LocalizedText | string {
  for (const v of values) {
    if (!v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    for (const k of ['name', 'label', 'title', 'tag']) {
      const x = o[k];
      if (typeof x === 'string' && x) return x;
      if (x && typeof x === 'object' && Object.values(x).some((s) => typeof s === 'string'))
        return x as LocalizedText;
    }
  }
  return id;
}

/** One mergeable thing: where it lives in each version and how to put it back. */
interface Slot {
  item: Omit<MergeItem, 'label'>;
  base: Json;
  mine: Json;
  theirs: Json;
}

const byId = <T extends { id: string }>(list: readonly T[] | undefined) =>
  new Map((list ?? []).map((x) => [x.id, x] as const));

/** Ids in walking order: mine first, then the colleague's new ones after their neighbour. */
function order(mine: string[], theirs: string[]): string[] {
  const out = [...mine];
  theirs.forEach((id, i) => {
    if (out.includes(id)) return;
    const before = theirs
      .slice(0, i)
      .reverse()
      .find((x) => out.includes(x));
    out.splice(before === undefined ? out.length : out.indexOf(before) + 1, 0, id);
  });
  return out;
}

function slotsOf(base: Environment, mine: Environment, theirs: Environment): Slot[] {
  const slots: Slot[] = [];
  for (const kind of FIELDS)
    slots.push({
      item: { key: `${kind}:`, kind, id: kind },
      base: base[kind],
      mine: mine[kind],
      theirs: theirs[kind],
    });
  const settingKeys = new Set([
    ...Object.keys(base.settings),
    ...Object.keys(mine.settings),
    ...Object.keys(theirs.settings),
  ]);
  for (const k of settingKeys) {
    const get = (e: Environment) => (e.settings as Record<string, unknown>)[k];
    slots.push({
      item: { key: `settings:${k}`, kind: 'settings', id: k },
      base: get(base),
      mine: get(mine),
      theirs: get(theirs),
    });
  }
  const shell = (b: Environment['buildings'][number] | undefined) =>
    b && { ...b, floors: undefined };
  const bb = byId(base.buildings);
  const mb = byId(mine.buildings);
  const tb = byId(theirs.buildings);
  for (const id of new Set([...bb.keys(), ...mb.keys(), ...tb.keys()])) {
    slots.push({
      item: { key: `buildings:${id}`, kind: 'buildings', id },
      base: shell(bb.get(id)),
      mine: shell(mb.get(id)),
      theirs: shell(tb.get(id)),
    });
    const bf = byId(bb.get(id)?.floors);
    const mf = byId(mb.get(id)?.floors);
    const tf = byId(tb.get(id)?.floors);
    for (const f of new Set([...bf.keys(), ...mf.keys(), ...tf.keys()]))
      slots.push({
        item: { key: `floors:${id}/${f}`, kind: 'floors', id: f },
        base: bf.get(f),
        mine: mf.get(f),
        theirs: tf.get(f),
      });
  }
  for (const kind of MERGED_COLLECTIONS) {
    const b = byId(base[kind] as { id: string }[]);
    const m = byId(mine[kind] as { id: string }[]);
    const t = byId(theirs[kind] as { id: string }[]);
    for (const id of new Set([...b.keys(), ...m.keys(), ...t.keys()]))
      slots.push({
        item: { key: `${kind}:${id}`, kind, id },
        base: b.get(id),
        mine: m.get(id),
        theirs: t.get(id),
      });
  }
  return slots;
}

/**
 * Plans the merge of `theirs` into `mine`, both descended from `base`. Refuses copies of
 * another project (a different environment id).
 */
export function planMerge(base: Environment, mine: Environment, theirs: Environment): MergePlan {
  if (mine.id !== theirs.id || base.id !== mine.id) throw new MergeRefused('other-project');
  const slots = slotsOf(base, mine, theirs);
  const changes: MergeChange[] = [];
  const conflicts: MergeConflict[] = [];
  for (const s of slots) {
    const label = labelOf(s.item.id, s.theirs, s.mine, s.base);
    if (same(s.mine, s.theirs) || same(s.base, s.theirs)) continue;
    if (same(s.base, s.mine)) {
      const change =
        s.theirs === undefined ? 'removed' : s.base === undefined ? 'added' : 'changed';
      changes.push({ ...s.item, label, change });
    } else {
      const why =
        s.mine === undefined
          ? 'you-removed'
          : s.theirs === undefined
            ? 'they-removed'
            : s.base === undefined
              ? 'both-added'
              : 'both-changed';
      conflicts.push({
        ...s.item,
        label,
        why,
        mineLabel: s.mine === undefined ? undefined : labelOf(s.item.id, s.mine),
        theirsLabel: s.theirs === undefined ? undefined : labelOf(s.item.id, s.theirs),
      });
    }
  }

  function build(choices: Record<string, Choice>): MergeResult {
    const value = new Map<string, Json>();
    for (const s of slots) {
      const v = same(s.mine, s.theirs)
        ? s.mine
        : same(s.base, s.mine)
          ? s.theirs
          : same(s.base, s.theirs)
            ? s.mine
            : choices[s.item.key] === 'theirs'
              ? s.theirs
              : s.mine;
      value.set(s.item.key, v);
    }

    // A removal waits while anything left refers to the item (its id as a value, not
    // as another item's own id). Keeping one item can keep others: repeat until stable.
    const kept: MergeItem[] = [];
    const removed = () =>
      slots.filter(
        (s) =>
          s.item.kind !== 'settings' &&
          !(FIELDS as readonly string[]).includes(s.item.kind) &&
          value.get(s.item.key) === undefined &&
          (s.mine !== undefined || s.theirs !== undefined),
      );
    for (;;) {
      const text = stable([...value.values()].filter((v) => v !== undefined));
      const used = removed().filter((s) => {
        const quoted = JSON.stringify(s.item.id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(?<!"id":)${quoted}(?!:)`).test(text);
      });
      if (!used.length) break;
      for (const s of used) {
        value.set(s.item.key, s.mine ?? s.theirs ?? s.base);
        kept.push({ ...s.item, label: labelOf(s.item.id, s.mine, s.theirs, s.base) });
      }
    }

    const env: Record<string, unknown> = {
      ...mine,
      updatedAt: mine.updatedAt > theirs.updatedAt ? mine.updatedAt : theirs.updatedAt,
    };
    for (const kind of FIELDS) {
      const v = value.get(`${kind}:`);
      if (v === undefined) delete env[kind];
      else env[kind] = v;
    }
    const settings: Record<string, unknown> = {};
    for (const s of slots)
      if (s.item.kind === 'settings' && value.get(s.item.key) !== undefined)
        settings[s.item.id] = value.get(s.item.key);
    env.settings = settings;
    const ids = (list: { id: string }[] | undefined) => (list ?? []).map((x) => x.id);
    const mb = byId(mine.buildings);
    const tb = byId(theirs.buildings);
    env.buildings = order(ids(mine.buildings), ids(theirs.buildings))
      .filter((id) => value.get(`buildings:${id}`) !== undefined)
      .map((id) => ({
        ...(value.get(`buildings:${id}`) as object),
        floors: order(ids(mb.get(id)?.floors), ids(tb.get(id)?.floors))
          .map((f) => value.get(`floors:${id}/${f}`))
          .filter((f) => f !== undefined),
      }));
    for (const kind of MERGED_COLLECTIONS)
      env[kind] = order(ids(mine[kind] as { id: string }[]), ids(theirs[kind] as { id: string }[]))
        .map((id) => value.get(`${kind}:${id}`))
        .filter((v) => v !== undefined);

    const parsed = EnvironmentSchema.safeParse(env);
    return parsed.success
      ? { environment: parsed.data, kept, problems: [] }
      : {
          environment: env as Environment,
          kept,
          problems: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        };
  }

  return { changes, conflicts, build };
}
