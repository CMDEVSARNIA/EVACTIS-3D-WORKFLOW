/**
 * Release builds (EVX_RELEASE=1) trust only Evactis's package keys (ADR 0030): the
 * bundlers swap packages/package-format/src/release-build.ts for its `.release.ts`
 * twin, so the test key is not even in the bundle, and refuse to build while
 * keys/release.json holds no key. Development and CI builds are unchanged.
 * (The Rust side does the same in crates/evx-package/build.rs.)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const formatSrc = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../packages/package-format/src',
);
export const RELEASE = process.env.EVX_RELEASE === '1';
const RELEASE_MODULE = join(formatSrc, 'release-build.release.ts');

function checkReleaseKeys() {
  const { keys } = JSON.parse(readFileSync(join(formatSrc, '../keys/release.json'), 'utf8'));
  if (!keys.length)
    throw new Error(
      "A release build needs Evactis's package key: add its public entry to " +
        'packages/package-format/keys/release.json (tools/package-key.mjs new)',
    );
}

const isFlag = (source, importer) =>
  /(^|\/)release-build\.ts$/.test(source) &&
  !!importer &&
  resolve(dirname(importer), source) === join(formatSrc, 'release-build.ts');

/** Vite / Rollup plugin. */
export function releaseKeys() {
  return {
    name: 'evactis-release-keys',
    enforce: 'pre',
    buildStart() {
      if (RELEASE) checkReleaseKeys();
    },
    resolveId(source, importer) {
      return RELEASE && isFlag(source, importer) ? RELEASE_MODULE : null;
    },
  };
}

/** esbuild plugin (the Site Server bundle). */
export const releaseKeysEsbuild = {
  name: 'evactis-release-keys',
  setup(build) {
    if (!RELEASE) return;
    checkReleaseKeys();
    build.onResolve({ filter: /release-build\.ts$/ }, (a) =>
      isFlag(a.path, a.importer) ? { path: RELEASE_MODULE } : undefined,
    );
  },
};

export const MARKER = 'package-keys.json';

/** The package keys this build trusts (what a release kit checks; no secrets). */
export function trustedKeyIds() {
  const read = (f) => JSON.parse(readFileSync(join(formatSrc, '../keys', f), 'utf8')).keys;
  return [...read('release.json'), ...(RELEASE ? [] : read('test.json'))].map((k) => ({
    id: k.id,
    label: k.label,
    test: !!k.test,
  }));
}

/** Writes package-keys.json beside a build's outputs. */
export function writeMarker(dir) {
  if (RELEASE) checkReleaseKeys();
  writeFileSync(
    join(dir, MARKER),
    `${JSON.stringify({ release: RELEASE, keys: trustedKeyIds() }, null, 2)}\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--marker');
  if (i < 0 || !process.argv[i + 1]) {
    console.error('usage: release-keys.mjs --marker <output folder>');
    process.exit(2);
  }
  writeMarker(resolve(process.argv[i + 1]));
}
