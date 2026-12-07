/**
 * The showcase environment: a fictional building toured in nine scenes, with every key
 * feature of the Viewer on it: floor-arrow links, equipment signs (seen from every scene
 * that has them in sight), two exits with evacuation routes to the assembly point, a
 * shelter-in-place room, utility shut-offs, a first-responder layer, smoke conditions,
 * a drill alarm, the fire safety plan as a document, and a short training module.
 *
 * Nothing here is a real site. Every safety item is "confirmed" by a fixed note naming
 * the showcase, never a person, so nobody mistakes it for a verified plan.
 */
import {
  EnvironmentSchema,
  type Environment,
  type EnvironmentInput,
} from '@evactis-3dworkflow/schema';
import {
  ASSEMBLY,
  DOORWAYS,
  EQUIPMENT,
  EYE,
  POSTED_PLANS,
  ROOMS,
  SCENES,
  sceneDef,
  wallPlane,
  world,
  type EquipmentKind,
  type Placed,
} from './building.ts';
import { anglesFrom, tracer, type V3 } from './render.ts';

const T = (en: string, fr: string) => ({ en, fr });
type Input = Required<EnvironmentInput>;

export const SHOWCASE_CONFIRMATION = {
  by: 'Evactis showcase data (fictional building, not a real site)',
  at: '2026-12-03T09:00:00-05:00',
};

// ---------------------------------------------------------------------------- the plan

export const PX_PER_M = 40;
/** The site plan frame (building metres). */
export const FRAME = { xMin: -12, xMax: 40, zMin: -12, zMax: 24 };
export const PLAN_W = (FRAME.xMax - FRAME.xMin) * PX_PER_M;
export const PLAN_H = (FRAME.zMax - FRAME.zMin) * PX_PER_M;
export const plan = (x: number, z: number) => ({
  x: Math.round((x - FRAME.xMin) * PX_PER_M),
  y: Math.round((z - FRAME.zMin) * PX_PER_M),
});

// -------------------------------------------------------------------------- geometry

const cam = (sceneId: string) => sceneDef(sceneId).camera;
const at = (sceneId: string, p: V3) => anglesFrom(cam(sceneId), p);
/** Yaw/pitch of a floor point (x, z) from a scene. */
const floorAt = (sceneId: string, x: number, z: number) => at(sceneId, [x, 0, z]);

/**
 * Where a link's floor arrow lies: on the floor in front of a doorway, `back` metres
 * into the room the scene is in (at least 1.3 m from the camera), turned to point
 * through the doorway (a side door is not straight ahead of the reader).
 */
function beforeDoor(sceneId: string, doorwayId: string, back = 0.9) {
  const d = DOORWAYS.find((x) => x.id === doorwayId)!;
  const s = sceneDef(sceneId);
  const sideRoom = s.room === d.from ? d.from : d.to;
  const wall = s.room === d.from ? d.wall : ({ n: 's', s: 'n', e: 'w', w: 'e' } as const)[d.wall];
  const r = ROOMS[sideRoom as keyof typeof ROOMS];
  const plane = wallPlane(r, wall);
  let [x, z] = wall === 'n' || wall === 's' ? [d.at, plane] : [plane, d.at];
  const inward = { n: [0, 1], s: [0, -1], w: [1, 0], e: [-1, 0] }[wall];
  x += inward[0]! * back;
  z += inward[1]! * back;
  const c = s.camera;
  const dist = Math.hypot(x - c[0], z - c[2]);
  if (dist < 1.3) {
    const k = 1.3 / dist;
    x = c[0] + (x - c[0]) * k;
    z = c[2] + (z - c[2]) * k;
  }
  const where = floorAt(sceneId, x, z);
  // Through the doorway: against the wall's inward direction (yaw 0 = north = -z).
  const heading = (Math.atan2(-inward[0]!, inward[1]!) * 180) / Math.PI;
  const turn = Math.round((((heading - where.yaw + 540) % 360) + 360) % 360) - 180;
  return Math.abs(turn) < 4 ? where : { ...where, turn };
}

const tr = tracer(world());

/**
 * Scenes that have a point in sight within `maxM`: the ray from the camera reaches it
 * without anything in front, and ends in the point's own room (not on the other side
 * of the wall it hangs on).
 */
export function scenesSeeing(p: V3, roomId: string, maxM = 13): string[] {
  const roomIndex = Object.keys(ROOMS).indexOf(roomId) + 1;
  return SCENES.filter((s) => {
    const c = s.camera;
    const d: V3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    const dist = Math.hypot(...d);
    if (dist > maxM || dist < 0.3) return false;
    const hit = tr.trace(c, [d[0] / dist, d[1] / dist, d[2] / dist]);
    return hit.t >= dist - 0.3 && Math.floor(hit.id / 10000) === roomIndex;
  }).map((s) => s.id);
}

// -------------------------------------------------------------------------- equipment

// Emergency services see shut-offs and panels; "Complete" shows everything.
const FR = ['emergency-services', 'complete'];

export const equipmentTypes: Input['equipmentTypes'] = [
  {
    id: 'fire-alarm-panel',
    name: T('Fire alarm control panel', 'Panneau de contrôle d’alarme incendie'),
    category: 'fire',
    symbol: 'FACP',
  },
  {
    id: 'sprinkler-riser',
    name: T('Sprinkler riser and control valve', 'Colonne montante et vanne de gicleurs'),
    category: 'fire',
    symbol: 'SPR',
  },
  {
    id: 'electrical-shutoff',
    name: T('Main electrical shut-off', 'Coupure électrique principale'),
    category: 'utility',
    symbol: 'ELEC',
  },
  {
    id: 'gas-shutoff',
    name: T('Gas shut-off valve', 'Robinet d’arrêt du gaz'),
    category: 'utility',
    symbol: 'GAS',
  },
  {
    id: 'water-shutoff',
    name: T('Main water shut-off', 'Robinet d’arrêt principal de l’eau'),
    category: 'utility',
    symbol: 'H2O',
  },
  {
    id: 'shelter-in-place',
    name: T('Shelter-in-place room', 'Salle de confinement'),
    category: 'safe-condition',
    symbol: 'SIP',
  },
];

interface ItemText {
  tag?: string;
  label?: [string, string];
  description?: [string, string];
  audienceIds?: string[];
  inspected?: [string, string];
}

const TEXT: Record<string, ItemText> = {
  'aed-1': {
    tag: 'AED-1',
    description: [
      'Automated external defibrillator. Open the cabinet (an alarm sounds) and follow the voice prompts.',
      'Défibrillateur externe automatisé. Ouvrez l’armoire (une alarme retentit) et suivez les instructions vocales.',
    ],
    inspected: ['2026-11-02', '2026-12-02'],
  },
  'aed-2': {
    tag: 'AED-2',
    description: [
      'Automated external defibrillator, east corridor by the shelter-in-place room.',
      'Défibrillateur externe automatisé, corridor est, près de la salle de confinement.',
    ],
    inspected: ['2026-11-02', '2026-12-02'],
  },
  'fe-1': {
    tag: 'FE-1',
    description: [
      'ABC dry chemical, 5 lb. Pull, aim at the base, squeeze, sweep.',
      'Poudre ABC, 5 lb. Tirez, visez la base, pressez, balayez.',
    ],
    inspected: ['2026-11-15', '2026-12-15'],
  },
  'fe-2': {
    tag: 'FE-2',
    description: ['ABC dry chemical, 5 lb.', 'Poudre ABC, 5 lb.'],
    inspected: ['2026-11-15', '2026-12-15'],
  },
  'fe-3': {
    tag: 'FE-3',
    description: ['ABC dry chemical, 10 lb.', 'Poudre ABC, 10 lb.'],
    inspected: ['2026-11-15', '2026-12-15'],
  },
  'fe-4': {
    tag: 'FE-4',
    description: ['ABC dry chemical, 5 lb.', 'Poudre ABC, 5 lb.'],
    inspected: ['2026-11-15', '2026-12-15'],
  },
  'fe-5': {
    tag: 'FE-5',
    description: [
      'ABC dry chemical, 5 lb. For a grease fire on the range, turn off the gas and use the extinguisher only if it is safe.',
      'Poudre ABC, 5 lb. Pour un feu de graisse sur la cuisinière, coupez le gaz et n’utilisez l’extincteur que si c’est sans danger.',
    ],
    inspected: ['2026-11-15', '2026-12-15'],
  },
  'fe-6': {
    tag: 'FE-6',
    description: ['CO2, 10 lb, for electrical fires.', 'CO2, 10 lb, pour les feux électriques.'],
    inspected: ['2026-11-15', '2026-12-15'],
  },
  'pull-1': {
    tag: 'FA-1',
    description: [
      'Manual fire alarm pull station by the main entrance.',
      'Avertisseur manuel d’incendie près de l’entrée principale.',
    ],
  },
  'pull-2': {
    tag: 'FA-2',
    description: [
      'Manual fire alarm pull station by the east exit.',
      'Avertisseur manuel d’incendie près de la sortie est.',
    ],
  },
  'fak-1': { tag: 'FAK-1' },
  'fak-2': { tag: 'FAK-2' },
  'fak-3': {
    tag: 'FAK-3',
    description: [
      'First-aid kit for the shelter-in-place room.',
      'Trousse de premiers soins de la salle de confinement.',
    ],
  },
  'exit-main': { label: ['Main entrance (exit A)', 'Entrée principale (sortie A)'] },
  'exit-east': { label: ['East exit (exit B)', 'Sortie est (sortie B)'] },
  facp: {
    tag: 'FACP',
    description: [
      'Fire alarm control panel. Zone indicators, silence and reset (authorized personnel only).',
      'Panneau de contrôle d’alarme incendie. Voyants de zone, silence et réarmement (personnel autorisé seulement).',
    ],
    audienceIds: FR,
  },
  riser: {
    tag: 'SPR-1',
    description: [
      'Sprinkler riser and main control valve (supervised open). West wall of the mechanical room.',
      'Colonne montante et vanne principale des gicleurs (surveillée ouverte). Mur ouest de la salle mécanique.',
    ],
    audienceIds: FR,
  },
  'elec-main': {
    tag: 'ELEC-MAIN',
    description: [
      'Main electrical disconnect, 600 V. North wall of the mechanical room.',
      'Sectionneur électrique principal, 600 V. Mur nord de la salle mécanique.',
    ],
    audienceIds: FR,
  },
  'gas-main': {
    tag: 'GAS-MAIN',
    description: [
      'Main gas shut-off at the meter: turn the lever a quarter turn, across the pipe, to close. East wall of the mechanical room.',
      'Robinet principal de gaz au compteur : tournez la manette d’un quart de tour, en travers du tuyau, pour fermer. Mur est de la salle mécanique.',
    ],
  },
  'gas-range': {
    tag: 'GAS-2',
    description: [
      'Gas shut-off for the kitchen range, between the range and the fridge: lever across the pipe = closed.',
      'Robinet d’arrêt du gaz de la cuisinière, entre la cuisinière et le réfrigérateur : manette en travers du tuyau = fermé.',
    ],
  },
  'water-main': {
    tag: 'WATER-MAIN',
    description: [
      'Main water shut-off: turn the red handwheel clockwise to close. North wall of the mechanical room.',
      'Robinet principal d’eau : tournez le volant rouge dans le sens horaire pour fermer. Mur nord de la salle mécanique.',
    ],
  },
  'sip-room': {
    label: ['Shelter-in-place room', 'Salle de confinement'],
    description: [
      'Interior room with no windows, supplies, water, first aid and a phone. Use it when it is safer to stay inside than to leave.',
      'Pièce intérieure sans fenêtre, avec fournitures, eau, premiers soins et téléphone. À utiliser quand il est plus sûr de rester à l’intérieur que de sortir.',
    ],
  },
  'sip-sign': {
    label: ['Shelter-in-place room (door)', 'Salle de confinement (porte)'],
    description: [
      'Shelter-in-place room: severe weather, lockdown or an outside chemical release.',
      'Salle de confinement : intempéries graves, confinement barricadé ou fuite chimique à l’extérieur.',
    ],
  },
};

const TYPE_ID: Record<EquipmentKind, string> = {
  aed: 'aed',
  'fire-extinguisher': 'fire-extinguisher',
  'fire-alarm': 'fire-alarm',
  'first-aid': 'first-aid',
  exit: 'exit',
  'fire-alarm-panel': 'fire-alarm-panel',
  'sprinkler-riser': 'sprinkler-riser',
  'electrical-shutoff': 'electrical-shutoff',
  'gas-shutoff': 'gas-shutoff',
  'water-shutoff': 'water-shutoff',
  'shelter-in-place': 'shelter-in-place',
};

function equipmentItem(e: Placed): Input['equipment'][number] {
  const t = TEXT[e.id] ?? {};
  const own = SCENES.filter((s) => s.room === e.room).map((s) => s.id);
  // In every scene that has it in sight, its own room's scenes first.
  const sees = scenesSeeing(e.point, e.room);
  const seen = [...new Set([...own.filter((id) => sees.includes(id)), ...sees])];
  return {
    id: e.id,
    typeId: TYPE_ID[e.kind],
    ...(t.tag && { tag: t.tag }),
    ...(t.label && { label: T(...t.label) }),
    ...(t.description && { description: T(...t.description) }),
    floorId: 'g',
    planPosition: plan(e.point[0], e.point[2]),
    placements: seen.map((sceneId) => ({
      sceneId,
      position: { kind: 'spherical' as const, ...at(sceneId, e.point) },
    })),
    // Last inspection only: a fixed "next" date would show as overdue on the website a
    // month after publishing.
    ...(t.inspected && { lastInspection: t.inspected[0] }),
    ...(t.audienceIds && { audienceIds: t.audienceIds }),
    confirmed: SHOWCASE_CONFIRMATION,
  };
}

function equipment(): Input['equipment'] {
  return [
    ...EQUIPMENT.map(equipmentItem),
    {
      id: 'ap-1',
      typeId: 'assembly-point',
      label: T('Assembly point — west lawn', 'Point de rassemblement — pelouse ouest'),
      description: T(
        'Report to your floor warden and wait until everyone is accounted for.',
        'Présentez-vous au responsable d’étage et attendez que tout le monde soit compté.',
      ),
      floorId: 'g',
      planPosition: plan(ASSEMBLY[0], ASSEMBLY[2]),
      placements: [
        {
          sceneId: 'assembly',
          position: { kind: 'spherical' as const, ...at('assembly', ASSEMBLY) },
        },
      ],
      confirmed: SHOWCASE_CONFIRMATION,
    },
  ];
}

// ---------------------------------------------------------------------------- routes

const path = (...p: [number, number][]) => p.map(([x, z]) => plan(x, z));
const toward = (sceneId: string, x: number, z: number) => ({
  sceneId,
  heading: { yaw: floorAt(sceneId, x, z).yaw, pitch: -12 },
});
const OUTSIDE_TO_ASSEMBLY: [number, number][] = [
  [5, 12],
  [5, 15],
  [-6, 15],
  [-6, 17.2],
];

/**
 * The route's trail on the floor of a scene, from under the camera along `line` (building
 * metres, x and z) for as far as the floor stays in sight: it ends before the first
 * chevron that the Viewer would draw partly on a wall or furniture. Chevrons are laid as
 * the Viewer lays them (first 0.45 m from the feet, then every 0.75 m, 0.5 to 0.9 m
 * across).
 */
export function trailFor(sceneId: string, line: [number, number][]) {
  const c = cam(sceneId);
  const pts: [number, number][] = [[c[0], c[2]], ...line];
  const seen = (x: number, z: number) => {
    const d: V3 = [x - c[0], 0.02 - c[1], z - c[2]];
    const dist = Math.hypot(...d);
    return tr.trace(c, [d[0] / dist, d[1] / dist, d[2] / dist]).t >= dist - 0.08;
  };
  const kept: [number, number][] = [];
  let end: [number, number] | null = null;
  let next = 0.45;
  let walked = 0;
  outer: for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const fx = (bx - ax) / len;
    const fz = (bz - az) / len;
    while (next <= walked + len) {
      const t = (next - walked) / len;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      const size = Math.min(0.9, 0.5 + 0.04 * Math.hypot(x - c[0], z - c[2]));
      // Tip and both wing ends (u across, v along), as the Viewer draws a chevron.
      const corners: [number, number][] = [
        [0, 0.28],
        [-0.5, -0.5],
        [0.5, -0.5],
      ];
      const fits = corners.every(([u, v]) =>
        seen(x + (fx * v - fz * u) * size, z + (fz * v + fx * u) * size),
      );
      if (!fits) break outer;
      end = [x + fx * 0.05, z + fz * 0.05];
      next += 0.75;
    }
    if (next > walked + len) kept.push([bx, bz]);
    walked += len;
  }
  // Corners passed, then the end (just past the last chevron that fits).
  const points = [
    ...kept.filter((k) => end && walkedTo(pts, k) < walkedTo(pts, end)),
    ...(end ? [end] : []),
  ];
  return { sceneId, points: points.map(([x, z]) => floorAt(sceneId, x, z)) };
}

/** Distance along a polyline to a point on it (its first segment that passes within 1 cm). */
function walkedTo(pts: [number, number][], p: [number, number]): number {
  let walked = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i]!;
    const [bx, bz] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const t = ((p[0] - ax) * (bx - ax) + (p[1] - az) * (bz - az)) / (len * len);
    const q = [ax + (bx - ax) * t, az + (bz - az) * t];
    if (t >= -1e-6 && t <= 1 + 1e-6 && Math.hypot(q[0]! - p[0], q[1]! - p[1]) < 0.01)
      return walked + t * len;
    walked += len;
  }
  return Infinity;
}

/** Outside: to the assembly point sign, stopping a little short of its post. */
const assemblyTrail = () => {
  const c = cam('assembly');
  const dx = ASSEMBLY[0] - c[0];
  const dz = ASSEMBLY[2] - c[2];
  const k = Math.max(0, 1 - 0.6 / Math.hypot(dx, dz));
  return trailFor('assembly', [[c[0] + dx * k, c[2] + dz * k]]);
};

export function routes(): Input['routes'] {
  // Each exit serves the half of the building nearest to it; the other is the alternative.
  // Starts only where a route passes (as Studio suggests them): a start counts as passing
  // through, so starts everywhere would make the Viewer pick the shorter route, not the
  // nearer exit.
  const toAssembly = {
    sceneId: 'assembly',
    heading: { yaw: at('assembly', ASSEMBLY).yaw, pitch: -6 },
  };
  return [
    {
      id: 'route-main',
      name: T('Main entrance (exit A)', 'Entrée principale (sortie A)'),
      priority: 'primary',
      segments: [
        {
          floorId: 'g',
          points: path([20, 5.1], [10, 5.1], [6.8, 7.4], [5, 10.4], ...OUTSIDE_TO_ASSEMBLY),
        },
        { floorId: 'g', points: path([7.8, -4.5], [8.5, -1.2], [8.5, 1], [6.2, 8.2]) },
        { floorId: 'g', points: path([17, 9.1], [16, 7.2], [16, 5.1]) },
      ],
      sceneSequence: ['office', 'corridor-west', 'reception', 'assembly'],
      starts: [
        toward('reception', 5, 12),
        toward('boardroom', 8.5, 0),
        toward('corridor-west', 10, 5.1),
        toward('office', 16, 6.2),
        toAssembly,
      ],
      // The way out drawn on the floor of each scene, along the route line.
      trails: [
        trailFor('reception', [
          [5, 10.4],
          [5, 15],
        ]),
        trailFor('boardroom', [
          [8.5, -1.2],
          [8.5, 1],
          [6.2, 8.2],
        ]),
        trailFor('corridor-west', [
          [10, 5.1],
          [6.8, 7.4],
          [5, 10.4],
          [5, 15],
        ]),
        trailFor('office', [
          [16, 7.2],
          [16, 5.1],
          [10, 5.1],
          [6.8, 7.4],
        ]),
        assemblyTrail(),
      ],
      assemblyPointId: 'ap-1',
      confirmed: SHOWCASE_CONFIRMATION,
    },
    {
      id: 'route-east',
      name: T('East exit (exit B)', 'Sortie est (sortie B)'),
      priority: 'primary',
      segments: [
        {
          floorId: 'g',
          points: path(
            [20, 5.1],
            [34, 5.1],
            [35.2, 5.1],
            [35.2, 15],
            [5, 15],
            [-6, 15],
            [-6, 17.2],
          ),
        },
        { floorId: 'g', points: path([22, 2.3], [22, 5.1]) },
        { floorId: 'g', points: path([29.4, 8.4], [28, 6.6], [28, 5.1]) },
        { floorId: 'g', points: path([30, 2.3], [31, 3.4], [31, 5.1]) },
      ],
      sceneSequence: ['breakroom', 'corridor-east', 'assembly'],
      starts: [
        toward('corridor-east', 34, 5.1),
        toward('breakroom', 28, 6.2),
        toward('shelter', 22, 4),
        toward('mechanical', 31, 4),
        toAssembly,
      ],
      trails: [
        trailFor('corridor-east', [
          [34, 5.1],
          [35.2, 5.1],
          [35.2, 15],
        ]),
        trailFor('breakroom', [
          [28, 6.6],
          [28, 5.1],
          [34, 5.1],
          [35.2, 5.1],
        ]),
        trailFor('shelter', [
          [22, 5.1],
          [34, 5.1],
        ]),
        trailFor('mechanical', [
          [31, 3.4],
          [31, 5.1],
          [34, 5.1],
        ]),
        assemblyTrail(),
      ],
      assemblyPointId: 'ap-1',
      confirmed: SHOWCASE_CONFIRMATION,
    },
  ];
}

// ------------------------------------------------------------------------- hotspots

type Hotspot = Input['hotspots'][number];

const link = (
  id: string,
  sceneId: string,
  to: string,
  { turn, ...where }: { yaw: number; pitch: number; turn?: number },
  title: [string, string],
  kind: 'walk' | 'fade' = 'walk',
): Hotspot => ({
  id,
  sceneId,
  title: T(...title),
  position: { kind: 'spherical' as const, ...where },
  appearance: { kind: 'floor-arrow' as const, ...(turn !== undefined && { turn }) },
  actions: [{ type: 'goToScene' as const, sceneId: to, transition: { kind, durationMs: 700 } }],
});

const popup = (
  id: string,
  sceneId: string,
  where: { yaw: number; pitch: number },
  title: [string, string],
  body: [string, string],
  extra: Partial<Hotspot> = {},
): Hotspot => ({
  id,
  sceneId,
  title: T(...title),
  position: { kind: 'spherical' as const, ...where },
  appearance: { kind: 'marker' as const, marker: 'info' as const },
  actions: [
    {
      type: 'openPopup' as const,
      title: T(...title),
      content: { kind: 'text' as const, body: T(...body) },
    },
  ],
  ...extra,
});

/** Just to the side of a point on a wall (for a button next to something). */
const beside = (sceneId: string, p: V3, dyaw: number, dpitch = 0) => {
  const a = at(sceneId, p);
  return {
    yaw: Math.round((a.yaw + dyaw) * 100) / 100,
    pitch: Math.round((a.pitch + dpitch) * 100) / 100,
  };
};

const SHELTER_TEXT: [string, string] = [
  'Shelter in place when it is safer inside than out: a tornado or severe-weather warning, a lockdown, or a chemical release outside.\n\n1. Come here when told to shelter in place (or when the warning sounds).\n2. Close the door; stay away from windows.\n3. Use the phone by the door to report who is here.\n4. Wait for the all-clear from the floor warden or emergency services.\n\nSupplies: water, first-aid kit, flashlights, a weather radio.',
  'Restez à l’intérieur quand c’est plus sûr que de sortir : alerte de tornade ou d’intempéries, confinement barricadé ou fuite chimique à l’extérieur.\n\n1. Venez ici quand on vous demande de vous confiner (ou au signal d’alerte).\n2. Fermez la porte; restez loin des fenêtres.\n3. Utilisez le téléphone près de la porte pour signaler qui est présent.\n4. Attendez la fin de l’alerte du responsable d’étage ou des services d’urgence.\n\nFournitures : eau, trousse de premiers soins, lampes de poche, radio météo.',
];

function hotspots(): Input['hotspots'] {
  const pull = EQUIPMENT.find((e) => e.id === 'pull-1')!.point;
  return [
    // Walking around.
    link(
      'reception-to-corridor',
      'reception',
      'corridor-west',
      beforeDoor('reception', 'reception-corridor', 1.4),
      ['To the corridor', 'Vers le corridor'],
    ),
    link(
      'reception-to-boardroom',
      'reception',
      'boardroom',
      beforeDoor('reception', 'reception-boardroom'),
      ['Boardroom', 'Salle du conseil'],
    ),
    link(
      'reception-to-assembly',
      'reception',
      'assembly',
      beforeDoor('reception', 'main-entrance', 1.2),
      ['Main entrance to the assembly point', 'Entrée principale vers le point de rassemblement'],
      'fade',
    ),
    link(
      'boardroom-to-reception',
      'boardroom',
      'reception',
      beforeDoor('boardroom', 'reception-boardroom'),
      ['Back to reception', 'Retour à la réception'],
    ),
    link(
      'corridor-west-to-reception',
      'corridor-west',
      'reception',
      floorAt('corridor-west', 11.0, 5.1),
      ['Reception', 'Réception'],
    ),
    link(
      'corridor-west-to-office',
      'corridor-west',
      'office',
      beforeDoor('corridor-west', 'corridor-office', 0.7),
      ['Open office', 'Bureau ouvert'],
    ),
    link(
      'corridor-west-to-east',
      'corridor-west',
      'corridor-east',
      floorAt('corridor-west', 17.2, 5.1),
      ['Along the corridor', 'Le long du corridor'],
    ),
    link(
      'corridor-east-to-west',
      'corridor-east',
      'corridor-west',
      floorAt('corridor-east', 23.6, 5.1),
      ['Back along the corridor', 'Retour le long du corridor'],
    ),
    link(
      'corridor-east-to-shelter',
      'corridor-east',
      'shelter',
      beforeDoor('corridor-east', 'corridor-shelter', 0.7),
      ['Shelter-in-place room', 'Salle de confinement'],
    ),
    link(
      'corridor-east-to-breakroom',
      'corridor-east',
      'breakroom',
      beforeDoor('corridor-east', 'corridor-breakroom', 0.7),
      ['Break room', 'Salle de pause'],
    ),
    link(
      'corridor-east-to-mechanical',
      'corridor-east',
      'mechanical',
      beforeDoor('corridor-east', 'corridor-mechanical', 0.7),
      ['Mechanical room', 'Salle mécanique'],
    ),
    link(
      'corridor-east-to-assembly',
      'corridor-east',
      'assembly',
      beforeDoor('corridor-east', 'east-exit', 1.2),
      ['East exit to the assembly point', 'Sortie est vers le point de rassemblement'],
      'fade',
    ),
    link('office-to-corridor', 'office', 'corridor-west', beforeDoor('office', 'corridor-office'), [
      'Back to the corridor',
      'Retour au corridor',
    ]),
    link(
      'breakroom-to-corridor',
      'breakroom',
      'corridor-east',
      beforeDoor('breakroom', 'corridor-breakroom'),
      ['Back to the corridor', 'Retour au corridor'],
    ),
    link(
      'shelter-to-corridor',
      'shelter',
      'corridor-east',
      beforeDoor('shelter', 'corridor-shelter'),
      ['Back to the corridor', 'Retour au corridor'],
    ),
    link(
      'mechanical-to-corridor',
      'mechanical',
      'corridor-east',
      beforeDoor('mechanical', 'corridor-mechanical'),
      ['Back to the corridor', 'Retour au corridor'],
    ),
    {
      ...link(
        'assembly-to-reception',
        'assembly',
        'reception',
        floorAt('assembly', 0, 15),
        ['Back inside', 'Retour à l’intérieur'],
        'fade',
      ),
      appearance: { kind: 'label' as const, text: T('Back inside', 'Retour à l’intérieur') },
    },
    // Welcome, and what this is.
    popup(
      'welcome',
      'reception',
      { yaw: -14, pitch: 4 },
      ['Welcome to the showcase', 'Bienvenue dans la vitrine'],
      [
        'This is a fictional building, made to show what EVACTIS 3DWORKFLOW delivers. It runs entirely in your browser, with nothing sent anywhere.\n\nDrag to look around. Select the arrows on the floor to walk. Select a safety sign to see the equipment, its tag and inspection dates. Try the evacuation route button, the floor plan, and Menu → Audience → Emergency services.',
        'Ce bâtiment est fictif : il montre ce que livre EVACTIS 3DWORKFLOW. Tout fonctionne dans votre navigateur, sans rien transmettre.\n\nFaites glisser pour regarder autour. Sélectionnez les flèches au sol pour vous déplacer. Sélectionnez un panneau de sécurité pour voir l’équipement, son numéro et ses dates d’inspection. Essayez le bouton d’itinéraire d’évacuation, le plan d’étage et Menu → Public → Services d’urgence.',
      ],
    ),
    // The full fire safety plan, from the posted plan in reception and the corridor.
    {
      id: 'fire-safety-plan',
      sceneId: 'reception',
      title: T('Fire safety plan (PDF)', 'Plan de sécurité incendie (PDF)'),
      position: {
        kind: 'spherical' as const,
        ...beside('reception', POSTED_PLANS.reception.point, 0, 9),
      },
      appearance: { kind: 'button' as const, icon: 'checklist' as const },
      actions: [{ type: 'openDocument' as const, documentId: 'fire-safety-plan' }],
    },
    {
      id: 'fire-safety-plan-corridor',
      sceneId: 'corridor-east',
      title: T('Fire safety plan (PDF)', 'Plan de sécurité incendie (PDF)'),
      position: {
        kind: 'spherical' as const,
        ...beside('corridor-east', POSTED_PLANS.corridor.point, 0, 12),
      },
      appearance: { kind: 'button' as const, icon: 'checklist' as const },
      actions: [{ type: 'openDocument' as const, documentId: 'fire-safety-plan' }],
    },
    // Shelter in place: what it is, in the room and at its door.
    popup(
      'shelter-procedure',
      'shelter',
      at('shelter', [24.6, 1.22, 0.01]),
      ['How to shelter in place', 'Comment se confiner'],
      SHELTER_TEXT,
    ),
    // The drill alarm by the pull station.
    {
      id: 'alarm-on',
      sceneId: 'reception',
      title: T('Sound the alarm (drill)', 'Déclencher l’alarme (exercice)'),
      position: { kind: 'spherical' as const, ...beside('reception', pull, -12, 6) },
      appearance: { kind: 'button' as const, icon: 'sound-on' as const },
      condition: { variable: 'alarmOn', op: 'eq' as const, value: false },
      actions: [
        { type: 'playAudio' as const, audioId: 'alarm' },
        { type: 'setVariable' as const, variable: 'alarmOn', op: 'set' as const, value: true },
      ],
    },
    {
      id: 'alarm-off',
      sceneId: 'reception',
      title: T('Silence the alarm', 'Arrêter l’alarme'),
      position: { kind: 'spherical' as const, ...beside('reception', pull, -12, 6) },
      appearance: { kind: 'button' as const, icon: 'sound-off' as const },
      condition: { variable: 'alarmOn', op: 'eq' as const, value: true },
      actions: [
        { type: 'stopAudio' as const, audioId: 'alarm' },
        { type: 'setVariable' as const, variable: 'alarmOn', op: 'set' as const, value: false },
      ],
    },
    // For first responders: the utilities at a glance.
    popup(
      'utilities',
      'mechanical',
      { yaw: at('mechanical', [30.6, 2.4, 0]).yaw, pitch: 18 },
      ['Utilities', 'Services publics'],
      [
        'Water main: north wall, red handwheel (clockwise to close).\nGas main: east wall at the meter, yellow lever (a quarter turn to close).\nElectrical main: north wall, the left-hand disconnect.\nSprinkler riser: west wall.',
        'Entrée d’eau : mur nord, volant rouge (sens horaire pour fermer).\nEntrée de gaz : mur est au compteur, manette jaune (un quart de tour pour fermer).\nÉlectricité : mur nord, le sectionneur de gauche.\nColonne de gicleurs : mur ouest.',
      ],
      { audienceIds: FR },
    ),
  ];
}

// --------------------------------------------------------------------------- training

const modules: Input['modules'] = [
  {
    id: 'orientation',
    title: T('New staff safety orientation', 'Orientation sécurité des nouveaux employés'),
    description: T(
      'Find the equipment that matters on your first day, and both ways out.',
      'Repérez l’équipement important dès votre premier jour, et les deux sorties.',
    ),
    startSceneId: 'reception',
    // A staff orientation: offered to staff and contractors, and in the complete view.
    audienceIds: ['staff-contractors', 'complete'],
    steps: [
      {
        id: 'find-aed',
        kind: 'find-item',
        targetId: 'aed-1',
        instruction: T(
          'Someone collapses in reception. Find the nearest AED and select its sign.',
          'Une personne s’effondre à la réception. Trouvez le DEA le plus proche et sélectionnez son panneau.',
        ),
        hint: T(
          'Look on the west wall, beside the window.',
          'Regardez sur le mur ouest, près de la fenêtre.',
        ),
        points: 2,
      },
      {
        id: 'to-breakroom',
        kind: 'navigate',
        sceneId: 'breakroom',
        instruction: T(
          'Walk to the break room at the east end of the corridor.',
          'Rendez-vous à la salle de pause, au bout est du corridor.',
        ),
      },
      {
        id: 'find-gas',
        kind: 'find-item',
        targetId: 'gas-range',
        instruction: T(
          'A pot catches fire on the range. Find the gas shut-off for the range.',
          'Une casserole prend feu sur la cuisinière. Trouvez le robinet d’arrêt du gaz de la cuisinière.',
        ),
        hint: T(
          'Between the range and the fridge, under the yellow sign.',
          'Entre la cuisinière et le réfrigérateur, sous le panneau jaune.',
        ),
        points: 2,
      },
      {
        id: 'exit',
        kind: 'reach-exit',
        instruction: T(
          'The alarm sounds. Leave by your nearest exit and go to the assembly point.',
          'L’alarme retentit. Sortez par la sortie la plus proche et rendez-vous au point de rassemblement.',
        ),
        hint: T(
          'From the break room, the east exit is at the end of the corridor.',
          'De la salle de pause, la sortie est se trouve au bout du corridor.',
        ),
        points: 2,
      },
      {
        id: 'shelter',
        kind: 'question',
        question: {
          prompt: T(
            'A tornado warning is issued while you are at your desk. Where do you go?',
            'Une alerte de tornade est émise pendant que vous êtes à votre bureau. Où allez-vous?',
          ),
          choices: [
            {
              id: 'sip',
              label: T('The shelter-in-place room', 'La salle de confinement'),
              correct: true,
            },
            {
              id: 'assembly',
              label: T('The assembly point outside', 'Le point de rassemblement à l’extérieur'),
            },
            {
              id: 'office',
              label: T('Stay by the office windows', 'Rester près des fenêtres du bureau'),
            },
          ],
          feedbackCorrect: T(
            'Yes: an interior room with no windows. Go there and wait for the all-clear.',
            'Oui : une pièce intérieure sans fenêtre. Allez-y et attendez la fin de l’alerte.',
          ),
          feedbackIncorrect: T(
            'In severe weather, stay inside, away from windows: go to the shelter-in-place room.',
            'Par intempéries graves, restez à l’intérieur, loin des fenêtres : allez à la salle de confinement.',
          ),
        },
      },
    ],
    checklist: [
      {
        id: 'aed',
        label: T('I know where both AEDs are', 'Je sais où sont les deux DEA'),
        stepId: 'find-aed',
      },
      {
        id: 'exits',
        label: T(
          'I know both exits and the assembly point',
          'Je connais les deux sorties et le point de rassemblement',
        ),
        stepId: 'exit',
      },
      {
        id: 'sip',
        label: T('I know when and where to shelter in place', 'Je sais quand et où me confiner'),
        stepId: 'shelter',
      },
    ],
  },
];

// ------------------------------------------------------------------------ environment

export interface ShowcaseOptions {
  /** Cube-face sizes of the tile levels (the website gets 512, 1024 and 2048). */
  levels?: number[];
}

const INDOOR = SCENES.filter((s) => s.room !== 'outside').map((s) => s.id);

export function showcaseEnvironmentInput(options: ShowcaseOptions = {}): EnvironmentInput {
  const levels = options.levels ?? [512, 1024, 2048];
  return {
    schemaVersion: 1,
    id: 'evactis-showcase',
    title: T('Evactis showcase facility', 'Établissement vitrine Evactis'),
    facility: {
      name: T('Evactis showcase facility (fictional)', 'Établissement vitrine Evactis (fictif)'),
      client: 'Evactis',
      address: 'Fictional building, not a real site',
    },
    createdAt: '2026-12-03T09:00:00-05:00',
    updatedAt: '2026-12-03T09:00:00-05:00',
    buildings: [
      {
        id: 'main',
        name: T('Showcase building', 'Bâtiment vitrine'),
        floors: [
          {
            id: 'g',
            name: T('Ground floor', 'Rez-de-chaussée'),
            level: 0,
            plan: {
              image: 'plans/ground.png',
              widthPx: PLAN_W,
              heightPx: PLAN_H,
              pixelsPerMetre: PX_PER_M,
              northDeg: 0,
            },
          },
        ],
      },
    ],
    scenes: SCENES.map((s) => ({
      id: s.id,
      name: T(...s.name),
      media: {
        type: 'equirect' as const,
        source: `media/${s.id}/preview.jpg`,
        preview: `media/${s.id}/preview.jpg`,
        tiles: {
          basePath: `media/${s.id}/tiles`,
          tileSize: 512,
          levels: levels.map((size) => ({ size })),
          format: 'jpg' as const,
        },
      },
      floorId: 'g',
      planPosition: plan(s.camera[0], s.camera[2]),
      northOffsetDeg: 0,
      initialView: { yaw: s.startYaw, pitch: -4, fov: 90 },
    })),
    initialSceneId: 'reception',
    hotspots: hotspots(),
    variables: [{ id: 'alarmOn', kind: 'boolean', initial: false }],
    liveLayers: [
      {
        id: 'conditions',
        name: T('Conditions', 'Conditions'),
        kind: 'smoke' as const,
        states: [
          { id: 'normal', name: T('Normal', 'Normales') },
          { id: 'smoke', name: T('Smoke', 'Fumée') },
        ],
        defaultStateId: 'normal',
        overrides: INDOOR.map((sceneId) => ({
          sceneId,
          stateId: 'smoke',
          lighting: { exposure: -0.6, visibilityM: 3, fogColor: '#6f6c66' },
        })),
      },
    ],
    audio: [
      {
        id: 'alarm',
        name: T('Fire alarm', 'Alarme incendie'),
        kind: 'spatial' as const,
        source: 'media/audio/alarm.wav',
        sceneIds: ['reception'],
        position: at('reception', EQUIPMENT.find((e) => e.id === 'pull-1')!.point),
        loop: true,
        volume: 0.8,
      },
    ],
    documents: [
      {
        id: 'fire-safety-plan',
        title: T('Fire safety plan', 'Plan de sécurité incendie'),
        source: 'docs/fire-safety-plan.pdf',
      },
    ],
    modules,
    equipmentTypes,
    equipment: equipment(),
    zones: Object.values(ROOMS).map((r) => ({
      id: `zone-${r.id}`,
      name:
        r.id === 'corridor'
          ? T('Corridor', 'Corridor')
          : T(...SCENES.find((s) => s.room === r.id)!.name),
      kind: 'department' as const,
      floorId: 'g',
      polygon: [plan(r.x0, r.z0), plan(r.x1, r.z0), plan(r.x1, r.z1), plan(r.x0, r.z1)],
    })),
    routes: routes(),
    postings: [
      {
        id: 'post-reception',
        name: T('Reception, east wall', 'Réception, mur est'),
        floorId: 'g',
        planPosition: plan(POSTED_PLANS.reception.point[0], POSTED_PLANS.reception.point[2]),
        facingDeg: POSTED_PLANS.reception.facingDeg,
        sceneId: 'reception',
      },
      {
        id: 'post-corridor',
        name: T('Corridor, by the break room', 'Corridor, près de la salle de pause'),
        floorId: 'g',
        planPosition: plan(POSTED_PLANS.corridor.point[0], POSTED_PLANS.corridor.point[2]),
        facingDeg: POSTED_PLANS.corridor.facingDeg,
        sceneId: 'corridor-east',
      },
    ],
    audiences: [
      { id: 'general', name: T('General', 'Grand public') },
      { id: 'staff-contractors', name: T('Staff & contractors', 'Personnel et entrepreneurs') },
      { id: 'emergency-services', name: T('Emergency services', 'Services d’urgence') },
      { id: 'complete', name: T('Complete', 'Vue complète') },
    ],
    settings: {
      defaultAudienceId: 'staff-contractors',
      // The kit's 96 px signs read large on a full-HD screen; 65 % (~62 px) keeps them
      // legible without covering the room (Evactis, 2026-12-03).
      hotspotSize: { links: 1, information: 1, equipment: 0.65 },
    },
  };
}

/** Validated showcase environment. */
export function showcaseEnvironment(options: ShowcaseOptions = {}): Environment {
  return EnvironmentSchema.parse(showcaseEnvironmentInput(options));
}

export { EYE };
