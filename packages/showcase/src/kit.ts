/**
 * Materials, wall paintings and furniture for the showcase facility. Everything is
 * drawn from simple shapes; equipment and signs follow the colours of real safety
 * equipment (red fire, green safe condition, yellow gas, blue water) without copying any
 * certified artwork (docs/safety-signage.md).
 */
import {
  clamp,
  fbm,
  hash3,
  mix,
  noise3,
  scale,
  smooth,
  type Mat,
  type Prim,
  type RGB,
  type V3,
  type Wall,
  type WallItem,
} from './render.ts';

// ------------------------------------------------------------------------- materials

export const solid =
  (c: RGB): Mat =>
  () =>
    c;

/** Painted plaster: a very faint mottle. */
export const paint =
  (c: RGB): Mat =>
  (p) =>
    scale(c, 0.97 + 0.05 * noise3(p[0] * 3, p[1] * 3, p[2] * 3));

/** Carpet tiles: fine fibre noise, tiles laid in alternating directions. */
export const carpet =
  (c: RGB): Mat =>
  (p) => {
    const tx = Math.floor(p[0] / 0.5);
    const tz = Math.floor(p[2] / 0.5);
    const along = (tx + tz) & 1 ? p[0] : p[2];
    const stripe = 0.96 + 0.04 * Math.sin(along * 90);
    const fibre = 0.86 + 0.24 * noise3(p[0] * 70, 0, p[2] * 70);
    const tile = 0.97 + 0.06 * hash3(tx, 3, tz);
    return scale(c, stripe * fibre * tile);
  };

/** Vinyl planks running east–west (`along` = 'x') or north–south. */
export const planks =
  (c: RGB, along: 'x' | 'z' = 'x'): Mat =>
  (p) => {
    const a = along === 'x' ? p[0] : p[2];
    const b = along === 'x' ? p[2] : p[0];
    const row = Math.floor(b / 0.2);
    const offset = hash3(row, 1, 7) * 1.2;
    const plank = Math.floor((a + offset) / 1.2);
    const seam =
      Math.abs(b / 0.2 - Math.round(b / 0.2)) < 0.025 ||
      Math.abs((a + offset) / 1.2 - Math.round((a + offset) / 1.2)) < 0.004;
    if (seam) return scale(c, 0.7);
    const tone = 0.9 + 0.18 * hash3(plank, row, 3);
    const grain = 0.94 + 0.08 * noise3(a * 3, b * 40, row);
    return scale(c, tone * grain);
  };

/** Large porcelain tiles with grout. */
export const tiles =
  (c: RGB, size = 0.6): Mat =>
  (p) => {
    const gx = Math.abs(p[0] / size - Math.round(p[0] / size));
    const gz = Math.abs(p[2] / size - Math.round(p[2] / size));
    if (Math.min(gx, gz) < 0.006 / size) return scale(c, 0.86);
    const t = 0.96 + 0.05 * hash3(Math.floor(p[0] / size), 9, Math.floor(p[2] / size));
    return scale(c, t * (0.97 + 0.05 * fbm(p[0] * 4, 0, p[2] * 4)));
  };

/** Sealed concrete: cloudy, with saw cuts. */
export const concrete: Mat = (p) => {
  const cut =
    Math.min(Math.abs(p[0] / 3 - Math.round(p[0] / 3)), Math.abs(p[2] / 3 - Math.round(p[2] / 3))) <
    0.004;
  const c = scale([168, 166, 160], 0.86 + 0.22 * fbm(p[0] * 1.5, p[1], p[2] * 1.5));
  return cut ? scale(c, 0.75) : c;
};

/** Wood veneer, grain along x or z. */
export const wood =
  (c: RGB, along: 'x' | 'z' = 'x'): Mat =>
  (p) => {
    const a = along === 'x' ? p[0] : p[2];
    const b = along === 'x' ? p[2] : p[0];
    const g =
      0.88 +
      0.16 * noise3(a * 2, b * 30 + p[1] * 30, 1) +
      0.04 * Math.sin(b * 160 + noise3(a * 4, b * 8, 2) * 6);
    return scale(c, g);
  };

/** Woven fabric. */
export const fabric =
  (c: RGB): Mat =>
  (p) =>
    scale(c, 0.9 + 0.14 * noise3(p[0] * 50, p[1] * 50, p[2] * 50));

/** Brushed metal. */
export const metal =
  (c: RGB): Mat =>
  (p, n) =>
    scale(c, 0.92 + 0.1 * noise3(p[0] * 20, p[1] * 200 * (1 - Math.abs(n[1])), p[2] * 20));

/** Foliage: clusters of leaves in two greens. */
export const leaves: Mat = (p) => {
  const n = fbm(p[0] * 14, p[1] * 14, p[2] * 14);
  return mix([44, 92, 46], [110, 160, 72], smooth(0.35, 0.75, n));
};

/** A box with one face painted (signs, panels): `front` is the outward direction. */
export function panelMat(
  body: RGB,
  front: Wall | 'up',
  centre: V3,
  face: (u: number, v: number) => RGB | null,
): Mat {
  return (p, n) => {
    const facing =
      front === 'up'
        ? n[1] > 0.5
        : front === 'n'
          ? n[2] < -0.5
          : front === 's'
            ? n[2] > 0.5
            : front === 'e'
              ? n[0] > 0.5
              : n[0] < -0.5;
    if (!facing) return body;
    const [u, v] = faceUV(front, centre, p);
    return face(u, v) ?? body;
  };
}

/** Coordinates on a face seen from the front: u to the viewer's right, v up. */
function faceUV(front: Wall | 'up', c: V3, p: V3): [number, number] {
  switch (front) {
    case 's':
      return [p[0] - c[0], p[1] - c[1]];
    case 'n':
      return [c[0] - p[0], p[1] - c[1]];
    case 'e':
      return [c[2] - p[2], p[1] - c[1]];
    case 'w':
      return [p[2] - c[2], p[1] - c[1]];
    case 'up':
      return [p[0] - c[0], c[2] - p[2]];
  }
}

// ------------------------------------------------------------------- colours

export const C = {
  white: [244, 244, 240] as RGB,
  paper: [250, 250, 248] as RGB,
  black: [30, 31, 33] as RGB,
  charcoal: [58, 60, 64] as RGB,
  grey: [150, 152, 156] as RGB,
  steel: [176, 180, 184] as RGB,
  red: [200, 16, 46] as RGB,
  green: [0, 132, 61] as RGB,
  yellow: [242, 194, 48] as RGB,
  blue: [0, 96, 168] as RGB,
  navy: [10, 47, 91] as RGB,
  oak: [176, 132, 88] as RGB,
  walnut: [118, 82, 56] as RGB,
  frame: [74, 76, 80] as RGB,
  alu: [190, 194, 198] as RGB,
};

// ---------------------------------------------------------------- wall paintings

type Painter = (u: number, v: number) => RGB | null;
const box = (u: number, v: number, hw: number, hh: number, cu = 0, cv = 0) =>
  Math.abs(u - cu) <= hw && Math.abs(v - cv) <= hh;

/** A closed door: frame, leaf, lever, kick plate; `exit` adds a push bar. */
export function doorPainter(
  hw: number,
  hh: number,
  leaf: RGB,
  opts: { exit?: boolean; vision?: boolean } = {},
): Painter {
  return (u, v) => {
    const edge = Math.min(hw - Math.abs(u), hh - v);
    if (edge < 0.05) return C.frame;
    const fromFloor = v + hh;
    if (opts.exit && Math.abs(fromFloor - 1.0) < 0.035 && Math.abs(u) < hw - 0.1) return C.alu;
    if (!opts.exit && Math.abs(u - (hw - 0.14)) < 0.06 && Math.abs(fromFloor - 1.02) < 0.018)
      return C.alu;
    if (!opts.exit && Math.abs(u - (hw - 0.17)) < 0.025 && Math.abs(fromFloor - 1.02) < 0.035)
      return C.alu;
    if (fromFloor < 0.25 && Math.abs(u) < hw - 0.06) return scale(C.alu, 0.9);
    if (opts.vision && Math.abs(u + hw * 0.35) < 0.07 && fromFloor > 1.15 && fromFloor < 1.85)
      return [70, 86, 96];
    return scale(leaf, 0.95 + 0.07 * noise3(u * 3, v * 30, 4));
  };
}

/** An open doorway: just the frame; the room beyond shows through. */
export function framePainter(hw: number, hh: number): Painter {
  return (u, v) => (Math.min(hw - Math.abs(u), hh - v) < 0.05 ? C.frame : null);
}

/** A window (or glass door): aluminium frame and mullions; panes are glass. */
export function windowPainter(hw: number, hh: number, panes = 2, sill = true): Painter {
  return (u, v) => {
    if (sill && v < -hh + 0.05) return [226, 224, 218];
    const edge = Math.min(hw - Math.abs(u), hh - Math.abs(v));
    if (edge < 0.045) return C.alu;
    const w = (2 * hw) / panes;
    const k = (u + hw) / w;
    if (Math.abs(k - Math.round(k)) * w < 0.025 && Math.round(k) > 0 && Math.round(k) < panes)
      return C.alu;
    return null;
  };
}

/** Double glass entrance doors with push bars. */
export function glassDoorPainter(hw: number, hh: number): Painter {
  return (u, v) => {
    const edge = Math.min(hw - Math.abs(u), hh - v);
    if (edge < 0.06 || Math.abs(u) < 0.03) return C.alu;
    const fromFloor = v + hh;
    if (Math.abs(fromFloor - 1.0) < 0.025 && Math.abs(u) > 0.12 && Math.abs(u) < hw - 0.12)
      return C.alu;
    if (fromFloor < 0.2) return C.alu;
    return null;
  };
}

/** Illuminated exit sign: green, a white doorway and an arrow running into it. */
export const exitSignPainter: Painter = (u, v) => {
  if (!box(u, v, 0.2, 0.1)) return null;
  if (box(u, v, 0.2, 0.1) && Math.min(0.2 - Math.abs(u), 0.1 - Math.abs(v)) < 0.008) return C.white;
  // Doorway outline on the right.
  const door = box(u, v, 0.045, 0.07, 0.1, 0) && !box(u, v, 0.028, 0.055, 0.1, -0.015);
  // Arrow from the left into it.
  const shaft = box(u, v, 0.075, 0.012, -0.03, 0);
  const head = u > 0.02 && u < 0.065 && Math.abs(v) < (0.065 - u) * 0.9 + 0.0;
  return door || shaft || head ? C.white : C.green;
};

/** Square safety sign (0.15 m half size) with a pictogram. */
export function signPainter(
  kind: 'aed' | 'extinguisher' | 'first-aid' | 'shelter' | 'gas' | 'water' | 'electric' | 'alarm',
): Painter {
  return (u, v) => {
    if (!box(u, v, 0.15, 0.15)) return null;
    if (Math.min(0.15 - Math.abs(u), 0.15 - Math.abs(v)) < 0.01) return C.white;
    switch (kind) {
      case 'aed': {
        const heart =
          Math.hypot(u + 0.035, v - 0.025) < 0.045 ||
          Math.hypot(u - 0.035, v - 0.025) < 0.045 ||
          (v < 0.03 && v > -0.085 && Math.abs(u) < (v + 0.085) * 0.75);
        const bolt = Math.abs(u - v * 0.35) < 0.012 && Math.abs(v) < 0.05;
        return heart ? (bolt ? C.green : C.white) : C.green;
      }
      case 'first-aid':
        return box(u, v, 0.03, 0.09) || box(u, v, 0.09, 0.03) ? C.white : C.green;
      case 'extinguisher': {
        const body = box(u, v, 0.032, 0.07, -0.02, -0.03);
        const head = box(u, v, 0.02, 0.02, -0.02, 0.06) || box(u, v, 0.05, 0.008, 0.01, 0.07);
        const hose = Math.abs(u - 0.04) < 0.008 && v < 0.06 && v > -0.04;
        return body || head || hose ? C.white : C.red;
      }
      case 'alarm': {
        const bell = Math.hypot(u, v - 0.01) < 0.06 && v > -0.02;
        const lip = box(u, v, 0.075, 0.012, 0, -0.03);
        return bell || lip ? C.white : C.red;
      }
      case 'shelter': {
        const roof = v > 0.02 && v < 0.1 && Math.abs(u) < (0.1 - v) * 1.25;
        const walls = box(u, v, 0.07, 0.06, 0, -0.04) && !box(u, v, 0.022, 0.04, 0, -0.06);
        return roof || walls ? C.white : C.green;
      }
      case 'gas': {
        const flame =
          Math.hypot(u, v + 0.03) < 0.055 ||
          (v > -0.03 && v < 0.1 && Math.abs(u) < (0.1 - v) * 0.5);
        const inner = Math.hypot(u, v + 0.045) < 0.025;
        return flame && !inner ? C.black : C.yellow;
      }
      case 'water': {
        const drop =
          Math.hypot(u, v + 0.03) < 0.055 ||
          (v > -0.03 && v < 0.1 && Math.abs(u) < (0.1 - v) * 0.5);
        return drop ? C.white : C.blue;
      }
      case 'electric': {
        const tri = v > -0.11 && Math.abs(u) < (0.11 - v) * 0.58;
        if (!tri) return C.white;
        const rim = Math.abs(u) > (0.11 - v) * 0.58 - 0.018 || v < -0.095;
        const bolt = Math.abs(u - (v * 0.5 - 0.01)) < 0.012 && Math.abs(v) < 0.06;
        return rim || bolt ? C.black : C.yellow;
      }
    }
  };
}

/** Framed abstract print, seeded so each one differs. */
export function artPainter(hw: number, hh: number, seed: number): Painter {
  const palette: RGB[] = [
    [210, 120, 72],
    [64, 104, 140],
    [226, 196, 120],
    [120, 150, 110],
    [190, 170, 150],
  ];
  return (u, v) => {
    const edge = Math.min(hw - Math.abs(u), hh - Math.abs(v));
    if (edge < 0.03) return [40, 40, 42];
    if (edge < 0.09) return [246, 244, 238];
    const x = Math.floor(((u + hw) / (2 * hw)) * 3 + noise3(v * 3, seed, 1) * 0.6);
    const y = Math.floor(((v + hh) / (2 * hh)) * 2 + noise3(u * 3, seed, 2) * 0.5);
    const c = palette[Math.floor(hash3(x, y, seed) * palette.length)]!;
    return scale(c, 0.92 + 0.1 * noise3(u * 20, v * 20, seed));
  };
}

/** Whiteboard with a few faint marker strokes. */
export function whiteboardPainter(hw: number, hh: number): Painter {
  return (u, v) => {
    const edge = Math.min(hw - Math.abs(u), hh - Math.abs(v));
    if (edge < 0.025) return C.alu;
    if (v < -hh + 0.06 && v > -hh + 0.025) return C.alu;
    const line = [0.25, 0.1, -0.05, -0.2].some(
      (y, i) =>
        Math.abs(v - y - 0.01 * Math.sin(u * 12 + i)) < 0.006 &&
        u > -hw + 0.15 &&
        u < -hw + 0.15 + (0.5 + 0.3 * i) * hw * 0.8,
    );
    if (line) return [44, 70, 140];
    return [246, 247, 248];
  };
}

/** A posted evacuation plan: the building's L outline, a green route and "You are here". */
export function postedPlanPainter(hw: number, hh: number): Painter {
  return (u, v) => {
    const edge = Math.min(hw - Math.abs(u), hh - Math.abs(v));
    if (edge < 0.025) return C.black;
    // Header band.
    if (v > hh - 0.08) return C.green;
    const x = (u + hw - 0.05) / (2 * hw - 0.1);
    const y = (hh - 0.1 - v) / (2 * hh - 0.15);
    // Building outline (x 0..1 = west..east, y 0..1 = north..south): an L.
    const inL =
      (x > 0.05 && x < 0.95 && y > 0.45 && y < 0.95) ||
      (x > 0.05 && x < 0.35 && y > 0.05 && y < 0.95);
    const near = (a: number, b: number) => Math.abs(a - b) < 0.012;
    const outline =
      inL &&
      (near(x, 0.05) ||
        (near(x, 0.95) && y > 0.45) ||
        near(y, 0.95) ||
        (near(y, 0.05) && x < 0.35) ||
        (near(x, 0.35) && y < 0.45) ||
        (near(y, 0.45) && x > 0.35));
    if (Math.hypot(x - 0.18, y - 0.72) < 0.03) return C.red;
    if (
      (Math.abs(y - 0.72) < 0.01 && x > 0.18 && x < 0.95) ||
      (Math.abs(x - 0.18) < 0.01 && y > 0.72 && y < 1)
    )
      return C.green;
    if (outline) return C.navy;
    if (inL) return [236, 238, 240];
    return C.white;
  };
}

/** Wall clock. */
export const clockPainter: Painter = (u, v) => {
  const r = Math.hypot(u, v);
  if (r > 0.16) return null;
  if (r > 0.145) return C.black;
  const a = Math.atan2(u, v);
  const hand = (len: number, ang: number, w: number) => {
    const along = u * Math.sin(ang) + v * Math.cos(ang);
    const across = u * Math.cos(ang) - v * Math.sin(ang);
    return along > -0.01 && along < len && Math.abs(across) < w;
  };
  if (hand(0.08, 2.1, 0.008) || hand(0.12, -0.6, 0.005)) return C.black;
  const tick = r > 0.12 && Math.abs(((((a / (Math.PI / 6)) % 1) + 1) % 1) - 0.5) > 0.47;
  return tick ? C.charcoal : C.paper;
};

/** A dark TV screen with a faint reflection. */
export const screenPainter =
  (hw: number, hh: number): Painter =>
  (u, v) => {
    if (Math.min(hw - Math.abs(u), hh - Math.abs(v)) < 0.02) return C.black;
    return mix([22, 26, 32], [54, 62, 72], clamp(0.5 + (v - u * 0.3) / (2 * hh)) * 0.6);
  };

// ---------------------------------------------------------------- wall item helpers

export const item = (
  wall: Wall,
  at: number,
  y: number,
  hw: number,
  hh: number,
  paint: Painter,
  extra: Partial<WallItem> = {},
): WallItem => ({
  wall,
  at,
  y,
  hw,
  hh,
  paint,
  ...extra,
});

// -------------------------------------------------------------------------- furniture

const b = (min: V3, max: V3, mat: Mat): Prim => ({ kind: 'box', min, max, mat });
const yc = (x: number, z: number, r: number, y0: number, y1: number, mat: Mat): Prim => ({
  kind: 'cyl',
  axis: 'y',
  c: [x, z],
  r,
  a0: y0,
  a1: y1,
  mat,
});

/** Unit vectors for a facing direction. */
const F = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/** Desk centred at (x, z): `w` along x, `d` along z, wood top on metal legs, with a modesty panel. */
export function desk(x: number, z: number, w: number, d: number, top: RGB = C.oak): Prim[] {
  const h = 0.74;
  const legs: Prim[] = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      legs.push(
        b(
          [x + sx * (w / 2 - 0.06) - 0.025, 0, z + sz * (d / 2 - 0.06) - 0.025],
          [x + sx * (w / 2 - 0.06) + 0.025, h - 0.03, z + sz * (d / 2 - 0.06) + 0.025],
          metal(C.charcoal),
        ),
      );
  return [
    b([x - w / 2, h - 0.03, z - d / 2], [x + w / 2, h, z + d / 2], wood(top, w > d ? 'x' : 'z')),
    ...legs,
  ];
}

/** Monitor on a stand, facing `face`. */
export function monitor(x: number, z: number, face: keyof typeof F): Prim[] {
  const [fx, fz] = F[face];
  const across = fx === 0;
  const hw = 0.3;
  const screen: Prim = across
    ? b(
        [x - hw, 0.93, z - 0.015],
        [x + hw, 1.28, z + 0.015],
        panelMat(C.black, face, [x, 1.105, z], (u, v) =>
          Math.abs(u) < hw - 0.015 && Math.abs(v) < 0.16
            ? mix([40, 64, 96], [90, 130, 170], clamp(0.5 + v * 2))
            : null,
        ),
      )
    : b(
        [x - 0.015, 0.93, z - hw],
        [x + 0.015, 1.28, z + hw],
        panelMat(C.black, face, [x, 1.105, z], (u, v) =>
          Math.abs(u) < hw - 0.015 && Math.abs(v) < 0.16
            ? mix([40, 64, 96], [90, 130, 170], clamp(0.5 + v * 2))
            : null,
        ),
      );
  return [
    screen,
    yc(x - fx * 0.06, z - fz * 0.06, 0.025, 0.74, 0.95, metal(C.charcoal)),
    b(
      [x - fx * 0.06 - 0.1, 0.74, z - fz * 0.06 - 0.1],
      [x - fx * 0.06 + 0.1, 0.755, z - fz * 0.06 + 0.1],
      metal(C.charcoal),
    ),
  ];
}

/** Office chair facing `face`. */
export function chair(
  x: number,
  z: number,
  face: keyof typeof F,
  colour: RGB = [52, 56, 62],
): Prim[] {
  const [fx, fz] = F[face];
  const seat = b([x - 0.24, 0.44, z - 0.24], [x + 0.24, 0.52, z + 0.24], fabric(colour));
  const bx = x - fx * 0.24;
  const bz = z - fz * 0.24;
  const back =
    fx === 0
      ? b([bx - 0.22, 0.56, bz - 0.04], [bx + 0.22, 1.0, bz + 0.04], fabric(colour))
      : b([bx - 0.04, 0.56, bz - 0.22], [bx + 0.04, 1.0, bz + 0.22], fabric(colour));
  return [
    seat,
    back,
    yc(x, z, 0.03, 0.08, 0.44, metal(C.charcoal)),
    yc(x, z, 0.28, 0.04, 0.08, metal(C.charcoal)),
  ];
}

/** Stacking chair with four legs. */
export function sideChair(x: number, z: number, face: keyof typeof F, colour: RGB): Prim[] {
  const [fx, fz] = F[face];
  const out: Prim[] = [b([x - 0.22, 0.43, z - 0.22], [x + 0.22, 0.48, z + 0.22], fabric(colour))];
  const bx = x - fx * 0.2;
  const bz = z - fz * 0.2;
  out.push(
    fx === 0
      ? b([bx - 0.2, 0.6, bz - 0.02], [bx + 0.2, 0.88, bz + 0.02], fabric(colour))
      : b([bx - 0.02, 0.6, bz - 0.2], [bx + 0.02, 0.88, bz + 0.2], fabric(colour)),
  );
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      out.push(yc(x + sx * 0.19, z + sz * 0.19, 0.012, 0, 0.43, metal(C.steel)));
  return out;
}

/** Round café table. */
export function roundTable(x: number, z: number, r: number, top: RGB = C.white): Prim[] {
  return [
    yc(x, z, r, 0.72, 0.75, solid(top)),
    yc(x, z, 0.04, 0.03, 0.72, metal(C.charcoal)),
    yc(x, z, 0.26, 0, 0.03, metal(C.charcoal)),
  ];
}

/** Sofa along a wall, seat facing `face`, length along the wall. */
export function sofa(
  x: number,
  z: number,
  length: number,
  face: keyof typeof F,
  colour: RGB,
): Prim[] {
  const [fx, fz] = F[face];
  const alongX = fx === 0;
  const hl = length / 2;
  const d = 0.45;
  const bx = x - fx * 0.32;
  const bz = z - fz * 0.32;
  const mat = fabric(colour);
  const r = (cx: number, cz: number, ha: number, hd: number, y0: number, y1: number) =>
    alongX
      ? b([cx - ha, y0, cz - hd], [cx + ha, y1, cz + hd], mat)
      : b([cx - hd, y0, cz - ha], [cx + hd, y1, cz + ha], mat);
  const ends = alongX
    ? [
        b([x - hl - 0.12, 0.1, z - d], [x - hl, 0.62, z + d], mat),
        b([x + hl, 0.1, z - d], [x + hl + 0.12, 0.62, z + d], mat),
      ]
    : [
        b([x - d, 0.1, z - hl - 0.12], [x + d, 0.62, z - hl], mat),
        b([x - d, 0.1, z + hl], [x + d, 0.62, z + hl + 0.12], mat),
      ];
  return [r(x, z, hl, d, 0.1, 0.45), r(bx, bz, hl, 0.12, 0.45, 0.85), ...ends];
}

/** Coffee table. */
export function lowTable(x: number, z: number, hw: number, hd: number): Prim[] {
  return [
    b([x - hw, 0.38, z - hd], [x + hw, 0.42, z + hd], wood(C.walnut)),
    b([x - hw + 0.05, 0, z - hd + 0.05], [x + hw - 0.05, 0.38, z + hd - 0.05], solid(C.charcoal)),
  ];
}

/** Potted plant. */
export function plant(x: number, z: number, size = 1): Prim[] {
  return [
    yc(x, z, 0.2 * size, 0, 0.42 * size, solid([206, 204, 198])),
    { kind: 'sphere', c: [x, 0.78 * size, z], r: 0.36 * size, mat: leaves },
    {
      kind: 'sphere',
      c: [x + 0.12 * size, 1.08 * size, z - 0.05 * size],
      r: 0.26 * size,
      mat: leaves,
    },
    {
      kind: 'sphere',
      c: [x - 0.1 * size, 1.0 * size, z + 0.1 * size],
      r: 0.24 * size,
      mat: leaves,
    },
  ];
}

/** Cabinet or counter block: body with door lines on its front. */
export function cabinet(min: V3, max: V3, front: Wall, body: RGB, doors = 2, top?: RGB): Prim[] {
  const c: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const width = front === 'n' || front === 's' ? max[0] - min[0] : max[2] - min[2];
  const hh = (max[1] - min[1]) / 2;
  const out: Prim[] = [
    b(
      min,
      max,
      panelMat(body, front, c, (u, v) => {
        const k = (u + width / 2) / (width / doors);
        if (Math.abs(k - Math.round(k)) * (width / doors) < 0.006) return scale(body, 0.7);
        if (Math.abs(v) > hh - 0.01) return scale(body, 0.8);
        // Handles.
        const door = Math.floor(k);
        const hx = -width / 2 + (door + (door % 2 ? 0.12 : 0.88)) * (width / doors);
        if (Math.abs(u - hx) < 0.008 && Math.abs(v - hh * 0.6) < 0.06) return C.alu;
        return null;
      }),
    ),
  ];
  if (top)
    out.push(
      b(
        [min[0] - 0.01, max[1], min[2] - 0.01],
        [max[0] + 0.01, max[1] + 0.03, max[2] + 0.01],
        solid(top),
      ),
    );
  return out;
}

/** Shelving with boxes and supplies. */
export function shelves(min: V3, max: V3, front: Wall, seed: number): Prim[] {
  const out: Prim[] = [];
  const levels = 4;
  const h = max[1] - min[1];
  const steel = metal([120, 124, 128]);
  for (let i = 0; i <= levels; i++) {
    const y = min[1] + 0.1 + (i * (h - 0.1)) / levels;
    out.push(b([min[0], y - 0.02, min[2]], [max[0], y, max[2]], steel));
    if (i === levels) break;
    // Supplies on the shelf.
    const alongX = front === 'n' || front === 's';
    const len = alongX ? max[0] - min[0] : max[2] - min[2];
    let a = 0.05;
    let k = 0;
    while (a < len - 0.25) {
      const w = 0.22 + 0.25 * hash3(seed, i, k);
      const hgt = 0.18 + 0.2 * hash3(seed, k, i);
      const kind = hash3(i, k, seed);
      const colour: RGB =
        kind < 0.45 ? [190, 152, 106] : kind < 0.7 ? [60, 120, 190] : kind < 0.85 ? C.white : C.red;
      if (alongX)
        out.push(
          b(
            [min[0] + a, y, min[2] + 0.04],
            [min[0] + Math.min(a + w, len - 0.03), y + hgt, max[2] - 0.04],
            fabric(colour),
          ),
        );
      else
        out.push(
          b(
            [min[0] + 0.04, y, min[2] + a],
            [max[0] - 0.04, y + hgt, min[2] + Math.min(a + w, len - 0.03)],
            fabric(colour),
          ),
        );
      a += w + 0.05;
      k++;
    }
  }
  for (const [px, pz] of [
    [min[0], min[2]],
    [max[0] - 0.03, min[2]],
    [min[0], max[2] - 0.03],
    [max[0] - 0.03, max[2] - 0.03],
  ] as const)
    out.push(b([px, 0, pz], [px + 0.03, max[1], pz + 0.03], steel));
  return out;
}

// --------------------------------------------------------------------- equipment props

/** Offset from a wall into the room. */
export function offWall(wall: Wall, at: number, plane: number, out: number): [number, number] {
  switch (wall) {
    case 'n':
      return [at, plane + out];
    case 's':
      return [at, plane - out];
    case 'w':
      return [plane + out, at];
    case 'e':
      return [plane - out, at];
  }
}
/** The direction facing out of a wall into the room. */
export const facingOut = (wall: Wall): Wall => ({ n: 's', s: 'n', e: 'w', w: 'e' })[wall] as Wall;

/** Wall-mounted extinguisher: red cylinder, black valve head, on a bracket. Returns props and the centre. */
export function extinguisher(wall: Wall, at: number, plane: number): { props: Prim[]; centre: V3 } {
  const [x, z] = offWall(wall, at, plane, 0.11);
  return {
    props: [
      yc(x, z, 0.08, 0.55, 1.02, (p) => scale(C.red, 0.9 + 0.12 * noise3(p[1] * 8, 0, 0))),
      { kind: 'sphere', c: [x, 1.02, z], r: 0.08, mat: solid(C.red) },
      yc(x, z, 0.025, 1.06, 1.14, solid(C.black)),
      b([x - 0.04, 1.12, z - 0.04], [x + 0.04, 1.16, z + 0.04], solid(C.black)),
      yc(x, z, 0.035, 1.02, 1.08, metal(C.steel)),
    ],
    centre: [x, 0.8, z],
  };
}

/** A wall box (cabinet, panel) with a painted front. Returns props and the front centre. */
export function wallBox(
  wall: Wall,
  at: number,
  plane: number,
  y: number,
  hw: number,
  hh: number,
  depth: number,
  body: RGB,
  face: (u: number, v: number) => RGB | null,
): { props: Prim[]; centre: V3 } {
  const [x, z] = offWall(wall, at, plane, depth / 2);
  const alongX = wall === 'n' || wall === 's';
  const min: V3 = alongX ? [x - hw, y - hh, z - depth / 2] : [x - depth / 2, y - hh, z - hw];
  const max: V3 = alongX ? [x + hw, y + hh, z + depth / 2] : [x + depth / 2, y + hh, z + hw];
  const [fx, fz] = offWall(wall, at, plane, depth);
  return {
    props: [b(min, max, panelMat(body, facingOut(wall), [fx, y, fz], face))],
    centre: [fx, y, fz],
  };
}

/** AED cabinet: white, green door with a heart. */
export function aedCabinet(wall: Wall, at: number, plane: number) {
  return wallBox(wall, at, plane, 1.25, 0.21, 0.23, 0.16, C.white, (u, v) => {
    if (Math.min(0.21 - Math.abs(u), 0.23 - Math.abs(v)) < 0.025) return null;
    const heart =
      Math.hypot(u + 0.035, v - 0.03) < 0.045 ||
      Math.hypot(u - 0.035, v - 0.03) < 0.045 ||
      (v < 0.035 && v > -0.08 && Math.abs(u) < (v + 0.08) * 0.75);
    if (heart) return C.white;
    if (Math.abs(v + 0.15) < 0.02 && Math.abs(u) < 0.12) return C.white;
    return C.green;
  });
}

/** Fire alarm pull station. */
export function pullStation(wall: Wall, at: number, plane: number) {
  return wallBox(wall, at, plane, 1.2, 0.065, 0.085, 0.05, C.red, (u, v) => {
    if (Math.abs(u) < 0.04 && Math.abs(v + 0.01) < 0.018) return C.white;
    if (Math.abs(u) < 0.045 && Math.abs(v - 0.05) < 0.01) return C.white;
    return null;
  });
}

/** First-aid kit: white case with a green cross. */
export function firstAidKit(wall: Wall, at: number, plane: number, y = 1.3) {
  return wallBox(wall, at, plane, y, 0.18, 0.14, 0.11, C.white, (u, v) =>
    box(u, v, 0.022, 0.07) || box(u, v, 0.07, 0.022) ? C.green : null,
  );
}

/** Fire alarm control panel: red enclosure, display and status lights. */
export function alarmPanel(wall: Wall, at: number, plane: number) {
  return wallBox(wall, at, plane, 1.5, 0.28, 0.36, 0.14, C.red, (u, v) => {
    if (box(u, v, 0.18, 0.06, 0, 0.18)) return [60, 120, 80];
    for (let i = 0; i < 4; i++)
      if (Math.hypot(u + 0.15 + i * 0.1, v - 0.04) < 0.018)
        return i === 0 ? [80, 220, 100] : [90, 30, 30];
    if (box(u, v, 0.2, 0.12, 0, -0.17)) return [220, 220, 220];
    return null;
  });
}

/** Electrical panel (grey), with a breaker door line and a label. */
export function electricalPanel(
  wall: Wall,
  at: number,
  plane: number,
  y: number,
  hw: number,
  hh: number,
) {
  return wallBox(wall, at, plane, y, hw, hh, 0.16, [158, 162, 164], (u, v) => {
    if (Math.min(hw - Math.abs(u), hh - Math.abs(v)) < 0.02) return [130, 134, 138];
    if (box(u, v, 0.05, 0.035, 0, hh - 0.12)) return C.white;
    if (Math.abs(u - (hw - 0.07)) < 0.012 && Math.abs(v) < 0.06) return C.charcoal;
    return null;
  });
}

/** Vertical pipe with a valve; the handwheel (water) or lever (gas) faces into the room. */
export function pipeValve(
  wall: Wall,
  at: number,
  plane: number,
  kind: 'water' | 'gas' | 'sprinkler',
  y0: number,
  y1: number,
  valveY: number,
): { props: Prim[]; centre: V3 } {
  const [x, z] = offWall(wall, at, plane, 0.12);
  const colour: RGB = kind === 'water' ? [40, 110, 190] : kind === 'gas' ? C.yellow : C.red;
  const props: Prim[] = [
    yc(x, z, kind === 'sprinkler' ? 0.08 : 0.045, y0, y1, metal(colour)),
    yc(
      x,
      z,
      kind === 'sprinkler' ? 0.11 : 0.07,
      valveY - 0.08,
      valveY + 0.08,
      metal(scale(colour, 0.85)),
    ),
  ];
  const [vx, vz] = offWall(wall, at, plane, 0.12 + 0.12);
  const across = wall === 'n' || wall === 's' ? 'z' : 'x';
  if (kind === 'gas') {
    // Quarter-turn lever, parallel to the pipe when open.
    props.push(
      b(
        [vx - 0.025, valveY - 0.02, vz - 0.025],
        [vx + 0.025, valveY + 0.22, vz + 0.025],
        solid(C.yellow),
      ),
    );
  } else {
    // Handwheel facing the room.
    const r = kind === 'sprinkler' ? 0.16 : 0.12;
    props.push({
      kind: 'cyl',
      axis: across,
      c: across === 'z' ? [vx, valveY] : [valveY, vz],
      r,
      a0: (across === 'z' ? vz : vx) - 0.015,
      a1: (across === 'z' ? vz : vx) + 0.015,
      mat: solid(kind === 'water' ? C.red : C.red),
    });
    props.push({
      kind: 'cyl',
      axis: across,
      c: across === 'z' ? [vx, valveY] : [valveY, vz],
      r: 0.025,
      a0: (across === 'z' ? Math.min(vz, z) : Math.min(vx, x)) - 0.02,
      a1: (across === 'z' ? Math.max(vz, z) : Math.max(vx, x)) + 0.02,
      mat: metal(C.steel),
    });
  }
  return { props, centre: [vx, valveY, vz] };
}
