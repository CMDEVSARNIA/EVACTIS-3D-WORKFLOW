#!/usr/bin/env node
/**
 * Builds the fixture for e2e/showcase.spec.ts: the showcase facility (fictional building
 * for sales and the website), rendered quickly (512 px faces) and packaged as an
 * intranet bundle with the real packager, as it would be put on a website.
 *
 *   node e2e/fixtures/showcase.mjs [out-dir]   (default target/e2e-showcase)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const out = resolve(repo, process.argv[2] ?? 'target/e2e-showcase');
const rendered = join(repo, 'target/e2e-showcase-render');
const playerDir = join(repo, 'packages/viewer/player-dist');
const shell = process.platform === 'win32';

// This scratch folder belongs to the fixture: start it empty, whatever an earlier run or a
// restored CI cache left there (the renderer refuses a non-empty folder it did not make).
rmSync(rendered, { recursive: true, force: true });
execFileSync(
  process.execPath,
  [join(repo, 'packages/showcase/src/generate.ts'), '--quick', '--out', rendered],
  {
    stdio: ['ignore', 'ignore', 'inherit'],
  },
);
if (!existsSync(join(playerDir, 'files.json')))
  execFileSync('pnpm', ['exec', 'vite', 'build', '--config', 'player/vite.config.ts'], {
    cwd: join(repo, 'packages/viewer'),
    stdio: ['ignore', 'ignore', 'inherit'],
    shell,
  });

rmSync(out, { recursive: true, force: true });
const staging = `${out}-staging`;
rmSync(staging, { recursive: true, force: true });
execFileSync(
  process.execPath,
  [
    join(repo, 'tools/package.mjs'),
    '--kind',
    'intranet',
    '--env',
    rendered,
    '--out',
    staging,
    '--created-at',
    '2026-12-03T09:00:00-05:00',
  ],
  { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'] },
);
// The packager names the folder after the environment; the test serves its contents.
const [folder] = readdirSync(staging);
renameSync(join(staging, folder), out);
rmSync(staging, { recursive: true, force: true });
console.log(`Showcase fixture: ${out}`);
