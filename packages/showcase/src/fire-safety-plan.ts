/**
 * The showcase's fire safety plan (PDF, English then French): building information,
 * the floor plan with equipment, exits and routes, and the procedures. A sample for a
 * fictional building, marked as such on every page, made with pdf-lib and the brand's
 * static Inter, like the Viewer's other local documents.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import {
  clip,
  endPath,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB as PdfRGB,
} from 'pdf-lib';
import type { Environment } from '@evactis-3dworkflow/schema';

const fonts = resolve(dirname(fileURLToPath(import.meta.url)), '../../brand/fonts/print');
const c = (r: number, g: number, b: number) => rgb(r / 255, g / 255, b / 255);
const NAVY = c(10, 47, 91);
const GREEN = c(0, 132, 61);
const BRAND_GREEN = c(113, 176, 67);
const RED = c(200, 16, 46);
const YELLOW = c(242, 194, 48);
const BLUE = c(0, 96, 168);
const INK = c(26, 26, 26);
const MUTED = c(90, 94, 100);

type Lang = 'en' | 'fr';
type Section = [string, string[]];

const TEXT = {
  en: {
    title: 'FIRE SAFETY PLAN',
    facility: 'Evactis showcase facility',
    sample:
      'SAMPLE — fictional building for demonstration. Not a real site; do not use for any real building.',
    verify: (d: string) =>
      `Verify on site. Prepared ${d}. Review this plan every year and after any change to the building.`,
    page: (n: number, of: number) => `Page ${n} of ${of}`,
    info: [
      [
        'Building',
        [
          'Single storey, L-shaped, about 500 m² (5,400 sq ft). Office occupancy (business).',
          'Rooms: reception, boardroom, open office, break room, shelter-in-place room, mechanical room, storage.',
          'Exits: main entrance (exit A, south) and east exit (exit B, end of the corridor). Assembly point: west lawn.',
        ],
      ],
      [
        'Fire protection',
        [
          'Fire alarm: control panel at the main entrance; pull stations at both exits.',
          'Sprinklers throughout; riser and main control valve in the mechanical room (west wall).',
          'Six portable extinguishers, two AEDs, three first-aid kits, emergency lighting and exit signs.',
        ],
      ],
      [
        'Utility shut-offs',
        [
          'Water main: mechanical room, north wall (red handwheel, clockwise to close).',
          'Gas main: mechanical room, east wall at the meter (yellow lever, a quarter turn).',
          'Kitchen range gas: break room, between the range and the fridge.',
          'Electrical main: mechanical room, north wall (authorized personnel and responders).',
        ],
      ],
      [
        'Emergency contacts',
        [
          'Fire, police, ambulance: 911.',
          'Building manager: 555-0100 (fictional). Chief fire warden: 555-0101 (fictional).',
          'Keep this list current; post it beside each evacuation plan.',
        ],
      ],
    ] as Section[],
    planTitle: 'FLOOR PLAN — GROUND FLOOR',
    legend: {
      exit: 'Exit',
      aed: 'AED',
      ext: 'Extinguisher',
      pull: 'Fire alarm pull station',
      fak: 'First-aid kit',
      gas: 'Gas shut-off',
      water: 'Water shut-off',
      elec: 'Electrical main',
      spr: 'Sprinkler riser',
      facp: 'Fire alarm panel',
      sip: 'Shelter-in-place room',
      ap: 'Assembly point',
      primary: 'Evacuation route',
    },
    procTitle: 'PROCEDURES',
    procedures: [
      [
        'If you discover a fire',
        [
          'Leave the area and close the door behind you.',
          'Pull the nearest fire alarm (by either exit) and call 911.',
          'Use an extinguisher only if the fire is small and you have a clear way out.',
          'Leave by the nearest exit and go to the assembly point.',
        ],
      ],
      [
        'When the alarm sounds',
        [
          'Stop work. Leave by the nearest exit; if blocked, use the other.',
          'Close doors behind you. Do not stop for belongings.',
          'Report to your warden at the assembly point; do not re-enter until told.',
        ],
      ],
      [
        'People who need help',
        [
          'Wardens know who may need help and assign a buddy.',
          'If someone cannot leave, help them to a safe spot by an exit and tell responders where they are.',
        ],
      ],
      [
        'Shelter in place',
        [
          'For severe weather, a lockdown or a chemical release outside.',
          'Go to the shelter-in-place room (corridor, north side). Close the door; stay away from windows.',
          'Report who is there by the phone at the door; wait for the all-clear.',
        ],
      ],
      [
        'Medical emergency',
        [
          'Call 911. Send someone for the nearest AED (reception west wall, or the corridor by the shelter room).',
          'Start CPR if trained; follow the AED voice prompts.',
        ],
      ],
      [
        'Gas leak or flood',
        [
          'Gas smell: do not use switches or phones nearby; leave and call 911 from outside. Close the gas only if it is safe.',
          'Flood: close the water main in the mechanical room.',
        ],
      ],
    ] as Section[],
  },
  fr: {
    title: 'PLAN DE SÉCURITÉ INCENDIE',
    facility: 'Établissement vitrine Evactis',
    sample:
      'EXEMPLE — bâtiment fictif pour démonstration. Pas un site réel; ne pas utiliser pour un bâtiment réel.',
    verify: (d: string) =>
      `À vérifier sur place. Préparé le ${d}. Revoir ce plan chaque année et après toute modification du bâtiment.`,
    page: (n: number, of: number) => `Page ${n} de ${of}`,
    info: [
      [
        'Bâtiment',
        [
          'Un étage, en L, environ 500 m². Usage : bureaux (affaires).',
          'Pièces : réception, salle du conseil, bureau ouvert, salle de pause, salle de confinement, salle mécanique, rangement.',
          'Sorties : entrée principale (sortie A, sud) et sortie est (sortie B, au bout du corridor). Point de rassemblement : pelouse ouest.',
        ],
      ],
      [
        'Protection incendie',
        [
          'Alarme : panneau de contrôle à l’entrée principale; avertisseurs manuels aux deux sorties.',
          'Gicleurs partout; colonne montante et vanne principale dans la salle mécanique (mur ouest).',
          'Six extincteurs portatifs, deux DEA, trois trousses de premiers soins, éclairage de secours et enseignes de sortie.',
        ],
      ],
      [
        'Coupure des services',
        [
          'Entrée d’eau : salle mécanique, mur nord (volant rouge, sens horaire pour fermer).',
          'Entrée de gaz : salle mécanique, mur est au compteur (manette jaune, un quart de tour).',
          'Gaz de la cuisinière : salle de pause, entre la cuisinière et le réfrigérateur.',
          'Électricité : salle mécanique, mur nord (personnel autorisé et intervenants).',
        ],
      ],
      [
        'Contacts d’urgence',
        [
          'Incendie, police, ambulance : 911.',
          'Gestionnaire du bâtiment : 555-0100 (fictif). Chef des responsables d’étage : 555-0101 (fictif).',
          'Tenez cette liste à jour; affichez-la près de chaque plan d’évacuation.',
        ],
      ],
    ] as Section[],
    planTitle: 'PLAN — REZ-DE-CHAUSSÉE',
    legend: {
      exit: 'Sortie',
      aed: 'DEA',
      ext: 'Extincteur',
      pull: 'Avertisseur manuel',
      fak: 'Trousse de premiers soins',
      gas: 'Robinet de gaz',
      water: 'Robinet d’eau',
      elec: 'Électricité',
      spr: 'Colonne de gicleurs',
      facp: 'Panneau d’alarme',
      sip: 'Salle de confinement',
      ap: 'Point de rassemblement',
      primary: 'Itinéraire d’évacuation',
    },
    procTitle: 'PROCÉDURES',
    procedures: [
      [
        'Si vous découvrez un incendie',
        [
          'Quittez la zone et fermez la porte derrière vous.',
          'Actionnez l’avertisseur le plus proche (près de chaque sortie) et composez le 911.',
          'N’utilisez un extincteur que si le feu est petit et que votre sortie est dégagée.',
          'Sortez par la sortie la plus proche et rendez-vous au point de rassemblement.',
        ],
      ],
      [
        'Quand l’alarme retentit',
        [
          'Arrêtez le travail. Sortez par la sortie la plus proche; si elle est bloquée, prenez l’autre.',
          'Fermez les portes derrière vous. Ne vous arrêtez pas pour vos effets.',
          'Présentez-vous à votre responsable au point de rassemblement; ne rentrez pas avant d’y être autorisé.',
        ],
      ],
      [
        'Personnes ayant besoin d’aide',
        [
          'Les responsables savent qui peut avoir besoin d’aide et désignent un accompagnateur.',
          'Si une personne ne peut pas sortir, aidez-la à rejoindre un endroit sûr près d’une sortie et indiquez aux intervenants où elle se trouve.',
        ],
      ],
      [
        'Confinement',
        [
          'En cas d’intempéries graves, de confinement barricadé ou de fuite chimique à l’extérieur.',
          'Allez à la salle de confinement (corridor, côté nord). Fermez la porte; restez loin des fenêtres.',
          'Signalez qui est présent par le téléphone près de la porte; attendez la fin de l’alerte.',
        ],
      ],
      [
        'Urgence médicale',
        [
          'Composez le 911. Envoyez chercher le DEA le plus proche (mur ouest de la réception, ou corridor près de la salle de confinement).',
          'Commencez la RCR si vous êtes formé; suivez les instructions vocales du DEA.',
        ],
      ],
      [
        'Fuite de gaz ou inondation',
        [
          'Odeur de gaz : n’utilisez ni interrupteur ni téléphone à proximité; sortez et composez le 911 de l’extérieur. Fermez le gaz seulement si c’est sans danger.',
          'Inondation : fermez l’entrée d’eau dans la salle mécanique.',
        ],
      ],
    ] as Section[],
  },
} as const;

/** Words wrapped to a width. */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}

function frame(
  page: PDFPage,
  f: Fonts,
  lang: Lang,
  title: string,
  n: number,
  of: number,
  date: string,
) {
  const t = TEXT[lang];
  page.drawRectangle({ x: 0, y: 772, width: 612, height: 20, color: RED });
  page.drawRectangle({ x: 48, y: 736, width: 18, height: 2, color: BRAND_GREEN });
  page.drawText(t.facility.toUpperCase(), {
    x: 72,
    y: 733,
    size: 8,
    font: f.bold,
    color: c(74, 122, 19),
  });
  page.drawText(title, { x: 48, y: 706, size: 22, font: f.bold, color: NAVY });
  // The sample notice, on every page.
  page.drawRectangle({
    x: 48,
    y: 676,
    width: 516,
    height: 20,
    color: c(253, 243, 205),
    borderColor: c(26, 26, 26),
    borderWidth: 0.75,
  });
  page.drawText(t.sample, { x: 56, y: 683, size: 8, font: f.bold, color: INK });
  page.drawText(t.verify(date), { x: 48, y: 40, size: 8, font: f.regular, color: MUTED });
  const label = t.page(n, of);
  page.drawText(label, {
    x: 564 - f.regular.widthOfTextAtSize(label, 8),
    y: 40,
    size: 8,
    font: f.regular,
    color: MUTED,
  });
}

function sections(page: PDFPage, f: Fonts, list: readonly Section[], top: number) {
  let y = top;
  for (const [head, lines] of list) {
    page.drawText(head.toUpperCase(), { x: 48, y, size: 11, font: f.bold, color: RED });
    y -= 17;
    for (const line of lines) {
      const wrapped = wrap(line, f.regular, 10, 490);
      page.drawRectangle({ x: 56, y: y + 2.5, width: 4, height: 4, color: BRAND_GREEN });
      for (const w of wrapped) {
        page.drawText(w, { x: 68, y, size: 10, font: f.regular, color: INK });
        y -= 14;
      }
      y -= 2;
    }
    y -= 10;
  }
}

/** The marker colour and letter for each equipment type on the printed plan. */
const MARK: Record<
  string,
  { fill: PdfRGB; text: string; key: keyof (typeof TEXT)['en']['legend'] }
> = {
  exit: { fill: GREEN, text: 'X', key: 'exit' },
  aed: { fill: GREEN, text: '♥', key: 'aed' },
  'fire-extinguisher': { fill: RED, text: 'E', key: 'ext' },
  'fire-alarm': { fill: RED, text: 'P', key: 'pull' },
  'first-aid': { fill: GREEN, text: '+', key: 'fak' },
  'gas-shutoff': { fill: YELLOW, text: 'G', key: 'gas' },
  'water-shutoff': { fill: BLUE, text: 'W', key: 'water' },
  'electrical-shutoff': { fill: YELLOW, text: 'V', key: 'elec' },
  'sprinkler-riser': { fill: RED, text: 'S', key: 'spr' },
  'fire-alarm-panel': { fill: RED, text: 'F', key: 'facp' },
  'shelter-in-place': { fill: GREEN, text: 'H', key: 'sip' },
  'assembly-point': { fill: GREEN, text: 'A', key: 'ap' },
};

export async function fireSafetyPlan(
  env: Environment,
  planPng: Uint8Array,
  date = '2026-12-03',
): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(fontkit);
  const f: Fonts = {
    regular: await doc.embedFont(readFileSync(`${fonts}/inter-latin-400-normal.woff`), {
      subset: true,
    }),
    bold: await doc.embedFont(readFileSync(`${fonts}/inter-latin-800-normal.woff`), {
      subset: true,
    }),
  };
  doc.setTitle('Fire safety plan / Plan de sécurité incendie — Evactis showcase (fictional)');
  doc.setProducer('EVACTIS 3DWORKFLOW');
  doc.setCreator('EVACTIS 3DWORKFLOW showcase facility');
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  const image = await doc.embedPng(planPng);
  const floor = env.buildings[0]!.floors[0]!;
  const planInfo = floor.plan!;

  for (const lang of ['en', 'fr'] as const) {
    const t = TEXT[lang];
    const base = lang === 'en' ? 0 : 3;
    // 1. Building information.
    const p1 = doc.addPage([612, 792]);
    frame(p1, f, lang, t.title, base + 1, 6, date);
    sections(p1, f, t.info, 646);

    // 2. Floor plan with equipment, routes and a legend.
    const p2 = doc.addPage([612, 792]);
    frame(p2, f, lang, t.planTitle, base + 2, 6, date);
    // The plan image covers a wide site; print only the building, walks and assembly point.
    const crop = {
      x0: 0.07 * planInfo.widthPx,
      x1: 0.95 * planInfo.widthPx,
      y0: 0.04 * planInfo.heightPx,
      y1: 0.84 * planInfo.heightPx,
    };
    const w = 516;
    const k = w / (crop.x1 - crop.x0);
    const h = (crop.y1 - crop.y0) * k;
    const x0 = 48;
    const y0 = 650 - h;
    p2.pushOperators(pushGraphicsState(), rectangle(x0, y0, w, h), clip(), endPath());
    p2.drawImage(image, {
      x: x0 - crop.x0 * k,
      y: y0 + h + crop.y0 * k - planInfo.heightPx * k,
      width: planInfo.widthPx * k,
      height: planInfo.heightPx * k,
    });
    p2.pushOperators(popGraphicsState());
    p2.drawRectangle({
      x: x0,
      y: y0,
      width: w,
      height: h,
      borderColor: c(200, 204, 210),
      borderWidth: 0.6,
    });
    const P = (pt: { x: number; y: number }) => ({
      x: x0 + (pt.x - crop.x0) * k,
      y: y0 + h - (pt.y - crop.y0) * k,
    });
    for (const r of env.routes)
      for (const s of r.segments)
        for (let i = 1; i < s.points.length; i++)
          p2.drawLine({
            start: P(s.points[i - 1]!),
            end: P(s.points[i]!),
            thickness: 2.2,
            color: GREEN,
            opacity: 0.85,
            dashArray: r.id === 'route-east' ? [5, 3] : undefined,
          });
    // Room names (under the equipment markers, over the route lines).
    for (const z of env.zones) {
      const xs = z.polygon.map((p) => p.x);
      const ys = z.polygon.map((p) => p.y);
      const centre = P({
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      });
      const name = (z.name[lang] ?? z.name.en!).toUpperCase();
      const size = 6.5;
      const room = (Math.max(...xs) - Math.min(...xs)) * k - 8;
      // Long names wrap onto two lines rather than run into the next room.
      let lines = [name];
      if (f.bold.widthOfTextAtSize(name, size) > room) {
        const words = name.split(/(?<=[ -])/);
        let best = 1;
        for (let i = 1; i < words.length; i++) {
          const a = words.slice(0, i).join('').trim();
          const b = words.slice(i).join('').trim();
          const cur = Math.max(
            f.bold.widthOfTextAtSize(a, size),
            f.bold.widthOfTextAtSize(b, size),
          );
          const old = Math.max(
            f.bold.widthOfTextAtSize(words.slice(0, best).join('').trim(), size),
            f.bold.widthOfTextAtSize(words.slice(best).join('').trim(), size),
          );
          if (cur < old) best = i;
        }
        lines = [words.slice(0, best).join('').trim(), words.slice(best).join('').trim()];
      }
      const top = centre.y + (z.id === 'zone-corridor' ? -2 : 10) + (lines.length - 1) * 4;
      // A light plate keeps the name readable where a route line passes under it.
      const widest = Math.max(...lines.map((line) => f.bold.widthOfTextAtSize(line, size)));
      p2.drawRectangle({
        x: centre.x - widest / 2 - 2,
        y: top - (lines.length - 1) * 8 - 2,
        width: widest + 4,
        height: (lines.length - 1) * 8 + 8.5,
        color: c(255, 255, 255),
        opacity: 0.85,
      });
      lines.forEach((line, i) => {
        const tw = f.bold.widthOfTextAtSize(line, size);
        p2.drawText(line, {
          x: centre.x - tw / 2,
          y: top - i * 8,
          size,
          font: f.bold,
          color: NAVY,
          opacity: 0.85,
        });
      });
    }
    const used = new Set<string>();
    for (const e of env.equipment) {
      if (!e.planPosition) continue;
      const m = MARK[e.typeId];
      if (!m) continue;
      used.add(e.typeId);
      const q = P(e.planPosition);
      p2.drawCircle({
        x: q.x,
        y: q.y,
        size: 5.2,
        color: m.fill,
        borderColor: c(255, 255, 255),
        borderWidth: 0.8,
      });
      const glyph = m.text === '♥' ? 'D' : m.text;
      const tw = f.bold.widthOfTextAtSize(glyph, 5.5);
      p2.drawText(glyph, {
        x: q.x - tw / 2,
        y: q.y - 2,
        size: 5.5,
        font: f.bold,
        color: m.fill === YELLOW ? INK : c(255, 255, 255),
      });
    }
    // Legend.
    let lx = 48;
    let ly = y0 - 26;
    p2.drawText(lang === 'en' ? 'LEGEND' : 'LÉGENDE', {
      x: 48,
      y: ly,
      size: 9,
      font: f.bold,
      color: NAVY,
    });
    ly -= 18;
    const entries = Object.entries(MARK).filter(([type]) => used.has(type));
    entries.forEach(([, m], i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      lx = 48 + col * 176;
      const y = ly - row * 16;
      p2.drawCircle({ x: lx + 5, y: y + 3, size: 5, color: m.fill });
      const glyph = m.text === '♥' ? 'D' : m.text;
      const tw = f.bold.widthOfTextAtSize(glyph, 5.5);
      p2.drawText(glyph, {
        x: lx + 5 - tw / 2,
        y: y + 1,
        size: 5.5,
        font: f.bold,
        color: m.fill === YELLOW ? INK : c(255, 255, 255),
      });
      p2.drawText(t.legend[m.key], { x: lx + 15, y, size: 8.5, font: f.regular, color: INK });
    });
    let after = ly - Math.ceil(entries.length / 3) * 16 - 4;
    for (const r of env.routes) {
      p2.drawLine({
        start: { x: 48, y: after + 3 },
        end: { x: 78, y: after + 3 },
        thickness: 2.2,
        color: GREEN,
        dashArray: r.id === 'route-east' ? [5, 3] : undefined,
      });
      p2.drawText(
        `${t.legend.primary}${lang === 'fr' ? '\u00a0:' : ':'} ${r.name[lang] ?? r.name.en}`,
        { x: 86, y: after, size: 8.5, font: f.regular, color: INK },
      );
      after -= 14;
    }

    // 3. Procedures.
    const p3 = doc.addPage([612, 792]);
    frame(p3, f, lang, t.procTitle, base + 3, 6, date);
    sections(p3, f, t.procedures, 646);
  }
  return doc.save();
}
