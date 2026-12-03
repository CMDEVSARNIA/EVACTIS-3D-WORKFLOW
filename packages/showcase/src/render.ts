/**
 * A small deterministic ray caster for the showcase facility: furnished rooms made of
 * boxes, cylinders and spheres, walls with painted features (doors, windows, signs,
 * equipment), doorways a ray can pass through into the next room, windows that look
 * out onto the site, and an outdoor scene with the building itself.
 *
 * Lighting is not simulated: surfaces are lit from above (ceiling lights), with ambient
 * occlusion from distance fields (contact shadows under desks, darker corners), so a
 * whole tour renders in about a minute and every object's position is known exactly
 * for placing hotspots and equipment.
 *
 * Coordinates: metres, building frame. x east, y up from the floor, z south;
 * yaw 0 = north (-z), positive towards the east (as in the Viewer).
 */
export type V3 = [number, number, number];
export type RGB = [number, number, number];
/** Surface colour (sRGB, 0–255) at a point with its normal. */
export type Mat = (p: V3, n: V3) => RGB;

export type Prim =
  | { kind: 'box'; min: V3; max: V3; mat: Mat; glow?: number }
  | {
      kind: 'cyl';
      /** Axis direction; `c` is the centre in the two other axes (x,z / y,z / x,y). */
      axis: 'x' | 'y' | 'z';
      c: [number, number];
      r: number;
      a0: number;
      a1: number;
      mat: Mat;
    }
  | { kind: 'sphere'; c: V3; r: number; mat: Mat };

export type Wall = 'n' | 'e' | 's' | 'w';

/** Something painted on (or cut into) a wall, centred at `at` along the wall, `y` up. */
export interface WallItem {
  wall: Wall;
  /** Along the wall: x for north/south walls, z for east/west walls (building metres). */
  at: number;
  /** Height of the centre above the floor. */
  y: number;
  /** Half width and half height. */
  hw: number;
  hh: number;
  /** Colour at (u, v) metres from the centre (u along the wall seen from inside, left to right), or null to show what is behind. */
  paint?: (u: number, v: number) => RGB | null;
  /** Rays pass through (doorways): into the next room or outdoors. */
  hole?: boolean;
  /** Glass: rays pass through tinted where `paint` returns null. */
  glass?: boolean;
  /** Light source (ceiling panels, screens): drawn at this brightness, unshaded. */
  glow?: number;
}

export interface Room {
  id: string;
  /** Footprint in building metres. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  height: number;
  floor: Mat;
  wall: Mat;
  /** Ceiling: acoustic tiles with light panels, or a plain painted ceiling. */
  ceiling: 'tiles' | 'plain' | 'open';
  items: WallItem[];
  props: Prim[];
  /** Base height of skirting boards (0 for none). */
  skirting?: number;
}

export interface World {
  rooms: Room[];
  /** Outdoor objects (the building's own walls, trees, signs). */
  outside: Prim[];
  /** Paint on the outside of the building (windows, doors), by wall plane. */
  facade: (p: V3, n: V3) => RGB | null;
  /** Ground colour outdoors at (x, z). */
  ground: (x: number, z: number) => RGB;
}

export const EYE = 1.6;

// ------------------------------------------------------------------------------ maths

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
export const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Integer hash to [0, 1). */
export function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

/** Two octaves of noise, for fabric, wood and concrete grain. */
export const fbm = (x: number, y: number, z: number) =>
  0.65 * noise3(x, y, z) + 0.35 * noise3(x * 2.7 + 11, y * 2.7 + 7, z * 2.7 + 3);

// -------------------------------------------------------------------- intersections

interface Hit {
  t: number;
  n: V3;
}

function hitBox(o: V3, d: V3, min: V3, max: V3): Hit | null {
  let tn = -Infinity;
  let tf = Infinity;
  let axis = 0;
  let sign = 1;
  for (let i = 0; i < 3; i++) {
    const oi = o[i]!;
    const di = d[i]!;
    if (Math.abs(di) < 1e-12) {
      if (oi < min[i]! || oi > max[i]!) return null;
      continue;
    }
    let t1 = (min[i]! - oi) / di;
    let t2 = (max[i]! - oi) / di;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tn) {
      tn = t1;
      axis = i;
      sign = s;
    }
    if (t2 < tf) tf = t2;
    if (tn > tf) return null;
  }
  if (tn <= 1e-4) return null;
  const n: V3 = [0, 0, 0];
  n[axis] = sign;
  return { t: tn, n };
}

/** Indices of the two coordinates across a cylinder's axis, and of the axis itself. */
const CYL_AXES = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] } as const;

function hitCyl(o: V3, d: V3, p: Extract<Prim, { kind: 'cyl' }>): Hit | null {
  const [i, j, k] = CYL_AXES[p.axis];
  const oi = o[i] - p.c[0];
  const oj = o[j] - p.c[1];
  const di = d[i];
  const dj = d[j];
  let best: Hit | null = null;
  const a = di * di + dj * dj;
  if (a > 1e-12) {
    const b = oi * di + oj * dj;
    const c = oi * oi + oj * oj - p.r * p.r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      const ak = o[k] + d[k] * t;
      if (t > 1e-4 && ak >= p.a0 && ak <= p.a1) {
        const n: V3 = [0, 0, 0];
        n[i] = (oi + di * t) / p.r;
        n[j] = (oj + dj * t) / p.r;
        best = { t, n };
      }
    }
  }
  // End caps.
  if (Math.abs(d[k]) > 1e-12)
    for (const [ak, s] of [
      [p.a0, -1],
      [p.a1, 1],
    ] as const) {
      const t = (ak - o[k]) / d[k];
      if (t <= 1e-4 || (best && t >= best.t)) continue;
      const u = oi + di * t;
      const v = oj + dj * t;
      if (u * u + v * v <= p.r * p.r) {
        const n: V3 = [0, 0, 0];
        n[k] = s;
        best = { t, n };
      }
    }
  return best;
}

function hitSphere(o: V3, d: V3, c: V3, r: number): Hit | null {
  const ox = o[0] - c[0];
  const oy = o[1] - c[1];
  const oz = o[2] - c[2];
  const b = ox * d[0] + oy * d[1] + oz * d[2];
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t <= 1e-4) return null;
  return { t, n: [(ox + d[0] * t) / r, (oy + d[1] * t) / r, (oz + d[2] * t) / r] };
}

export function hitPrim(o: V3, d: V3, p: Prim): Hit | null {
  switch (p.kind) {
    case 'box':
      return hitBox(o, d, p.min, p.max);
    case 'cyl':
      return hitCyl(o, d, p);
    case 'sphere':
      return hitSphere(o, d, p.c, p.r);
  }
}

/** Signed distance from a point to a primitive (negative inside). */
export function sdfPrim(q: V3, p: Prim): number {
  switch (p.kind) {
    case 'box': {
      const dx = Math.max(p.min[0] - q[0], q[0] - p.max[0]);
      const dy = Math.max(p.min[1] - q[1], q[1] - p.max[1]);
      const dz = Math.max(p.min[2] - q[2], q[2] - p.max[2]);
      const ox = Math.max(dx, 0);
      const oy = Math.max(dy, 0);
      const oz = Math.max(dz, 0);
      return Math.hypot(ox, oy, oz) + Math.min(Math.max(dx, dy, dz), 0);
    }
    case 'cyl': {
      const [i, j, k] = CYL_AXES[p.axis];
      const radial = Math.hypot(q[i] - p.c[0], q[j] - p.c[1]) - p.r;
      const along = Math.max(p.a0 - q[k], q[k] - p.a1);
      return (
        Math.hypot(Math.max(radial, 0), Math.max(along, 0)) + Math.min(Math.max(radial, along), 0)
      );
    }
    case 'sphere':
      return Math.hypot(q[0] - p.c[0], q[1] - p.c[1], q[2] - p.c[2]) - p.r;
  }
}

/** Axis-aligned bounds of a primitive. */
export function boundsOf(p: Prim): { min: V3; max: V3 } {
  switch (p.kind) {
    case 'box':
      return { min: p.min, max: p.max };
    case 'sphere':
      return {
        min: [p.c[0] - p.r, p.c[1] - p.r, p.c[2] - p.r],
        max: [p.c[0] + p.r, p.c[1] + p.r, p.c[2] + p.r],
      };
    case 'cyl': {
      const [i, j, k] = CYL_AXES[p.axis];
      const min: V3 = [0, 0, 0];
      const max: V3 = [0, 0, 0];
      min[i] = p.c[0] - p.r;
      max[i] = p.c[0] + p.r;
      min[j] = p.c[1] - p.r;
      max[j] = p.c[1] + p.r;
      min[k] = p.a0;
      max[k] = p.a1;
      return { min, max };
    }
  }
}

// --------------------------------------------------------------------------- scenes

/** A room prepared for tracing: props sorted into a coarse grid for occlusion queries. */
interface Prepared {
  room: Room;
  cells: Map<number, number[]>;
}

const CELL = 0.5;
const AO_REACH = 1.0;
const cellKey = (cx: number, cz: number) => cx * 4096 + cz;

function prepare(room: Room): Prepared {
  const cells = new Map<number, number[]>();
  room.props.forEach((p, idx) => {
    const b = boundsOf(p);
    for (
      let cx = Math.floor((b.min[0] - AO_REACH) / CELL);
      cx <= Math.floor((b.max[0] + AO_REACH) / CELL);
      cx++
    )
      for (
        let cz = Math.floor((b.min[2] - AO_REACH) / CELL);
        cz <= Math.floor((b.max[2] + AO_REACH) / CELL);
        cz++
      ) {
        const k = cellKey(cx, cz);
        const list = cells.get(k);
        if (list) list.push(idx);
        else cells.set(k, [idx]);
      }
  });
  return { room, cells };
}

/** What a ray saw: colour, an id of the surface (for edge supersampling) and its distance. */
export interface Traced {
  c: RGB;
  id: number;
  t: number;
}

export interface Tracer {
  /** Colour seen from `o` in direction `d` (unit), and an id of what was hit (for edge supersampling). */
  trace(o: V3, d: V3): Traced;
  roomAt(x: number, z: number): Room | undefined;
}

const WALL_IDS: Record<Wall, number> = { n: 1, e: 2, s: 3, w: 4 };

export function tracer(world: World): Tracer {
  const prepared = world.rooms.map(prepare);
  const roomAt = (x: number, z: number) =>
    prepared.find((r) => x > r.room.x0 && x < r.room.x1 && z > r.room.z0 && z < r.room.z1);

  /** Distance to the nearest surface (room shell or prop), for ambient occlusion. */
  function sdf(pr: Prepared, q: V3): number {
    const r = pr.room;
    // The room's own corners darken only gently (as if further away than they are).
    let d =
      2.4 * Math.min(q[0] - r.x0, r.x1 - q[0], q[2] - r.z0, r.z1 - q[2], q[1], r.height - q[1]);
    const list = pr.cells.get(cellKey(Math.floor(q[0] / CELL), Math.floor(q[2] / CELL)));
    if (list) for (const i of list) d = Math.min(d, sdfPrim(q, r.props[i]!));
    return d;
  }

  function occlusion(pr: Prepared, p: V3, n: V3): number {
    let occ = 0;
    for (let i = 1; i <= 5; i++) {
      const s = 0.06 + 0.2 * (i - 1);
      const q: V3 = [p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s];
      const d = Math.max(0, sdf(pr, q));
      occ += ((s - Math.min(d, s)) / s) * (1 / i);
    }
    // Normalised by the weights (1 + 1/2 + … + 1/5): fully enclosed reads 45 % bright.
    return clamp(1 - (0.55 * occ) / 2.2833, 0.45, 1);
  }

  /** Light reaching a surface: overhead lighting, a little brighter higher up the walls. */
  function lit(pr: Prepared, p: V3, n: V3, albedo: RGB): RGB {
    const r = pr.room;
    const height = clamp(p[1] / Math.max(r.height, 0.1));
    // Floors and tops lit from the ceiling, ceilings by bounce, walls brighter higher up.
    let light = n[1] > 0.5 ? 0.9 : n[1] < -0.5 ? 0.92 : 0.8 + 0.12 * height;
    // Side light from the south and west (windows), so box faces read as solid.
    light += 0.05 * n[2] - 0.03 * n[0];
    return scale(albedo, light * occlusion(pr, p, n));
  }

  function itemAt(room: Room, wall: Wall, along: number, y: number) {
    for (const it of room.items) {
      if (it.wall !== wall) continue;
      const u = along - it.at;
      const v = y - it.y;
      if (Math.abs(u) <= it.hw && Math.abs(v) <= it.hh) {
        // Seen from inside, left to right: north wall west→east, east wall north→south, etc.
        const su = wall === 'n' || wall === 'e' ? u : -u;
        return { it, u: su, v };
      }
    }
    return null;
  }

  function outdoors(o: V3, d: V3, depth: number): Traced {
    let best: Hit | null = null;
    let prim: Prim | null = null;
    let idx = -1;
    world.outside.forEach((p, i) => {
      const h = hitPrim(o, d, p);
      if (h && (!best || h.t < best.t)) {
        best = h;
        prim = p;
        idx = i;
      }
    });
    const tg = d[1] < -1e-6 ? -o[1] / d[1] : Infinity;
    const hb = best as Hit | null;
    if (hb && hb.t < tg && prim) {
      const pr = prim as Prim;
      const p: V3 = [o[0] + d[0] * hb.t, o[1] + d[1] * hb.t, o[2] + d[2] * hb.t];
      const paint = world.facade(p, hb.n);
      const base = paint ?? pr.mat(p, hb.n);
      const up = 0.5 + 0.5 * hb.n[1];
      // Sunlight from the south-west.
      const sun = Math.max(0, hb.n[2] * 0.75 - hb.n[0] * 0.45 + hb.n[1] * 0.5);
      const ground = clamp(p[1] / 1.2, 0.6, 1);
      return {
        c: scale(base, (0.62 + 0.2 * up + 0.32 * sun) * ground * 0.95),
        id: 1000 + idx + (paint ? 500 : 0),
        t: hb.t,
      };
    }
    if (tg < Infinity) {
      const p: V3 = [o[0] + d[0] * tg, 0, o[2] + d[2] * tg];
      let c = world.ground(p[0], p[2]);
      // Soft shadows under trees and cars (the sun is high).
      let shadow = 0;
      for (const pr of world.outside) {
        if (pr.kind !== 'sphere' && !(pr.kind === 'box' && pr.max[1] < 1.6 && pr.min[1] > 0.2))
          continue;
        const b = boundsOf(pr);
        const cx = (b.min[0] + b.max[0]) / 2 + (pr.kind === 'sphere' ? 0.4 : 0);
        const cz = (b.min[2] + b.max[2]) / 2 - (pr.kind === 'sphere' ? 0.4 : 0);
        const rx = (b.max[0] - b.min[0]) / 2;
        const rz = (b.max[2] - b.min[2]) / 2;
        const dist = Math.hypot((p[0] - cx) / rx, (p[2] - cz) / rz);
        shadow = Math.max(shadow, 0.32 * (1 - smooth(0.6, 1.15, dist)));
      }
      c = scale(c, 1 - shadow);
      const haze = clamp(tg / 140);
      return { c: mix(c, [205, 218, 230], haze * 0.75), id: 900, t: tg };
    }
    return { c: sky(d), id: 901 + depth * 0, t: Infinity };
  }

  function traceRoom(o: V3, d: V3, pr: Prepared, depth: number): Traced {
    const r = pr.room;
    // Exit through the shell.
    let t = Infinity;
    let surface: 'floor' | 'ceil' | Wall = 'floor';
    const test = (tt: number, s: typeof surface) => {
      if (tt > 1e-5 && tt < t) {
        t = tt;
        surface = s;
      }
    };
    if (d[1] < 0) test(-o[1] / d[1], 'floor');
    if (d[1] > 0 && r.ceiling !== 'open') test((r.height - o[1]) / d[1], 'ceil');
    if (d[2] < 0) test((r.z0 - o[2]) / d[2], 'n');
    if (d[2] > 0) test((r.z1 - o[2]) / d[2], 's');
    if (d[0] < 0) test((r.x0 - o[0]) / d[0], 'w');
    if (d[0] > 0) test((r.x1 - o[0]) / d[0], 'e');
    // Props.
    let ph: Hit | null = null;
    let pi = -1;
    for (let i = 0; i < r.props.length; i++) {
      const h = hitPrim(o, d, r.props[i]!);
      if (h && h.t < t && (!ph || h.t < ph.t)) {
        ph = h;
        pi = i;
      }
    }
    const roomId = (prepared.indexOf(pr) + 1) * 10000;
    if (ph) {
      const prim = r.props[pi]!;
      const p: V3 = [o[0] + d[0] * ph.t, o[1] + d[1] * ph.t, o[2] + d[2] * ph.t];
      const albedo = prim.mat(p, ph.n);
      if (prim.kind === 'box' && prim.glow)
        return { c: scale(albedo, prim.glow), id: roomId + 100 + pi, t: ph.t };
      return { c: lit(pr, p, ph.n, albedo), id: roomId + 100 + pi, t: ph.t };
    }
    const p: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    if (surface === 'floor') {
      const n: V3 = [0, 1, 0];
      return { c: lit(pr, p, n, r.floor(p, n)), id: roomId + 5, t };
    }
    if (surface === 'ceil') {
      const n: V3 = [0, -1, 0];
      if (r.ceiling === 'tiles') {
        const lx = (((p[0] - r.x0 - 0.6) % 2.4) + 2.4) % 2.4;
        const lz = (((p[2] - r.z0 - 0.6) % 2.4) + 2.4) % 2.4;
        if (lx > 0.3 && lx < 1.5 && lz > 0.6 && lz < 1.2) {
          const rim = Math.min(lx - 0.3, 1.5 - lx, lz - 0.6, 1.2 - lz) < 0.03;
          return { c: rim ? [214, 216, 218] : [255, 253, 246], id: roomId + 7, t };
        }
        const gx = Math.abs(((p[0] - r.x0) / 0.6) % 1);
        const gz = Math.abs(((p[2] - r.z0) / 0.6) % 1);
        const grid = Math.min(gx, 1 - gx, gz, 1 - gz) < 0.025;
        const speck = 0.96 + 0.06 * noise3(p[0] * 40, 0, p[2] * 40);
        const c: RGB = grid ? [198, 198, 194] : scale([238, 238, 234], speck);
        return { c: lit(pr, p, n, c), id: roomId + 6, t };
      }
      // Plain ceiling with round downlights.
      const lx = (((p[0] - r.x0 - 1) % 2) + 2) % 2;
      const lz = (((p[2] - r.z0 - 1) % 2) + 2) % 2;
      if (Math.hypot(lx - 1, lz - 1) < 0.1) return { c: [255, 252, 240], id: roomId + 7, t };
      return { c: lit(pr, p, n, [240, 239, 235]), id: roomId + 6, t };
    }
    const wall = surface as Wall;
    const along = wall === 'n' || wall === 's' ? p[0] : p[2];
    const n: V3 =
      wall === 'n' ? [0, 0, 1] : wall === 's' ? [0, 0, -1] : wall === 'w' ? [1, 0, 0] : [-1, 0, 0];
    const hit = itemAt(r, wall, along, p[1]);
    if (hit) {
      const painted = hit.it.paint?.(hit.u, hit.v) ?? null;
      if (painted) {
        const id = roomId + 200 + r.items.indexOf(hit.it);
        if (hit.it.glow) return { c: scale(painted, hit.it.glow), id, t };
        return { c: lit(pr, p, n, painted), id, t };
      }
      if (hit.it.hole || hit.it.glass) {
        if (depth > 6) return { c: [40, 40, 40], id: 0, t };
        // Continue just beyond the wall.
        const q: V3 = [p[0] + d[0] * 0.02, p[1] + d[1] * 0.02, p[2] + d[2] * 0.02];
        const next = roomAt(q[0], q[2]);
        const far =
          next && next !== pr ? traceRoom(p, d, next, depth + 1) : outdoors(p, d, depth + 1);
        const beyond = { ...far, t: t + far.t };
        if (hit.it.glass) {
          // Glass: a cool tint and a faint reflection of the room's light.
          return { c: mix(scale(beyond.c, 0.86), [214, 228, 236], 0.12), id: beyond.id, t };
        }
        return beyond;
      }
    }
    // Plain wall, with a skirting board.
    const skirt = r.skirting ?? 0.1;
    const base: RGB = p[1] < skirt ? [92, 90, 88] : r.wall(p, n);
    return { c: lit(pr, p, n, base), id: roomId + WALL_IDS[wall], t };
  }

  return {
    roomAt: (x, z) => roomAt(x, z)?.room,
    trace(o, d) {
      const pr = roomAt(o[0], o[2]);
      if (!pr) return outdoors(o, d, 0);
      const c = traceRoom(o, d, pr, 0);
      return { ...c, c: [clamp(c.c[0], 0, 255), clamp(c.c[1], 0, 255), clamp(c.c[2], 0, 255)] };
    },
  };
}

/** The sky: pale at the horizon, a few soft clouds, and a tree line around the site. */
export function sky(d: V3): RGB {
  const yaw = Math.atan2(d[0], -d[2]);
  const pitch = Math.asin(clamp(d[1], -1, 1));
  // Distant trees: an uneven band a few degrees high.
  const ridge = 0.02 + 0.035 * fbm(Math.cos(yaw) * 6 + 10, Math.sin(yaw) * 6 + 10, 1);
  if (pitch < ridge) {
    const g = 0.75 + 0.35 * fbm(yaw * 60, pitch * 200, 3);
    return mix(scale([62, 96, 58], g), [170, 190, 196], 0.45);
  }
  const t = clamp(pitch / (Math.PI / 2));
  let c = mix([214, 228, 240], [96, 148, 206], Math.pow(t, 0.6));
  if (d[1] > 0.02) {
    const k = 1 / d[1];
    const cloud = smooth(0.55, 0.8, fbm(d[0] * k * 0.9 + 3, d[2] * k * 0.9, 5));
    c = mix(c, [246, 247, 250], cloud * 0.8 * smooth(0.02, 0.25, d[1]));
  }
  return c;
}

// --------------------------------------------------------------------------- panoramas

/** Direction for a yaw/pitch in degrees (yaw 0 = north = -z, positive east). */
export function dir(yawDeg: number, pitchDeg: number): V3 {
  const y = (yawDeg * Math.PI) / 180;
  const p = (pitchDeg * Math.PI) / 180;
  return [Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
}

/** Yaw/pitch (degrees, 2 decimals) of a building point seen from a camera. */
export function anglesFrom(cam: V3, p: V3): { yaw: number; pitch: number } {
  const dx = p[0] - cam[0];
  const dy = p[1] - cam[1];
  const dz = p[2] - cam[2];
  const yaw = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const pitch = (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI;
  return { yaw: Math.round(yaw * 100) / 100, pitch: Math.round(pitch * 100) / 100 };
}

/**
 * Renders `w`×`h` pixels with one ray per pixel, then four more wherever a pixel's
 * neighbours hit something else (edges), so lines stay smooth at little cost.
 */
export function renderImage(
  t: Tracer,
  cam: V3,
  w: number,
  h: number,
  dirAt: (x: number, y: number) => V3,
): Uint8Array {
  const rgb = new Float32Array(w * h * 3);
  const ids = new Int32Array(w * h);
  const norm = (v: V3): V3 => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const r = t.trace(cam, norm(dirAt(x + 0.5, y + 0.5)));
      const i = y * w + x;
      rgb[i * 3] = r.c[0];
      rgb[i * 3 + 1] = r.c[1];
      rgb[i * 3 + 2] = r.c[2];
      ids[i] = r.id;
    }
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const id = ids[i]!;
      const edge =
        (x + 1 < w && ids[i + 1] !== id) ||
        (y + 1 < h && ids[i + w] !== id) ||
        (x > 0 && ids[i - 1] !== id) ||
        (y > 0 && ids[i - w] !== id);
      let c0 = rgb[i * 3]!;
      let c1 = rgb[i * 3 + 1]!;
      let c2 = rgb[i * 3 + 2]!;
      if (edge) {
        for (const [ox, oy] of [
          [0.25, 0.25],
          [0.75, 0.25],
          [0.25, 0.75],
          [0.75, 0.75],
        ] as const) {
          const r = t.trace(cam, norm(dirAt(x + ox, y + oy)));
          c0 += r.c[0];
          c1 += r.c[1];
          c2 += r.c[2];
        }
        c0 /= 5;
        c1 /= 5;
        c2 /= 5;
      }
      out[i * 3] = Math.round(c0);
      out[i * 3 + 1] = Math.round(c1);
      out[i * 3 + 2] = Math.round(c2);
    }
  return out;
}
