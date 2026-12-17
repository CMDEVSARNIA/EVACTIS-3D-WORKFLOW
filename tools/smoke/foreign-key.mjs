#!/usr/bin/env node
/**
 * Writes a package signing key that no build trusts (passphrase "someone-else-key"), for
 * the tests that prove a package signed by anyone but Evactis is refused (ADR 0030).
 *
 *   node tools/smoke/foreign-key.mjs <out.json>
 */
import { writeFileSync } from 'node:fs';
import { createKeyFile } from '../../packages/package-format/src/index.ts';

const [out] = process.argv.slice(2);
if (!out) {
  console.error('usage: foreign-key.mjs <out.json>');
  process.exit(2);
}
const light = {
  name: 'Argon2id',
  memoryKiB: 1024,
  iterations: 1,
  parallelism: 1,
  salt: 'AAAAAAAAAAA=',
};
const { file } = await createKeyFile('Someone else', 'someone-else-key', light);
writeFileSync(out, JSON.stringify(file));
