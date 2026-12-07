/**
 * The safety layer in the Viewer: equipment shown as safety signs in the panorama,
 * evacuation routes as animated chevrons with a route banner, and the floor plan with
 * "You are here". Everything shown was placed or confirmed by a person in Studio; the
 * Viewer only chooses which confirmed route applies to the current scene.
 */
import {
  allFloors,
  equipmentSymbol,
  equipmentTypeInfo,
  localize,
  routeHeading,
  visibleEquipment,
  type Environment,
  type Equipment,
  type EquipmentCategory,
  type Floor,
  type Hotspot,
  type Route,
  type Scene,
  type WorldPoint,
} from '@evactis-3dworkflow/schema';
import type { Resolve } from './assets.ts';
import { escapeXml, iconSvg, signSvg } from '@evactis-3dworkflow/brand';
import type { UiStrings } from './i18n.ts';
import type { PanoramaRenderer } from './panorama/renderer.ts';

export const EQUIPMENT_PREFIX = 'equipment:';

/** Internal hotspot appearance for equipment types without a sign (e.g. "FDC"). */
export interface SymbolAppearance {
  kind: 'symbol';
  text: string;
  category: EquipmentCategory;
}

function equipmentTitle(env: Environment, e: Equipment, lang: string): string {
  return localize(e.label ?? equipmentTypeInfo(env, e.typeId).name, lang);
}

/** What the equipment dialog says: type, tag, inspections, description. */
export function equipmentDetails(
  env: Environment,
  e: Equipment,
  lang: string,
  t: UiStrings,
): string {
  const info = equipmentTypeInfo(env, e.typeId);
  const lines: string[] = [];
  if (e.label) lines.push(localize(info.name, lang));
  if (e.tag) lines.push(`${t.tag} ${e.tag}`);
  if (e.lastInspection) lines.push(`${t.lastInspection} ${e.lastInspection}`);
  if (e.nextInspection) lines.push(`${t.nextInspection} ${e.nextInspection}`);
  const head = lines.join('\n');
  const body = e.description ? localize(e.description, lang) : '';
  return [head, body].filter(Boolean).join('\n\n');
}

/**
 * Equipment placed in a scene, as hotspots (id `equipment:<id>`): a sign, or a symbol
 * marker for types without one. Clicking opens the item's details.
 */
export function equipmentHotspots(
  env: Environment,
  sceneId: string,
  audience: string | null,
  lang: string,
  t: UiStrings,
): Hotspot[] {
  const out: Hotspot[] = [];
  for (const e of visibleEquipment(env, audience)) {
    const info = equipmentTypeInfo(env, e.typeId);
    const title = equipmentTitle(env, e, lang);
    for (const p of e.placements) {
      if (p.sceneId !== sceneId) continue;
      const appearance = info.sign
        ? { kind: 'safety-sign' as const, sign: info.sign, style: p.style }
        : ({
            kind: 'symbol',
            text: equipmentSymbol(info),
            category: info.category,
          } satisfies SymbolAppearance);
      out.push({
        id: `${EQUIPMENT_PREFIX}${e.id}`,
        sceneId,
        title: { [lang]: title },
        position: p.position,
        appearance: appearance as Hotspot['appearance'],
        actions: [
          {
            type: 'openPopup',
            title: { [lang]: title },
            content: { kind: 'text', body: { [lang]: equipmentDetails(env, e, lang, t) } },
          },
        ],
        audienceIds: [],
        hidden: false,
        ...(e.size !== undefined && { size: e.size }),
      });
    }
  }
  return out;
}

/** A square marker with a short code, coloured by category (fire red, others navy). */
export function createSymbol(a: SymbolAppearance, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `evx-symbol evx-symbol--${a.category}`;
  b.setAttribute('aria-label', label);
  b.textContent = a.text;
  return b;
}

// ------------------------------------------------------------------- routes in scenes

export interface RouteView {
  route: Route;
  /** The other route offered one tap away. */
  alternative: Route | null;
}

/** Eye height above the floor in panoramas (metres), as for links. */
const EYE = 1.6;
const DEG = Math.PI / 180;
/** One chevron on the floor in metres: u across, v along the way (tip at +v), as links. */
const TRAIL_CHEVRON: [number, number][] = [
  [-0.5, -0.22],
  [0, 0.28],
  [0.5, -0.22],
  [0.5, -0.5],
  [0, 0],
  [-0.5, -0.5],
];
/** The first chevron's centre from the start of the trail, then one every step (metres). */
const TRAIL_FIRST = 0.45;
const TRAIL_STEP = 0.75;
/** A trail made from a start heading alone reaches this far along the floor (metres). */
const HEADING_REACH = 8;
const TRAIL_MAX = 40;
/** Chevrons handed to VR (nearest first). */
const VR_CHEVRONS = 20;

/**
 * A point on the floor: metres east (`e`) and north (`n`), and its height `h` relative
 * to the reader's eye in panoramas (-1.6) or in model metres in 3D scenes.
 */
export interface FloorPoint {
  e: number;
  n: number;
  h: number;
}
export interface TrailChevron {
  at: FloorPoint;
  /** The way to go (unit vector, east and north). */
  fe: number;
  fn: number;
  /** Metres across. */
  size: number;
}

/** The floor point (relative to the reader) under a direction, at most `maxM` away. */
export function floorPoint(dir: { yaw: number; pitch: number }, maxM = 30): FloorPoint {
  const d = dir.pitch < -0.5 ? Math.min(maxM, EYE / Math.tan(-dir.pitch * DEG)) : maxM;
  return { e: Math.sin(dir.yaw * DEG) * d, n: Math.cos(dir.yaw * DEG) * d, h: -EYE };
}

/**
 * Chevrons along a floor line, the first `first` metres from its start and then one every
 * `step`. A real size on the floor (0.5 m across close by, up to 0.9 m far away, so far
 * chevrons stay readable); `distOf` gives a point's distance from the reader.
 */
export function trailChevrons(
  line: FloorPoint[],
  distOf: (p: FloorPoint) => number,
  first = TRAIL_FIRST,
  step = TRAIL_STEP,
  max = TRAIL_MAX,
): TrailChevron[] {
  const out: TrailChevron[] = [];
  let next = first;
  let walked = 0;
  for (let i = 0; i < line.length - 1 && out.length < max; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const len = Math.hypot(b.e - a.e, b.n - a.n);
    if (len < 1e-6) continue;
    while (next <= walked + len && out.length < max) {
      const t = (next - walked) / len;
      const at = { e: a.e + (b.e - a.e) * t, n: a.n + (b.n - a.n) * t, h: a.h + (b.h - a.h) * t };
      out.push({
        at,
        fe: (b.e - a.e) / len,
        fn: (b.n - a.n) / len,
        size: Math.min(0.9, 0.5 + 0.04 * distOf(at)),
      });
      next += step;
    }
    walked += len;
  }
  return out;
}

/** The six corners of a chevron on the floor. */
export function chevronCorners(c: TrailChevron): FloorPoint[] {
  const re = c.fn;
  const rn = -c.fe;
  return TRAIL_CHEVRON.map(([u, v]) => ({
    e: c.at.e + (c.fe * v + re * u) * c.size,
    n: c.at.n + (c.fn * v + rn * u) * c.size,
    h: c.at.h,
  }));
}

/**
 * The floor line of a route in a panorama: from under the reader's feet through the
 * authored trail points, or straight towards the start heading when none was drawn.
 */
export function panoramaTrailLine(route: Route, sceneId: string): FloorPoint[] | null {
  const feet = { e: 0, n: 0, h: -EYE };
  const drawn = route.trails.find((t) => t.sceneId === sceneId);
  if (drawn) return [feet, ...drawn.points.map((p) => floorPoint(p))];
  const h = routeHeading(route, sceneId);
  return h ? [feet, floorPoint(h, HEADING_REACH)] : null;
}

let routeIds = 0;
const CARET_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CROSS_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>';

/**
 * The way out of the current scene as a trail of chevrons lying on the floor from the
 * reader's feet, and the route banner (route name, where it ends, the alternative route,
 * the floor plan, close).
 */
export class RouteLayer {
  readonly el: HTMLDivElement;
  readonly banner: HTMLDivElement;
  private svg: SVGSVGElement;
  private chevrons: SVGPolygonElement[] = [];
  private trail: TrailChevron[] = [];
  /** GLB and splat scenes: trail points are model metres (east = x, north = -z). */
  private in3d = false;
  /**
   * Above the toolbar (narrow frames) the banner is one row until the reader opens it,
   * so it hides as little of the way ahead as possible; a choice closes it again.
   */
  private expanded = false;
  private more: HTMLButtonElement | null = null;

  constructor(
    host: HTMLElement,
    private renderer: PanoramaRenderer,
    private actions: { alternative: () => void; plan: () => void; close: () => void },
  ) {
    this.el = document.createElement('div');
    this.el.className = 'evx-viewer__route-arrows';
    this.el.setAttribute('aria-hidden', 'true');
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'evx-viewer__route-trail');
    this.el.append(this.svg);
    this.banner = document.createElement('div');
    this.banner.className = 'evx-viewer__route';
    this.banner.setAttribute('role', 'region');
    this.banner.hidden = true;
    // Under the hotspots, so signs and buttons stay on top of the arrows.
    const hotspots = host.querySelector('.evx-viewer__hotspots');
    host.insertBefore(this.el, hotspots);
    host.append(this.banner);
    // Published for the overlays that stack above the banner when it sits at the bottom
    // (video controls, sound captions); 0 while it is hidden.
    if (typeof ResizeObserver !== 'undefined')
      new ResizeObserver(() => {
        const h = this.banner.hidden ? 0 : Math.ceil(this.banner.offsetHeight);
        host.style.setProperty('--evx-route-h', h ? `${h + 12}px` : '0px');
      }).observe(this.banner);
  }

  /** Shows a route for a scene (or nothing). */
  set(
    view: RouteView | null,
    env: Environment,
    scene: Scene | null,
    lang: string,
    t: UiStrings,
    reducedMotion: boolean,
  ): void {
    this.el.classList.toggle('evx-viewer__route-arrows--still', reducedMotion);
    this.svg.replaceChildren();
    this.chevrons = [];
    this.trail = [];
    const drawn = view && scene ? view.route.paths3d.find((x) => x.sceneId === scene.id) : null;
    this.in3d = !!drawn;
    if (drawn) {
      const line = drawn.points.map((p) => ({ e: p.x, n: -p.z, h: p.y }));
      this.trail = trailChevrons(line, (p) => this.renderer.toView(this.world(p)).distance);
    } else if (view && scene) {
      const line = panoramaTrailLine(view.route, scene.id);
      if (line) this.trail = trailChevrons(line, (p) => Math.hypot(p.e, p.n));
    }
    this.banner.hidden = !view;
    if (!view) {
      this.banner.replaceChildren();
      this.more = null;
      this.setExpanded(false);
      return;
    }
    const r = view.route;
    this.el.dataset.routeId = r.id;
    this.el.dataset.priority = r.priority;
    this.trail.forEach((_, i) => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      c.setAttribute('class', 'evx-viewer__chevron');
      c.style.setProperty('--i', String(i));
      this.svg.append(c);
      this.chevrons.push(c);
    });

    const end = env.equipment.find((e) => e.id === r.assemblyPointId);
    const endName = end ? equipmentTitle(env, end, lang) : t.assemblyPoint;
    const atEnd = !!scene && !!end?.placements.some((p) => p.sceneId === scene.id);
    const name = localize(r.name, lang);
    this.banner.setAttribute('aria-label', t.evacuationRoute);
    this.banner.dataset.priority = r.priority;
    const title = document.createElement('p');
    title.className = 'evx-viewer__route-title';
    title.innerHTML = iconSvg('evac-route', { title: '' });
    const label = document.createElement('span');
    label.className = 'evx-viewer__route-label';
    const kind = document.createElement('span');
    kind.className = 'evx-viewer__route-kind';
    kind.textContent = `${r.priority === 'primary' ? t.primaryRoute : t.secondaryRoute}: `;
    label.append(kind, name);
    title.append(label);
    // One-row form only (hidden by the stylesheet otherwise): open/close, and close route.
    const actionsId = `evx-route-actions-${++routeIds}`;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'evx-viewer__route-more';
    more.setAttribute('aria-label', t.routeOptions);
    more.setAttribute('aria-controls', actionsId);
    more.innerHTML = CARET_SVG;
    more.addEventListener('click', () => this.setExpanded(!this.expanded));
    title.addEventListener('click', () => this.setExpanded(!this.expanded));
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'evx-viewer__route-x';
    x.setAttribute('aria-label', t.closeRoute);
    x.innerHTML = CROSS_SVG;
    x.addEventListener('click', this.actions.close);
    const head = document.createElement('div');
    head.className = 'evx-viewer__route-head';
    head.append(title, more, x);
    this.more = more;
    const hint = document.createElement('p');
    hint.className = 'evx-viewer__route-hint';
    hint.setAttribute('aria-live', 'polite');
    hint.textContent = atEnd
      ? t.reached(endName)
      : this.trail.length
        ? t.follow(endName)
        : t.offRoute;
    const buttons = document.createElement('div');
    buttons.className = 'evx-viewer__route-actions';
    buttons.id = actionsId;
    const button = (text: string, fn: () => void, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `evx-viewer__route-button ${cls}`.trim();
      b.textContent = text;
      b.addEventListener('click', () => {
        this.setExpanded(false);
        fn();
      });
      buttons.append(b);
      return b;
    };
    if (view.alternative)
      button(
        view.alternative.priority === 'secondary' ? t.alternativeRoute : t.mainRoute,
        this.actions.alternative,
      ).dataset.routeId = view.alternative.id;
    button(t.floorPlan, this.actions.plan);
    button(t.closeRoute, this.actions.close, 'evx-viewer__route-close');
    this.banner.replaceChildren(head, hint, buttons);
    this.setExpanded(this.expanded);
    this.update();
  }

  private setExpanded(open: boolean): void {
    this.expanded = open;
    if (open) this.banner.dataset.expanded = '';
    else delete this.banner.dataset.expanded;
    this.more?.setAttribute('aria-expanded', String(open));
  }

  /** Model coordinates of a 3D trail point. */
  private world(p: FloorPoint): WorldPoint {
    return { x: p.e, y: p.h, z: -p.n };
  }

  /** Direction and distance of a trail point from the reader. */
  private view(p: FloorPoint): { yaw: number; pitch: number; distance: number } {
    if (this.in3d) return this.renderer.toView(this.world(p));
    const flat = Math.hypot(p.e, p.n);
    return {
      yaw: Math.atan2(p.e, p.n) / DEG,
      pitch: Math.atan2(p.h, flat) / DEG,
      distance: Math.hypot(flat, p.h),
    };
  }

  /**
   * Where the chevrons are, for VR: directions from the reader and distances in metres
   * (panoramas: on a floor 1.6 m below the eye), nearest first. Empty when no route is
   * shown.
   */
  get points(): { yaw: number; pitch: number; distance: number }[] {
    if (!this.chevrons.length) return [];
    return this.trail.slice(0, VR_CHEVRONS).map((c) => this.view(c.at));
  }

  /**
   * Floor points of the trail around the reader (metres east and north), for the links
   * it covers; empty in 3D scenes and when no route is shown.
   */
  get floorPoints(): { e: number; n: number }[] {
    return this.in3d || !this.chevrons.length ? [] : this.trail.map((c) => c.at);
  }

  /** Lays the chevrons on the floor for the current camera (after each rendered frame). */
  update(): void {
    this.trail.forEach((c, i) => {
      const el = this.chevrons[i];
      if (!el) return;
      const pts = chevronCorners(c).map((p) => {
        const d = this.view(p);
        return this.renderer.project(d.yaw, d.pitch);
      });
      if (pts.some((p) => !p)) {
        el.style.visibility = 'hidden';
        return;
      }
      el.style.visibility = '';
      el.setAttribute('points', pts.map((p) => `${p!.x.toFixed(1)},${p!.y.toFixed(1)}`).join(' '));
    });
  }
}

// ------------------------------------------------------------------- floor plan view

export interface PlanViewOptions {
  env: Environment;
  floorId: string;
  lang: string;
  audience: string | null;
  t: UiStrings;
  scene: Scene | null;
  /** Current view yaw in the scene (for the "You are here" direction). */
  viewYaw: number;
  route: Route | null;
  resolve: Resolve;
}

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;

/** Line height of plan room names, in em. */
const LINE_EM = 1.1;
/** Average advance of Inter Bold in mixed case, in em (a little generous). */
const CHAR_EM = 0.62;

/**
 * Size (plan pixels) and lines for a room name so it stays inside its room's box: one
 * line, or two where that lets it be larger; never above `max`, so big rooms keep the
 * usual size and small ones no longer spill over their neighbours' names.
 */
export function fitZoneLabel(
  name: string,
  boxW: number,
  boxH: number,
  max: number,
): { size: number; lines: string[] } {
  const words = name.trim().split(/\s+/);
  const options: string[][] = [[words.join(' ')]];
  for (let i = 1; i < words.length; i++)
    options.push([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
  let best = { size: 0, lines: options[0]! };
  for (const lines of options) {
    const longest = Math.max(...lines.map((l) => l.length));
    const size = Math.min(
      max,
      (boxW * 0.9) / (longest * CHAR_EM),
      (boxH * 0.8) / (lines.length * LINE_EM),
    );
    if (size > best.size * 1.05) best = { size, lines };
  }
  return best;
}

/** Floors that have a plan, lowest first. */
export function planFloors(env: Environment): Floor[] {
  return allFloors(env)
    .filter((f) => f.plan)
    .sort((a, b) => a.level - b.level);
}

/** The floor plan dialog content, with its own floor switcher. */
export function planView(opts: PlanViewOptions): HTMLElement {
  const root = document.createElement('div');
  root.className = 'evx-viewer__plan-view';
  const render = (floorId: string) =>
    root.replaceChildren(...planContent({ ...opts, floorId }, render));
  render(opts.floorId);
  return root;
}

function planContent(o: PlanViewOptions, select: (floorId: string) => void): Node[] {
  const { env, lang, t } = o;
  const floors = planFloors(env);
  const floor = floors.find((f) => f.id === o.floorId) ?? floors[0];
  const nodes: Node[] = [];
  if (floors.length > 1) {
    const tabs = document.createElement('div');
    tabs.className = 'evx-viewer__plan-floors';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', t.floors);
    for (const f of floors) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = localize(f.name, lang);
      b.setAttribute('aria-pressed', String(f.id === floor?.id));
      b.addEventListener('click', () => select(f.id));
      tabs.append(b);
    }
    nodes.push(tabs);
  }
  if (!floor?.plan) {
    const p = document.createElement('p');
    p.textContent = t.noPlan;
    return [...nodes, p];
  }
  const plan = floor.plan;
  const W = plan.widthPx;
  const H = plan.heightPx;
  const fig = document.createElement('figure');
  fig.className = 'evx-viewer__plan';
  fig.dataset.floorId = floor.id;
  fig.style.aspectRatio = `${W} / ${H}`;
  fig.style.setProperty('--evx-plan-ratio', String(W / H));
  const img = document.createElement('img');
  img.alt = '';
  fig.append(img);
  void o.resolve(plan.image).then((src) => (src ? (img.src = src) : img.remove()));

  // Room names, route lines and the assembly point, in plan pixels.
  const svgParts: string[] = [];
  for (const z of env.zones.filter((z) => z.floorId === floor.id)) {
    const cx = z.polygon.reduce((s, p) => s + p.x, 0) / z.polygon.length;
    const cy = z.polygon.reduce((s, p) => s + p.y, 0) / z.polygon.length;
    const xs = z.polygon.map((p) => p.x);
    const ys = z.polygon.map((p) => p.y);
    const label = fitZoneLabel(
      localize(z.name, lang),
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
      W / 34,
    );
    const lines = label.lines
      .map(
        (line, i) =>
          `<tspan x="${cx}" dy="${i === 0 ? -((label.lines.length - 1) / 2) * LINE_EM : LINE_EM}em">${escapeXml(line)}</tspan>`,
      )
      .join('');
    svgParts.push(
      `<text class="evx-viewer__plan-zone" x="${cx}" y="${cy}" font-size="${label.size}">${lines}</text>`,
    );
  }
  const routes = o.route ? [o.route] : [];
  for (const r of routes)
    for (const s of r.segments.filter((s) => s.floorId === floor.id))
      svgParts.push(
        `<polyline class="evx-viewer__plan-route evx-viewer__plan-route--${r.priority}" data-route-id="${escapeXml(r.id)}" points="${s.points.map((p) => `${p.x},${p.y}`).join(' ')}" stroke-width="${W / 110}"/>`,
      );
  fig.insertAdjacentHTML(
    'beforeend',
    `<svg class="evx-viewer__plan-svg" viewBox="0 0 ${W} ${H}" aria-hidden="true">${svgParts.join('')}</svg>`,
  );

  // Equipment: the same signs and symbols as in the panorama, with a legend.
  const legend = new Map<string, HTMLElement>();
  for (const e of visibleEquipment(env, o.audience)) {
    if (e.floorId !== floor.id || !e.planPosition) continue;
    const info = equipmentTypeInfo(env, e.typeId);
    const mark = document.createElement('span');
    mark.className = 'evx-viewer__plan-item';
    mark.dataset.equipmentId = e.id;
    mark.style.left = pct(e.planPosition.x, W);
    mark.style.top = pct(e.planPosition.y, H);
    mark.innerHTML = info.sign
      ? signSvg(info.sign, 'A', { title: equipmentTitle(env, e, lang) })
      : `<span class="evx-symbol evx-symbol--${info.category}" role="img" aria-label="${escapeXml(equipmentTitle(env, e, lang))}">${escapeXml(equipmentSymbol(info))}</span>`;
    fig.append(mark);
    if (!legend.has(info.id)) {
      const li = document.createElement('li');
      li.innerHTML = mark.innerHTML;
      const name = document.createElement('span');
      name.textContent = localize(info.name, lang);
      li.append(name);
      legend.set(info.id, li);
    }
  }

  // You are here: the current scene on this floor, facing where the reader looks.
  const s = o.scene;
  if (s?.floorId === floor.id && s.planPosition) {
    const here = document.createElement('span');
    here.className = 'evx-viewer__you-are-here';
    here.style.left = pct(s.planPosition.x, W);
    here.style.top = pct(s.planPosition.y, H);
    const facing = o.viewYaw - s.northOffsetDeg + plan.northDeg;
    here.style.setProperty('--facing', `${facing.toFixed(1)}deg`);
    here.innerHTML = `<span class="evx-viewer__you-are-here-cone"></span><span class="evx-viewer__you-are-here-dot"></span><span class="evx-viewer__you-are-here-label">${escapeXml(t.youAreHere)}</span>`;
    fig.append(here);
  }
  nodes.push(fig);

  const list = document.createElement('ul');
  list.className = 'evx-viewer__plan-legend';
  list.setAttribute('aria-label', t.legend);
  for (const r of routes) {
    const li = document.createElement('li');
    li.innerHTML = `<svg viewBox="0 0 40 12" aria-hidden="true"><line class="evx-viewer__plan-route evx-viewer__plan-route--${r.priority}" x1="2" y1="6" x2="38" y2="6" stroke-width="4"/></svg>`;
    const name = document.createElement('span');
    name.textContent = `${r.priority === 'primary' ? t.primaryRoute : t.secondaryRoute}: ${localize(r.name, lang)}`;
    li.append(name);
    list.append(li);
  }
  list.append(...legend.values());
  if (list.childElementCount) nodes.push(list);
  return nodes;
}
