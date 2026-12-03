/**
 * Renders the showcase facility to dist/: environment.json, previews and
 * multi-resolution cube tiles (512, 1024 and 2048 px faces; `--quick` renders 512 only,
 * for tests), the floor plan, the fire safety plan PDF and the drill alarm. Deterministic.
 *
 *   node src/generate.ts [--quick] [--out <dir>]   (default dist/)
 */
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { FACES, tilePath, type Face } from '../../viewer/src/panorama/cube.ts';
import { alarmWav } from '../../demo-facility/src/rich.ts';
import { showcaseEnvironment } from './environment.ts';
import { drawPlan } from './plan.ts';
import { fireSafetyPlan } from './fire-safety-plan.ts';

const require = createRequire(import.meta.url);
const { PNG } = require('pngjs') as typeof import('pngjs');
const jpeg = require('jpeg-js') as {
  encode(img: { data: Uint8Array; width: number; height: number }, q: number): { data: Buffer };
};

const quick = process.argv.includes('--quick');
const here = dirname(fileURLToPath(import.meta.url));
const outAt = process.argv.indexOf('--out');
const out = outAt > 0 ? resolve(process.argv[outAt + 1]!) : resolve(here, '../dist');
const QUALITY = 86;
const levels = quick ? [512] : [512, 1024, 2048];
const env = showcaseEnvironment({ levels });

function write(path: string, data: Buffer | Uint8Array | string) {
  const abs = join(out, path);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, data);
}

function jpg(rgb: Uint8Array, w: number, h: number): Buffer {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgb[i * 3]!;
    data[i * 4 + 1] = rgb[i * 3 + 1]!;
    data[i * 4 + 2] = rgb[i * 3 + 2]!;
    data[i * 4 + 3] = 255;
  }
  return jpeg.encode({ data, width: w, height: h }, QUALITY).data;
}

/** Half size, averaging 2×2 pixels. */
function half(rgb: Uint8Array, size: number): Uint8Array {
  const s = size / 2;
  const o = new Uint8Array(s * s * 3);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++)
      for (let c = 0; c < 3; c++) {
        const i = (a: number, b: number) => ((y * 2 + a) * size + x * 2 + b) * 3 + c;
        o[(y * s + x) * 3 + c] = Math.round(
          (rgb[i(0, 0)]! + rgb[i(0, 1)]! + rgb[i(1, 0)]! + rgb[i(1, 1)]!) / 4,
        );
      }
  return o;
}

function crop(
  rgb: Uint8Array,
  size: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
): Uint8Array {
  const o = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    o.set(rgb.subarray(((y0 + y) * size + x0) * 3, ((y0 + y) * size + x0 + w) * 3), y * w * 3);
  return o;
}

const started = Date.now();
// Clear only an earlier render (or an empty folder), never some other folder by mistake.
if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, 'environment.json'))) {
  console.error(`${out} is not empty and holds no earlier render; choose another --out.`);
  process.exit(2);
}
rmSync(out, { recursive: true, force: true });

// Render every face of every scene (and its preview) across the cores.
type Job = { sceneId: string; face: Face | 'preview'; size: number };
const jobs: Job[] = env.scenes.flatMap((s) => [
  { sceneId: s.id, face: 'preview' as const, size: 512 },
  ...FACES.map((face) => ({ sceneId: s.id, face, size: levels.at(-1)! })),
]);
const results = new Map<string, Uint8Array>();
await new Promise<void>((done, fail) => {
  const workers = Array.from(
    { length: Math.max(1, Math.min(availableParallelism(), 8)) },
    () => new Worker(new URL('./render-worker.ts', import.meta.url)),
  );
  let next = 0;
  let pending = jobs.length;
  const give = (w: Worker) => {
    if (next < jobs.length) w.postMessage(jobs[next++]);
  };
  for (const w of workers) {
    w.on('message', (r: Job & { rgb: Uint8Array }) => {
      results.set(`${r.sceneId}/${r.face}`, r.rgb);
      if (--pending === 0) {
        for (const x of workers) void x.terminate();
        done();
      } else give(w);
    });
    w.on('error', fail);
    give(w);
  }
});

for (const scene of env.scenes) {
  const m = scene.media;
  if (m.type !== 'equirect' || !m.tiles) continue;
  write(m.preview!, jpg(results.get(`${scene.id}/preview`)!, 1024, 512));
  const t = m.tiles;
  for (const face of FACES) {
    let rgb = results.get(`${scene.id}/${face}`)!;
    let size = levels.at(-1)!;
    for (let li = t.levels.length - 1; li >= 0; li--) {
      const n = Math.ceil(size / t.tileSize);
      for (let row = 0; row < n; row++)
        for (let col = 0; col < n; col++) {
          const w = Math.min(t.tileSize, size - col * t.tileSize);
          const h = Math.min(t.tileSize, size - row * t.tileSize);
          write(
            tilePath(t.basePath, face, li, row, col, t.format),
            jpg(crop(rgb, size, col * t.tileSize, row * t.tileSize, w, h), w, h),
          );
        }
      if (li > 0) {
        rgb = half(rgb, size);
        size /= 2;
      }
    }
  }
  console.log(`  ${scene.id}`);
}

const plan = drawPlan();
const png = new PNG({ width: plan.width, height: plan.height });
png.data = Buffer.from(plan.rgba);
const planPng = PNG.sync.write(png, { colorType: 2 });
write(env.buildings[0]!.floors[0]!.plan!.image, planPng);
write('docs/fire-safety-plan.pdf', await fireSafetyPlan(env, new Uint8Array(planPng)));
write('media/audio/alarm.wav', alarmWav());
write('environment.json', JSON.stringify(env, null, 2) + '\n');
console.log(
  `Showcase rendered to ${out} in ${((Date.now() - started) / 1000).toFixed(1)} s${quick ? ' (quick: 512 px faces)' : ''}`,
);
