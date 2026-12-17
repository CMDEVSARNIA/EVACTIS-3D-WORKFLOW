#!/usr/bin/env node
/**
 * Evactis's package signing key (ADR 0030). Studio makes one too (Package dialog,
 * "Create a signing key…"), which needs no Node.js or repository on the signing station.
 * Run on the offline signing station, never in CI and never on a networked PC:
 *
 *   node tools/package-key.mjs new --label "Evactis package key 2027" --out <file>.evxkey
 *       Makes a new key pair. The private half is sealed in the key file with a
 *       passphrase (asked twice; or EVX_SIGNING_PASSPHRASE). Writes the public half
 *       beside it as <file>.public.json (nothing secret).
 *   node tools/package-key.mjs trust <file>.public.json [--test]
 *       On a development machine: adds that public half to
 *       packages/package-format/keys/release.json (test.json with --test); commit it.
 *   node tools/package-key.mjs public <file>.evxkey
 *       Prints a key file's public entry again (no passphrase needed).
 *   node tools/package-key.mjs check <file>.evxkey
 *       Opens the key file with its passphrase and signs a test message.
 *
 * Keep the key file on removable media in a safe place, with a second copy; the
 * passphrase is not stored anywhere and cannot be recovered. Losing either means a new
 * key; keep the old public entry in release.json while packages signed with it are in use.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  createKeyFile,
  openKeyFile,
  parseKeyFile,
  parsePublicKeyFile,
  publicKeyFile,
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
  const pub = publicFileFor(out);
  writeFileSync(pub, publicKeyFile(trusted), { flag: 'wx' });
  console.log(`Key file written: ${out}`);
  console.log(`Public half (nothing secret): ${pub}`);
  console.log(
    `Next, on a development machine: node tools/package-key.mjs trust "${pub}"${a.test ? ' --test' : ''}`,
  );
} else if (command === 'public' && file) {
  const k = parseKeyFile(readFileSync(resolve(file), 'utf8'));
  console.log(JSON.stringify({ id: k.keyId, label: k.label, publicKey: k.publicKey }, null, 2));
} else if (command === 'trust' && file) {
  // Adds a public key file (from Studio's "Create a signing key…" or `new`) to the keys
  // release builds trust; with --test, to the development keys instead.
  const entry = await parsePublicKeyFile(readFileSync(resolve(file), 'utf8'));
  const list = resolve(
    dirname(fileURLToPath(import.meta.url)),
    `../packages/package-format/keys/${a.test ? 'test' : 'release'}.json`,
  );
  const keys = JSON.parse(readFileSync(list, 'utf8'));
  if (keys.keys.some((k) => k.id === entry.id)) {
    console.log(`${entry.label} (${entry.id}) is already in ${list}`);
  } else {
    keys.keys.push(a.test ? { ...entry, test: true } : entry);
    writeFileSync(list, JSON.stringify(keys, null, 2) + '\n');
    console.log(`Added ${entry.label} (${entry.id}) to ${list}`);
    console.log('Commit that file; programs built from then on trust packages signed with it.');
  }
} else if (command === 'check' && file) {
  const text = readFileSync(resolve(file), 'utf8');
  const key = await openKeyFile(text, await askPassphrase('Passphrase: ', false));
  const msg = new TextEncoder().encode('check');
  const trusted = { id: key.keyId, label: key.label, publicKey: parseKeyFile(text).publicKey };
  verifySignature(msg, key.sign(msg), [trusted]);
  console.log(`The key opens and signs: ${key.label} (${key.keyId})`);
} else {
  console.error('usage: package-key.mjs new|public|trust|check … (see the top of this file)');
  process.exit(2);
}

/** `<name>.evxkey` → `<name>.public.json` beside it. */
function publicFileFor(keyPath) {
  return keyPath.replace(/(\.evxkey|\.json)?$/i, '.public.json');
}
