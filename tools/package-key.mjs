#!/usr/bin/env node
/**
 * Evactis's package signing key (ADR 0030). Run on the offline signing station, never in
 * CI and never on a networked PC:
 *
 *   node tools/package-key.mjs new --label "Evactis package key 2027" --out <file>.evxkey
 *       Makes a new key pair. The private half is sealed in the key file with a
 *       passphrase (asked twice; or EVX_SIGNING_PASSPHRASE). Prints the public entry to
 *       add to packages/package-format/keys/release.json (and commit).
 *   node tools/package-key.mjs public <file>.evxkey
 *       Prints a key file's public entry again (no passphrase needed).
 *   node tools/package-key.mjs check <file>.evxkey
 *       Opens the key file with its passphrase and signs a test message.
 *
 * Keep the key file on removable media in a safe place, with a backup; the passphrase is
 * not stored anywhere and cannot be recovered. Losing both means a new key, and Viewers
 * built afterwards will no longer trust packages signed with the old one unless its public
 * entry stays in release.json.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createKeyFile,
  openKeyFile,
  parseKeyFile,
  verifySignature,
} from '../packages/package-format/src/index.ts';
import { askPassphrase } from './passphrase.mjs';

const { values: a, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    label: { type: 'string' },
    out: { type: 'string' },
    test: { type: 'boolean', default: false },
  },
});
const [command, file] = positionals;

if (command === 'new') {
  if (!a.label || !a.out) {
    console.error('usage: package-key.mjs new --label "<who holds it>" --out <file>.evxkey');
    process.exit(2);
  }
  const out = resolve(a.out);
  if (existsSync(out)) {
    console.error(`${out} exists; a key file is never overwritten`);
    process.exit(2);
  }
  const pass = await askPassphrase('Passphrase for the new key (12 characters or more): ', true);
  // The test key is public anyway; light Argon2 costs keep CI quick.
  const kdf = a.test
    ? {
        name: 'Argon2id',
        memoryKiB: 1024,
        iterations: 1,
        parallelism: 1,
        salt: 'dGVzdC1rZXktc2FsdA==',
      }
    : undefined;
  const { file: keyFile, trusted } = await createKeyFile(a.label, pass, kdf);
  writeFileSync(out, JSON.stringify(keyFile, null, 2) + '\n', { flag: 'wx' });
  console.log(`Key file written: ${out}`);
  console.log(
    `Add this entry to packages/package-format/keys/${a.test ? 'test' : 'release'}.json:`,
  );
  console.log(JSON.stringify(a.test ? { ...trusted, test: true } : trusted, null, 2));
} else if (command === 'public' && file) {
  const k = parseKeyFile(readFileSync(resolve(file), 'utf8'));
  console.log(JSON.stringify({ id: k.keyId, label: k.label, publicKey: k.publicKey }, null, 2));
} else if (command === 'check' && file) {
  const text = readFileSync(resolve(file), 'utf8');
  const key = await openKeyFile(text, await askPassphrase('Passphrase: ', false));
  const msg = new TextEncoder().encode('check');
  const trusted = { id: key.keyId, label: key.label, publicKey: parseKeyFile(text).publicKey };
  verifySignature(msg, key.sign(msg), [trusted]);
  console.log(`The key opens and signs: ${key.label} (${key.keyId})`);
} else {
  console.error('usage: package-key.mjs new|public|check … (see the top of this file)');
  process.exit(2);
}
