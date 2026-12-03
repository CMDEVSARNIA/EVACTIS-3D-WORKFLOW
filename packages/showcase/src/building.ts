/**
 * The showcase facility: a fictional single-storey, L-shaped office building with a
 * reception, boardroom, open office, break room, shelter-in-place room and mechanical
 * room off one corridor, two exits and an assembly point outside.
 *
 * Building coordinates: metres, x east, z south, y up from the floor. The south wing
 * runs x 0–34, z 0–12; the west wing x 0–10, z −9–0. Everything the environment needs
 * (scene cameras, doorways for links, equipment positions, routes) comes from here, so
 * hotspots sit exactly on what the panoramas show.
 */
import {
  aedCabinet,
  alarmPanel,
  artPainter,
  C,
  cabinet,
  carpet,
  chair,
  clockPainter,
  concrete,
  desk,
  doorPainter,
  electricalPanel,
  exitSignPainter,
  extinguisher,
  fabric,
  firstAidKit,
  framePainter,
  glassDoorPainter,
  item,
  leaves,
  lowTable,
  metal,
  monitor,
  offWall,
  paint,
  panelMat,
  pipeValve,
  planks,
  plant,
  postedPlanPainter,
  pullStation,
  roundTable,
  screenPainter,
  shelves,
  sideChair,
  signPainter,
  sofa,
  solid,
  tiles,
  wallBox,
  whiteboardPainter,
  windowPainter,
  wood,
} from './kit.ts';
import {
  fbm,
  hash3,
  mix,
  noise3,
  scale,
  type Prim,
  type RGB,
  type Room,
  type V3,
  type Wall,
  type WallItem,
  type World,
} from './render.ts';

export const EYE = 1.6;

// ------------------------------------------------------------------------------ rooms

type RoomId =
  | 'reception'
  | 'boardroom'
  | 'corridor'
  | 'office'
  | 'breakroom'
  | 'shelter'
  | 'mechanical';

const room = (
  id: RoomId,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  height: number,
  floor: Room['floor'],
  wall: Room['wall'],
  ceiling: Room['ceiling'],
): Room => ({
  id,
  x0,
  x1,
  z0,
  z1,
  height,
  floor,
  wall,
  ceiling,
  items: [],
  props: [],
});

const ROOMS: Record<RoomId, Room> = {
  reception: room(
    'reception',
    0,
    10,
    0,
    12,
    3.2,
    tiles([214, 210, 202], 0.75),
    paint([236, 233, 226]),
    'plain',
  ),
  boardroom: room(
    'boardroom',
    0,
    10,
    -9,
    0,
    3.0,
    carpet([92, 100, 112]),
    paint([232, 230, 224]),
    'tiles',
  ),
  corridor: room(
    'corridor',
    10,
    34,
    4,
    6.2,
    2.8,
    planks([168, 162, 152], 'x'),
    paint([224, 228, 230]),
    'tiles',
  ),
  office: room(
    'office',
    10,
    24,
    6.2,
    12,
    2.9,
    carpet([112, 116, 122]),
    paint([238, 236, 230]),
    'tiles',
  ),
  breakroom: room(
    'breakroom',
    24,
    34,
    6.2,
    12,
    2.9,
    tiles([196, 192, 184], 0.45),
    paint([232, 226, 212]),
    'tiles',
  ),
  shelter: room(
    'shelter',
    18,
    26,
    0,
    4,
    2.8,
    carpet([104, 114, 102]),
    paint([228, 232, 226]),
    'tiles',
  ),
  mechanical: room('mechanical', 26, 34, 0, 4, 3.2, concrete, paint([206, 208, 206]), 'plain'),
};
ROOMS.mechanical.skirting = 0.15;

/** The plane of a room's wall (x for east/west walls, z for north/south). */
export function wallPlane(r: Room, wall: Wall): number {
  return wall === 'n' ? r.z0 : wall === 's' ? r.z1 : wall === 'w' ? r.x0 : r.x1;
}
const OPPOSITE: Record<Wall, Wall> = { n: 's', s: 'n', e: 'w', w: 'e' };

const add = (id: RoomId, ...items: WallItem[]) => ROOMS[id].items.push(...items);
const props = (id: RoomId, ...p: Prim[][]) => ROOMS[id].props.push(...p.flat());

// --------------------------------------------------------------------------- doorways

export interface Doorway {
  id: string;
  from: RoomId;
  /** The room on the other side, or the outside. */
  to: RoomId | 'outside';
  wall: Wall;
  at: number;
  hw: number;
  hh: number;
  style: 'open' | 'door' | 'glass' | 'exit';
}

export const DOORWAYS: Doorway[] = [
  {
    id: 'reception-corridor',
    from: 'reception',
    to: 'corridor',
    wall: 'e',
    at: 5.1,
    hw: 1.1,
    hh: 1.25,
    style: 'open',
  },
  {
    id: 'reception-boardroom',
    from: 'reception',
    to: 'boardroom',
    wall: 'n',
    at: 8.5,
    hw: 0.5,
    hh: 1.05,
    style: 'open',
  },
  {
    id: 'main-entrance',
    from: 'reception',
    to: 'outside',
    wall: 's',
    at: 5,
    hw: 1.0,
    hh: 1.15,
    style: 'glass',
  },
  {
    id: 'corridor-shelter',
    from: 'corridor',
    to: 'shelter',
    wall: 'n',
    at: 22,
    hw: 0.5,
    hh: 1.05,
    style: 'open',
  },
  {
    id: 'corridor-mechanical',
    from: 'corridor',
    to: 'mechanical',
    wall: 'n',
    at: 31,
    hw: 0.5,
    hh: 1.05,
    style: 'door',
  },
  {
    id: 'corridor-office',
    from: 'corridor',
    to: 'office',
    wall: 's',
    at: 16,
    hw: 0.5,
    hh: 1.05,
    style: 'open',
  },
  {
    id: 'corridor-breakroom',
    from: 'corridor',
    to: 'breakroom',
    wall: 's',
    at: 28,
    hw: 0.5,
    hh: 1.05,
    style: 'open',
  },
  {
    id: 'east-exit',
    from: 'corridor',
    to: 'outside',
    wall: 'e',
    at: 5.1,
    hw: 0.5,
    hh: 1.05,
    style: 'exit',
  },
];

const LEAF: RGB = [126, 92, 62];
for (const d of DOORWAYS) {
  const sides: [RoomId, Wall][] = [[d.from, d.wall]];
  if (d.to !== 'outside') sides.push([d.to, OPPOSITE[d.wall]]);
  for (const [id, wall] of sides) {
    const y = d.hh;
    if (d.style === 'open')
      add(id, item(wall, d.at, y, d.hw, d.hh, framePainter(d.hw, d.hh), { hole: true }));
    else if (d.style === 'glass')
      add(id, item(wall, d.at, y, d.hw, d.hh, glassDoorPainter(d.hw, d.hh), { glass: true }));
    else
      add(
        id,
        item(
          wall,
          d.at,
          y,
          d.hw,
          d.hh,
          doorPainter(
            d.hw,
            d.hh,
            d.style === 'exit'
              ? [120, 128, 136]
              : id === 'mechanical' || d.to === 'mechanical'
                ? [140, 146, 150]
                : LEAF,
            { exit: d.style === 'exit', vision: d.style === 'door' },
          ),
        ),
      );
  }
}
// The storage room (not part of the tour) and the exit signs over both exits.
add('corridor', item('n', 14, 1.05, 0.5, 1.05, doorPainter(0.5, 1.05, [150, 160, 172])));
add('corridor', item('e', 5.1, 2.4, 0.2, 0.1, exitSignPainter, { glow: 1.15 }));
add('reception', item('s', 5, 2.62, 0.2, 0.1, exitSignPainter, { glow: 1.15 }));

// ---------------------------------------------------------------------------- windows

const win = (id: RoomId, wall: Wall, at: number, hw: number, y = 1.6, hh = 0.8, panes = 2) =>
  add(id, item(wall, at, y, hw, hh, windowPainter(hw, hh, panes), { glass: true }));
win('reception', 's', 1.3, 0.8);
win('reception', 's', 3.4, 0.45, 1.15, 1.15, 1);
win('reception', 's', 6.6, 0.45, 1.15, 1.15, 1);
win('reception', 'w', 10, 1.0);
win('boardroom', 'w', -6.6, 1.2);
win('boardroom', 'w', -2.4, 1.2);
win('boardroom', 'n', 2.5, 1.0);
win('boardroom', 'n', 7.5, 1.0);
for (const x of [12.2, 15.4, 18.6, 21.8]) win('office', 's', x, 1.2);
win('breakroom', 's', 26.5, 1.0);
win('breakroom', 's', 30.4, 1.0);

// -------------------------------------------------------------------------- equipment

export type EquipmentKind =
  | 'aed'
  | 'fire-extinguisher'
  | 'fire-alarm'
  | 'first-aid'
  | 'exit'
  | 'fire-alarm-panel'
  | 'sprinkler-riser'
  | 'electrical-shutoff'
  | 'gas-shutoff'
  | 'water-shutoff'
  | 'shelter-in-place';

export interface Placed {
  id: string;
  kind: EquipmentKind;
  room: RoomId;
  /** What a hotspot points at: the front of the equipment, or its sign. */
  point: V3;
}

export const EQUIPMENT: Placed[] = [];
const place = (id: string, kind: EquipmentKind, roomId: RoomId, point: V3) =>
  EQUIPMENT.push({ id, kind, room: roomId, point });

/** A safety sign on a wall. */
const sign = (
  id: RoomId,
  wall: Wall,
  at: number,
  y: number,
  kind: Parameters<typeof signPainter>[0],
) => add(id, item(wall, at, y, 0.15, 0.15, signPainter(kind)));
/** Front of a wall sign, a centimetre into the room. */
const signPoint = (id: RoomId, wall: Wall, at: number, y: number): V3 => {
  const [x, z] = offWall(wall, at, wallPlane(ROOMS[id], wall), 0.01);
  return [x, y, z];
};

function fe(tag: string, id: RoomId, wall: Wall, at: number) {
  const e = extinguisher(wall, at, wallPlane(ROOMS[id], wall));
  props(id, e.props);
  sign(id, wall, at, 1.55, 'extinguisher');
  place(tag, 'fire-extinguisher', id, e.centre);
}
function aed(tag: string, id: RoomId, wall: Wall, at: number) {
  const a = aedCabinet(wall, at, wallPlane(ROOMS[id], wall));
  props(id, a.props);
  sign(id, wall, at, 1.82, 'aed');
  place(tag, 'aed', id, a.centre);
}
function pull(tag: string, id: RoomId, wall: Wall, at: number) {
  const p = pullStation(wall, at, wallPlane(ROOMS[id], wall));
  props(id, p.props);
  place(tag, 'fire-alarm', id, p.centre);
}
function kit(tag: string, id: RoomId, wall: Wall, at: number) {
  const k = firstAidKit(wall, at, wallPlane(ROOMS[id], wall));
  props(id, k.props);
  place(tag, 'first-aid', id, k.centre);
}

// ------------------------------------------------------------------------- reception

{
  const r = 'reception';
  // Reception counter: white front, oak top, worktop behind.
  props(
    r,
    cabinet([2, 0, 1.9], [6, 1.06, 2.25], 's', [238, 238, 234], 1),
    [{ kind: 'box', min: [1.95, 1.06, 1.85], max: [6.05, 1.1, 2.3], mat: wood(C.oak) }],
    desk(4, 1.45, 4, 0.7, C.oak),
    monitor(4.4, 1.55, 's'),
    monitor(3.2, 1.55, 's'),
    chair(4.0, 0.85, 's', [40, 72, 110]),
    sofa(0.75, 7.25, 2.2, 'e', [70, 90, 110]),
    sofa(3.25, 6.0, 0.7, 'w', [196, 120, 74]),
    sofa(3.25, 8.5, 0.7, 'w', [196, 120, 74]),
    lowTable(2.1, 7.25, 0.45, 0.7),
    [{ kind: 'box', min: [1.2, 0, 5.8], max: [3.0, 0.008, 8.7], mat: carpet([150, 140, 126]) }],
    plant(0.6, 11.3),
    plant(9.4, 11.3, 1.1),
    plant(0.6, 0.6, 0.9),
  );
  add(r, item('n', 4, 1.95, 1.3, 0.42, artPainter(1.3, 0.42, 3)));
  add(r, item('w', 7.25, 1.75, 0.8, 0.45, artPainter(0.8, 0.45, 7)));
  add(r, item('e', 7.6, 2.3, 0.16, 0.16, clockPainter));
  // The posted evacuation plan (opens the fire safety plan in the tour).
  add(r, item('e', 2.0, 1.5, 0.42, 0.3, postedPlanPainter(0.42, 0.3)));
  aed('aed-1', r, 'w', 3.6);
  fe('fe-1', r, 'e', 9.6);
  pull('pull-1', r, 's', 7.75);
  const panel = alarmPanel('s', 8.95, 12);
  props(r, panel.props);
  place('facp', 'fire-alarm-panel', r, panel.centre);
  place('exit-main', 'exit', r, signPoint(r, 's', 5, 2.62));
}

/** Where the posted evacuation plans hang (the fire safety plan hotspot and the plan postings). */
export const POSTED_PLANS = {
  reception: { point: [9.99, 1.5, 2.0] as V3, facingDeg: 90 },
  corridor: { point: [25.3, 1.5, 6.19] as V3, facingDeg: 180 },
};

// ------------------------------------------------------------------------- boardroom

{
  const r = 'boardroom';
  props(
    r,
    [{ kind: 'box', min: [2, 0.72, -6.1], max: [6, 0.76, -2.9], mat: wood(C.walnut) }],
    [{ kind: 'box', min: [2.6, 0, -5.0], max: [3.2, 0.72, -4.0], mat: solid(C.charcoal) }],
    [{ kind: 'box', min: [4.8, 0, -5.0], max: [5.4, 0.72, -4.0], mat: solid(C.charcoal) }],
    ...[2.5, 3.5, 4.5, 5.5].flatMap((x) => [
      chair(x, -6.55, 's', [64, 68, 74]),
      chair(x, -2.45, 'n', [64, 68, 74]),
    ]),
    chair(1.45, -4.5, 'e', [64, 68, 74]),
    cabinet([3.8, 0, -9], [6.2, 0.72, -8.55], 's', [92, 66, 48], 3, [60, 44, 34]),
    plant(0.6, -8.4),
    plant(9.4, -8.4),
  );
  add(r, item('n', 5, 1.5, 0.85, 0.5, screenPainter(0.85, 0.5)));
  add(r, item('e', -6, 1.45, 1.0, 0.6, whiteboardPainter(1.0, 0.6)));
  add(r, item('s', 3.5, 1.7, 0.7, 0.45, artPainter(0.7, 0.45, 11)));
  fe('fe-2', r, 'e', -1.2);
}

// -------------------------------------------------------------------------- corridor

{
  const r = 'corridor';
  add(r, item('s', 12.3, 1.55, 0.45, 0.35, artPainter(0.45, 0.35, 13)));
  add(r, item('s', 23.4, 1.55, 0.5, 0.35, artPainter(0.5, 0.35, 17)));
  // A second posted evacuation plan, facing the corridor.
  add(r, item('s', 25.3, 1.5, 0.42, 0.3, postedPlanPainter(0.42, 0.3)));
  add(r, item('n', 18, 1.55, 0.6, 0.38, artPainter(0.6, 0.38, 19)));
  add(r, item('n', 28.4, 1.55, 0.45, 0.32, artPainter(0.45, 0.32, 23)));
  fe('fe-3', r, 's', 20);
  aed('aed-2', r, 'n', 25.6);
  pull('pull-2', r, 'n', 33.2);
  place('exit-east', 'exit', r, signPoint(r, 'e', 5.1, 2.4));
  // Shelter-in-place sign beside its door.
  sign(r, 'n', 23.05, 1.6, 'shelter');
  place('sip-sign', 'shelter-in-place', r, signPoint(r, 'n', 23.05, 1.6));
}

// ---------------------------------------------------------------------------- office

{
  const r = 'office';
  for (const cx of [12.8, 14.2, 19.8, 21.2]) {
    props(
      r,
      desk(cx, 8.72, 1.4, 0.76),
      desk(cx, 9.48, 1.4, 0.76),
      monitor(cx, 8.95, 'n'),
      monitor(cx, 9.25, 's'),
      chair(cx, 7.95, 's', [50, 56, 64]),
      chair(cx, 10.25, 'n', [50, 56, 64]),
    );
  }
  for (const [x0, x1] of [
    [12.1, 14.9],
    [19.1, 21.9],
  ] as const)
    props(r, [
      { kind: 'box', min: [x0, 0.74, 9.09], max: [x1, 1.15, 9.11], mat: fabric([128, 148, 136]) },
    ]);
  props(
    r,
    cabinet([19.2, 0, 6.2], [21.6, 1.05, 6.68], 's', [196, 198, 200], 3),
    [
      {
        kind: 'box',
        min: [22.6, 0, 6.4],
        max: [23.4, 0.95, 7.0],
        mat: panelMat([214, 214, 210], 'up', [23, 0.95, 6.7], (u, v) =>
          Math.abs(u) < 0.3 && Math.abs(v) < 0.2 ? [60, 62, 66] : null,
        ),
      },
    ],
    plant(10.6, 11.4),
    plant(23.4, 11.4),
    plant(10.7, 6.9, 0.8),
  );
  add(r, item('e', 9, 1.45, 1.0, 0.6, whiteboardPainter(1.0, 0.6)));
  add(r, item('w', 9.6, 1.6, 0.5, 0.4, artPainter(0.5, 0.4, 29)));
  add(r, item('n', 12, 2.2, 0.16, 0.16, clockPainter));
  kit('fak-1', r, 'w', 8.2);
  fe('fe-4', r, 'w', 10.9);
}

// ------------------------------------------------------------------------- break room

{
  const r = 'breakroom';
  const counterTop: RGB = [70, 72, 76];
  props(
    r,
    cabinet([33.38, 0, 6.4], [34, 0.88, 9.6], 'w', [236, 234, 228], 4, counterTop),
    // Sink and faucet.
    [
      {
        kind: 'box',
        min: [33.5, 0.905, 7.1],
        max: [33.9, 0.915, 7.7],
        mat: metal([150, 154, 158]),
      },
    ],
    [{ kind: 'cyl', axis: 'y', c: [33.88, 7.4], r: 0.02, a0: 0.9, a1: 1.18, mat: metal(C.steel) }],
    cabinet([33.66, 1.45, 6.4], [34, 2.2, 8.9], 'w', [236, 234, 228], 3),
    // Gas range: steel body, black cooktop with burners, knobs on the front.
    [
      {
        kind: 'box',
        min: [33.3, 0, 9.7],
        max: [34, 0.9, 10.46],
        mat: (p, n) => {
          if (n[1] > 0.5) {
            const burner = [9.88, 10.28].some((z) =>
              [33.48, 33.8].some((x) => Math.abs(Math.hypot(p[0] - x, p[2] - z) - 0.08) < 0.012),
            );
            return burner ? [110, 110, 110] : [26, 26, 28];
          }
          if (
            n[0] < -0.5 &&
            p[1] > 0.78 &&
            [9.8, 9.95, 10.2, 10.35].some((z) => Math.abs(p[2] - z) < 0.025)
          )
            return C.black;
          if (n[0] < -0.5 && p[1] < 0.72 && p[1] > 0.12 && Math.abs(p[2] - 10.08) < 0.32)
            return mix([30, 30, 32], [70, 74, 80], (p[1] - 0.12) / 0.6);
          return metal([196, 198, 200])(p, n);
        },
      },
    ],
    [{ kind: 'box', min: [33.5, 1.6, 9.68], max: [34, 1.9, 10.48], mat: metal([186, 188, 190]) }],
    [
      {
        kind: 'box',
        min: [33.2, 0, 10.8],
        max: [34, 1.8, 11.7],
        mat: panelMat([214, 216, 218], 'w', [33.2, 0.9, 11.25], (u, v) => {
          if (Math.abs(v - 0.35) < 0.006) return [150, 152, 156];
          if (Math.abs(u + 0.36) < 0.012 && (Math.abs(v - 0.55) < 0.12 || Math.abs(v - 0.05) < 0.2))
            return [120, 122, 126];
          return null;
        }),
      },
    ],
    roundTable(27, 8.7, 0.45),
    sideChair(27, 7.95, 's', [214, 120, 64]),
    sideChair(27, 9.45, 'n', [214, 120, 64]),
    sideChair(26.25, 8.7, 'e', [214, 120, 64]),
    sideChair(27.75, 8.7, 'w', [214, 120, 64]),
    roundTable(30.6, 10.7, 0.45),
    sideChair(30.6, 9.95, 's', [70, 130, 150]),
    sideChair(29.85, 10.7, 'e', [70, 130, 150]),
    sideChair(31.35, 10.7, 'w', [70, 130, 150]),
    [
      {
        kind: 'cyl',
        axis: 'y',
        c: [24.45, 11.55],
        r: 0.16,
        a0: 0,
        a1: 1.05,
        mat: solid([236, 236, 232]),
      },
    ],
    [
      {
        kind: 'cyl',
        axis: 'y',
        c: [24.45, 11.55],
        r: 0.13,
        a0: 1.05,
        a1: 1.45,
        mat: solid([150, 196, 226]),
      },
    ],
  );
  // Gas shut-off for the range, between the range and the fridge.
  const gas = pipeValve('e', 10.63, 34, 'gas', 0, 0.62, 0.42);
  props(r, gas.props);
  sign(r, 'e', 10.63, 1.25, 'gas');
  place('gas-range', 'gas-shutoff', r, signPoint(r, 'e', 10.63, 1.25));
  add(r, item('n', 25.6, 1.6, 0.55, 0.4, artPainter(0.55, 0.4, 31)));
  add(r, item('n', 31, 2.2, 0.16, 0.16, clockPainter));
  fe('fe-5', r, 'w', 7.2);
  kit('fak-2', r, 'w', 9.6);
}

// --------------------------------------------------------------------- shelter-in-place

{
  const r = 'shelter';
  props(
    r,
    shelves([18.4, 0, 0.05], [21.0, 1.9, 0.5], 's', 7),
    cabinet([21.4, 0, 0], [23.0, 1.9, 0.55], 's', [232, 234, 230], 2),
    [{ kind: 'box', min: [23.4, 0, 0.2], max: [24.2, 0.34, 0.62], mat: fabric([70, 140, 200]) }],
    [
      {
        kind: 'box',
        min: [23.45, 0.34, 0.24],
        max: [24.15, 0.66, 0.58],
        mat: fabric([70, 140, 200]),
      },
    ],
    ...[1.0, 1.7, 2.4, 3.1].flatMap((z) => [
      sideChair(18.45, z, 'e', [90, 110, 96]),
      sideChair(25.55, z, 'w', [90, 110, 96]),
    ]),
  );
  sign(r, 'n', 24.6, 1.85, 'shelter');
  place('sip-room', 'shelter-in-place', r, signPoint(r, 'n', 24.6, 1.85));
  // Shelter procedure poster under the sign.
  add(
    r,
    item('n', 24.6, 1.22, 0.26, 0.34, (u, v) => {
      if (Math.min(0.26 - Math.abs(u), 0.34 - Math.abs(v)) < 0.012) return C.charcoal;
      if (v > 0.24) return C.green;
      const row = Math.floor((0.2 - v) / 0.07);
      if (
        row >= 0 &&
        row < 7 &&
        ((0.2 - v) / 0.07) % 1 < 0.35 &&
        u > -0.2 &&
        u < -0.2 + 0.36 * (0.6 + 0.4 * hash3(row, 1, 2))
      )
        return [80, 84, 90];
      return C.paper;
    }),
  );
  kit('fak-3', r, 'e', 1.0);
  // Wall phone by the door.
  props(
    r,
    wallBox('w', 3.4, 18, 1.45, 0.08, 0.12, 0.07, [40, 42, 46], (u, v) =>
      Math.abs(v - 0.05) < 0.03 && Math.abs(u) < 0.05 ? [120, 180, 120] : null,
    ).props,
  );
}

// ------------------------------------------------------------------------- mechanical

{
  const r = 'mechanical';
  const water = pipeValve('n', 27.4, 0, 'water', 0, 3.2, 1.05);
  props(r, water.props, [
    { kind: 'box', min: [27.28, 0.5, 0.0], max: [27.52, 0.72, 0.26], mat: solid([60, 90, 140]) },
  ]);
  sign(r, 'n', 27.95, 1.75, 'water');
  place('water-main', 'water-shutoff', r, water.centre);
  const gas = pipeValve('e', 1.0, 34, 'gas', 0, 3.2, 1.2);
  props(
    r,
    gas.props,
    wallBox('e', 1.7, 34, 1.0, 0.22, 0.26, 0.22, [170, 172, 170], (u, v) =>
      Math.hypot(u, v - 0.08) < 0.07
        ? C.paper
        : Math.abs(v + 0.12) < 0.03 && Math.abs(u) < 0.12
          ? C.charcoal
          : null,
    ).props,
  );
  sign(r, 'e', 2.35, 1.75, 'gas');
  place('gas-main', 'gas-shutoff', r, gas.centre);
  const main = electricalPanel('n', 30.2, 0, 1.45, 0.3, 0.45);
  props(
    r,
    main.props,
    electricalPanel('n', 31.3, 0, 1.35, 0.32, 0.55).props,
    electricalPanel('n', 32.45, 0, 1.35, 0.32, 0.55).props,
  );
  sign(r, 'n', 31.3, 2.25, 'electric');
  place('elec-main', 'electrical-shutoff', r, main.centre);
  const riser = pipeValve('w', 1.4, 26, 'sprinkler', 0, 3.2, 1.25);
  props(r, riser.props, [{ kind: 'sphere', c: [26.12, 1.7, 1.62], r: 0.05, mat: solid(C.paper) }]);
  place('riser', 'sprinkler-riser', r, riser.centre);
  props(r, [
    { kind: 'cyl', axis: 'y', c: [27.0, 3.3], r: 0.3, a0: 0, a1: 1.6, mat: solid([232, 232, 228]) },
    {
      kind: 'cyl',
      axis: 'y',
      c: [27.0, 3.3],
      r: 0.05,
      a0: 1.6,
      a1: 3.2,
      mat: metal([170, 160, 150]),
    },
    // Overhead pipes and a duct.
    { kind: 'cyl', axis: 'x', c: [2.75, 0.3], r: 0.06, a0: 26, a1: 34, mat: metal([40, 110, 190]) },
    { kind: 'cyl', axis: 'x', c: [2.9, 0.55], r: 0.08, a0: 26, a1: 34, mat: metal(C.red) },
    { kind: 'box', min: [26, 2.7, 2.6], max: [34, 3.1, 3.3], mat: metal([180, 184, 188]) },
  ]);
  fe('fe-6', r, 's', 32.4);
}

// --------------------------------------------------------------------------- outside

/** Outdoor objects: the building itself, the entrance canopy, trees, cars, signs. */
function outside(): Prim[] {
  const cladding = (p: V3): RGB => {
    if (p[1] > 3.9) return [74, 80, 88];
    const course = Math.abs(p[1] / 0.3 - Math.round(p[1] / 0.3)) < 0.04;
    return course
      ? [150, 146, 138]
      : scale([196, 190, 178], 0.95 + 0.08 * fbm(p[0] * 2, p[1] * 6, p[2] * 2));
  };
  const out: Prim[] = [
    { kind: 'box', min: [0, 0, 0], max: [34, 4.4, 12], mat: cladding },
    { kind: 'box', min: [0, 0, -9], max: [10, 4.4, 0], mat: cladding },
    { kind: 'box', min: [3, 3.0, 12], max: [7, 3.25, 14.2], mat: solid([214, 216, 218]) },
    { kind: 'cyl', axis: 'y', c: [3.2, 14], r: 0.08, a0: 0, a1: 3, mat: metal(C.steel) },
    { kind: 'cyl', axis: 'y', c: [6.8, 14], r: 0.08, a0: 0, a1: 3, mat: metal(C.steel) },
  ];
  // Assembly point sign, facing south.
  out.push({
    kind: 'cyl',
    axis: 'y',
    c: [-6.2, 17.4],
    r: 0.04,
    a0: 0,
    a1: 2.05,
    mat: metal(C.steel),
  });
  out.push({
    kind: 'box',
    min: [-6.6, 2.0, 17.38],
    max: [-5.8, 2.8, 17.44],
    mat: panelMat(C.steel, 's', [-6.2, 2.4, 17.44], (u, v) => {
      if (Math.abs(u) > 0.39 || Math.abs(v) > 0.39) return null;
      if (Math.min(0.39 - Math.abs(u), 0.39 - Math.abs(v)) < 0.02) return C.white;
      // People in the centre, arrows from the corners.
      const person = (cx: number) =>
        Math.hypot(u - cx, v - 0.05) < 0.04 || (Math.abs(u - cx) < 0.035 && v < 0.0 && v > -0.12);
      const arrow = [-1, 1].some((sx) =>
        [-1, 1].some((sv) => Math.abs(u * sx - v * sv) < 0.02 && u * sx > 0.17 && u * sx < 0.32),
      );
      return person(-0.06) || person(0.06) || arrow ? C.white : C.green;
    }),
  });
  // Bench by the sign.
  out.push({ kind: 'box', min: [-8.4, 0.42, 18.4], max: [-7.0, 0.46, 18.85], mat: wood(C.oak) });
  out.push({ kind: 'box', min: [-8.3, 0, 18.45], max: [-8.2, 0.42, 18.8], mat: solid(C.charcoal) });
  out.push({ kind: 'box', min: [-7.2, 0, 18.45], max: [-7.1, 0.42, 18.8], mat: solid(C.charcoal) });
  // Trees.
  for (const [x, z, s] of [
    [-9, 11, 1.2],
    [-12, 25, 1.4],
    [-3, 32, 1.1],
    [40, 19, 1.3],
    [16, 35, 1.2],
    [-10, -4, 1.3],
    [44, 4, 1.2],
  ] as const) {
    out.push({
      kind: 'cyl',
      axis: 'y',
      c: [x, z],
      r: 0.16 * s,
      a0: 0,
      a1: 2.6 * s,
      mat: wood([96, 72, 52], 'z'),
    });
    out.push({ kind: 'sphere', c: [x, 3.6 * s, z], r: 1.7 * s, mat: leaves });
    out.push({ kind: 'sphere', c: [x + 0.7 * s, 4.4 * s, z - 0.4 * s], r: 1.2 * s, mat: leaves });
  }
  // Lamp posts in the parking lot.
  for (const x of [12, 26]) {
    out.push({ kind: 'cyl', axis: 'y', c: [x, 23], r: 0.07, a0: 0, a1: 6, mat: metal(C.charcoal) });
    out.push({
      kind: 'box',
      min: [x - 0.35, 5.9, 22.85],
      max: [x + 0.35, 6.05, 23.15],
      mat: solid(C.charcoal),
    });
  }
  // Parked cars.
  const car = (x: number, z: number, colour: RGB) => {
    out.push({
      kind: 'box',
      min: [x - 0.9, 0.3, z - 2.2],
      max: [x + 0.9, 0.95, z + 2.2],
      mat: metal(colour),
    });
    out.push({
      kind: 'box',
      min: [x - 0.78, 0.95, z - 1.0],
      max: [x + 0.78, 1.45, z + 1.2],
      mat: (p) => (p[1] > 1.02 && p[1] < 1.4 ? [40, 52, 64] : colour),
    });
    for (const sx of [-1, 1])
      for (const sz of [-1.35, 1.35])
        out.push({
          kind: 'cyl',
          axis: 'x',
          c: [0.32, z + sz],
          r: 0.32,
          a0: x + sx * 0.92 - 0.12,
          a1: x + sx * 0.92 + 0.12,
          mat: solid([28, 28, 30]),
        });
  };
  car(9.8, 19.2, [176, 30, 36]);
  car(15.2, 19.2, [200, 204, 208]);
  car(23.3, 19.2, [40, 60, 96]);
  car(18.0, 27.0, [70, 72, 76]);
  return out;
}

/** Where windows and doors meet the outside walls, drawn on the facade. */
function facadeItems(): { wall: Wall; plane: number; it: WallItem; door: boolean }[] {
  const out: { wall: Wall; plane: number; it: WallItem; door: boolean }[] = [];
  for (const r of Object.values(ROOMS))
    for (const it of r.items) {
      if (
        !it.glass &&
        !(
          it.paint &&
          DOORWAYS.some(
            (d) =>
              d.to === 'outside' &&
              d.from === r.id &&
              d.wall === it.wall &&
              d.at === it.at &&
              d.hw === it.hw &&
              d.hh === it.hh,
          )
        )
      )
        continue;
      const plane = wallPlane(r, it.wall);
      const [x, z] = offWall(it.wall, it.at, plane, -0.05);
      if (Object.values(ROOMS).some((o) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1)) continue;
      out.push({ wall: it.wall, plane, it, door: !it.glass });
    }
  return out;
}

export function world(): World {
  const items = facadeItems();
  return {
    rooms: Object.values(ROOMS),
    outside: outside(),
    facade(p, n) {
      for (const f of items) {
        const onPlane =
          f.wall === 'n' || f.wall === 's'
            ? Math.abs(p[2] - f.plane) < 1e-3 && Math.abs(n[2]) > 0.5
            : Math.abs(p[0] - f.plane) < 1e-3 && Math.abs(n[0]) > 0.5;
        if (!onPlane) continue;
        const along = f.wall === 'n' || f.wall === 's' ? p[0] : p[2];
        const u = along - f.it.at;
        const v = p[1] - f.it.y;
        if (Math.abs(u) > f.it.hw || Math.abs(v) > f.it.hh) continue;
        const frame = Math.min(f.it.hw - Math.abs(u), f.it.hh - Math.abs(v)) < 0.06;
        if (frame) return C.alu;
        if (f.door) return [120, 128, 136];
        // Glass: the sky reflected, darker towards the bottom.
        return mix(
          [60, 78, 96],
          [150, 176, 200],
          Math.max(0, Math.min(1, (v + f.it.hh) / (2 * f.it.hh))) * 0.8,
        );
      }
      return null;
    },
    ground(x, z) {
      const nearBuilding = x > -2 && x < 36 && z > -11 && z < 14 && !(x > 12 && z < -2);
      const walk =
        (x > 4 && x < 6 && z > 12 && z < 16) ||
        (z > 14 && z < 16 && x > -8 && x < 36) ||
        (x > 34 && x < 36 && z > 3 && z < 16);
      const g = fbm(x * 0.6, 0, z * 0.6);
      if (walk || nearBuilding) {
        const joint =
          Math.min(
            Math.abs(x / 1.5 - Math.round(x / 1.5)),
            Math.abs(z / 1.5 - Math.round(z / 1.5)),
          ) < 0.01;
        return joint ? [150, 148, 142] : scale([192, 190, 184], 0.94 + 0.08 * g);
      }
      if (x > 2 && x < 36 && z > 16 && z < 30) {
        // Asphalt with parking stall lines.
        const stall = (z > 16.6 && z < 21.6) || (z > 24.4 && z < 29.4);
        const lx = Math.abs(((x - 2) / 2.7) % 1);
        if (stall && Math.min(lx, 1 - lx) * 2.7 < 0.06) return [236, 236, 230];
        return scale([84, 86, 90], 0.9 + 0.16 * noise3(x * 4, 1, z * 4));
      }
      if (z > 34 && z < 41) {
        if (Math.abs(z - 37.5) < 0.08 && x % 6 < 3) return [226, 190, 60];
        return scale([78, 80, 84], 0.9 + 0.14 * noise3(x * 3, 2, z * 3));
      }
      return mix([86, 128, 62], [122, 156, 78], g);
    },
  };
}

// ------------------------------------------------------------------------- the tour

export interface SceneDef {
  id: string;
  room: RoomId | 'outside';
  camera: V3;
  name: [string, string];
  /** Where the view starts (yaw, degrees). */
  startYaw: number;
}

export const SCENES: SceneDef[] = [
  {
    id: 'reception',
    room: 'reception',
    camera: [5.2, EYE, 6.6],
    name: ['Reception', 'Réception'],
    startYaw: 0,
  },
  {
    id: 'boardroom',
    room: 'boardroom',
    camera: [7.8, EYE, -4.5],
    name: ['Boardroom', 'Salle du conseil'],
    startYaw: -90,
  },
  {
    id: 'corridor-west',
    room: 'corridor',
    camera: [13.6, EYE, 5.1],
    name: ['Corridor, west', 'Corridor, ouest'],
    startYaw: 90,
  },
  {
    id: 'corridor-east',
    room: 'corridor',
    camera: [27.0, EYE, 5.1],
    name: ['Corridor, east', 'Corridor, est'],
    startYaw: 90,
  },
  {
    id: 'office',
    room: 'office',
    camera: [17, EYE, 9.1],
    name: ['Open office', 'Bureau ouvert'],
    // Desks, extinguisher and first-aid kit, with the way back to the corridor.
    startYaw: -60,
  },
  {
    id: 'breakroom',
    room: 'breakroom',
    camera: [29.4, EYE, 8.4],
    name: ['Break room', 'Salle de pause'],
    startYaw: 90,
  },
  {
    id: 'shelter',
    room: 'shelter',
    camera: [22, EYE, 2.3],
    name: ['Shelter-in-place room', 'Salle de confinement'],
    startYaw: 0,
  },
  {
    id: 'mechanical',
    room: 'mechanical',
    camera: [30, EYE, 2.3],
    name: ['Mechanical room', 'Salle mécanique'],
    startYaw: 0,
  },
  {
    id: 'assembly',
    room: 'outside',
    camera: [-5, EYE, 19.5],
    name: ['Assembly point', 'Point de rassemblement'],
    // The assembly sign and the building behind it.
    startYaw: 5,
  },
];

export const sceneDef = (id: string) => {
  const s = SCENES.find((x) => x.id === id);
  if (!s) throw new Error(`No showcase scene ${id}`);
  return s;
};

/** The assembly point (sign post) and the outdoor ends of the two exits. */
export const ASSEMBLY: V3 = [-6.2, 2.4, 17.42];

export const roomRect = (id: RoomId) => {
  const r = ROOMS[id];
  return { x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 };
};
export const ROOM_IDS = Object.keys(ROOMS) as RoomId[];
export { ROOMS };
