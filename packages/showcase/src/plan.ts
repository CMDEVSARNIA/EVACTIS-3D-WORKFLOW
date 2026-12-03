/**
 * The showcase floor plan: the site, the L-shaped building, walls, doors, windows and
 * furniture, drawn from the same geometry as the panoramas. No text (labels and
 * equipment symbols are drawn over it by the Viewer and in the fire safety plan).
 */
import { DOORWAYS, ROOMS, wallPlane } from './building.ts';
import { boundsOf, type RGB, type Wall } from './render.ts';
import { FRAME, PLAN_H, PLAN_W, PX_PER_M } from './environment.ts';

const SS = 2;

export function drawPlan(): { width: number; height: number; rgba: Uint8Array } {
  const W = PLAN_W * SS;
  const H = PLAN_H * SS;
  const px = new Uint8Array(W * H * 3);
  const k = PX_PER_M * SS;
  const X = (x: number) => (x - FRAME.xMin) * k;
  const Z = (z: number) => (z - FRAME.zMin) * k;
  const set = (x: number, y: number, c: RGB) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
  };
  const rect = (x0: number, z0: number, x1: number, z1: number, c: RGB) => {
    for (let y = Math.max(0, Math.round(Z(z0))); y < Math.min(H, Math.round(Z(z1))); y++)
      for (let x = Math.max(0, Math.round(X(x0))); x < Math.min(W, Math.round(X(x1))); x++)
        set(x, y, c);
  };
  const disc = (cx: number, cz: number, r: number, c: RGB) =>
    rect(cx - r, cz - r, cx + r, cz + r, c);
  const outline = (x0: number, z0: number, x1: number, z1: number, t: number, c: RGB) => {
    rect(x0, z0, x1, z0 + t, c);
    rect(x0, z1 - t, x1, z1, c);
    rect(x0, z0, x0 + t, z1, c);
    rect(x1 - t, z0, x1, z1, c);
  };

  // The site: lawn, parking, walks, road.
  rect(FRAME.xMin, FRAME.zMin, FRAME.xMax, FRAME.zMax, [233, 240, 228]);
  rect(2, 16, 36, 24, [214, 215, 217]);
  for (let x = 2; x <= 36; x += 2.7) rect(x - 0.04, 16.6, x + 0.04, 21.6, [250, 250, 250]);
  rect(4, 12, 6, 16, [226, 224, 218]);
  rect(-8, 14, 36, 16, [226, 224, 218]);
  rect(34, 3, 36, 16, [226, 224, 218]);
  rect(-2, -11, 12, 12, [226, 224, 218]);
  rect(-2, -2, 36, 14, [226, 224, 218]);

  // Rooms, then furniture (anything between knee and head height, seen from above).
  const tint: Record<string, RGB> = {
    reception: [250, 248, 244],
    boardroom: [244, 246, 250],
    corridor: [252, 252, 252],
    office: [246, 248, 250],
    breakroom: [250, 247, 240],
    shelter: [238, 246, 238],
    mechanical: [240, 240, 238],
  };
  rect(10, 0, 18, 4, [246, 246, 246]); // storage, not toured
  for (const r of Object.values(ROOMS)) rect(r.x0, r.z0, r.x1, r.z1, tint[r.id] ?? [250, 250, 250]);
  for (const r of Object.values(ROOMS))
    for (const p of r.props) {
      const b = boundsOf(p);
      if (b.max[1] < 0.3 || b.min[1] > 2.3 || b.max[1] - b.min[1] < 0.02) continue;
      if (b.max[0] - b.min[0] < 0.03 && b.max[2] - b.min[2] < 0.03) continue;
      rect(b.min[0], b.min[2], b.max[0], b.max[2], [205, 210, 216]);
    }

  // Walls: 0.2 m, navy. Exterior walls first, then each room's outline.
  const NAVY: RGB = [10, 47, 91];
  const t = 0.2;
  for (const r of Object.values(ROOMS))
    outline(r.x0 - t / 2, r.z0 - t / 2, r.x1 + t / 2, r.z1 + t / 2, t, NAVY);
  outline(10 - t / 2, 0 - t / 2, 18 + t / 2, 4 + t / 2, t, NAVY);

  // Openings: doorways (clear), windows (pale blue in the wall), the storage door.
  const gap = (wall: Wall, plane: number, at: number, hw: number, c: RGB) => {
    if (wall === 'n' || wall === 's')
      rect(at - hw, plane - t / 2 - 0.01, at + hw, plane + t / 2 + 0.01, c);
    else rect(plane - t / 2 - 0.01, at - hw, plane + t / 2 + 0.01, at + hw, c);
  };
  for (const r of Object.values(ROOMS))
    for (const it of r.items)
      if (it.glass && it.y > 1.2 && it.hh <= 0.8)
        gap(it.wall, wallPlane(r, it.wall), it.at, it.hw, [150, 196, 230]);
  for (const d of DOORWAYS) {
    const r = ROOMS[d.from];
    gap(
      d.wall,
      wallPlane(r, d.wall),
      d.at,
      d.hw,
      d.to === 'outside' ? [226, 224, 218] : (tint[d.from] ?? [250, 250, 250]),
    );
    if (d.style === 'open') continue;
    // Door swing: a quarter circle into the room it opens into.
    const plane = wallPlane(r, d.wall);
    const into = 1;
    const n = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[d.wall];
    const along = d.wall === 'n' || d.wall === 's' ? [1, 0] : [0, 1];
    const w = 2 * d.hw;
    const hinge = [
      d.wall === 'n' || d.wall === 's' ? d.at - d.hw : plane,
      d.wall === 'n' || d.wall === 's' ? plane : d.at - d.hw,
    ];
    for (let a = 0; a <= 90; a += 0.25) {
      const rad = (a * Math.PI) / 180;
      const ox = along[0]! * Math.cos(rad) * w + n[0]! * into * Math.sin(rad) * w;
      const oz = along[1]! * Math.cos(rad) * w + n[1]! * into * Math.sin(rad) * w;
      disc(hinge[0]! + ox, hinge[1]! + oz, 0.02, [120, 130, 146]);
    }
    for (let s = 0; s <= w; s += 0.01)
      disc(hinge[0]! + n[0]! * into * s, hinge[1]! + n[1]! * into * s, 0.025, [120, 130, 146]);
  }
  gap('n', 4, 14, 0.5, [252, 252, 252]);

  // Downsample (2×2) for smooth edges.
  const width = PLAN_W;
  const height = PLAN_H;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = 0; dy < SS; dy++)
          for (let dx = 0; dx < SS; dx++) sum += px[((y * SS + dy) * W + x * SS + dx) * 3 + c]!;
        rgba[(y * width + x) * 4 + c] = Math.round(sum / (SS * SS));
      }
      rgba[(y * width + x) * 4 + 3] = 255;
    }
  return { width, height, rgba };
}
