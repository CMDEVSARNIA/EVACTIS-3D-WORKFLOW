import { readFileSync } from 'node:fs';
import { gcm } from '@noble/ciphers/aes.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deriveKey,
  fromBase64,
  IntegrityError,
  MANIFEST_PATH,
  ManifestError,
  open,
  Packer,
  PackageReader,
  parseManifest,
  PassphraseError,
  ReadError,
  createKeyFile,
  keyIdOf,
  KeyPassphraseError,
  openKeyFile,
  parsePublicKeyFile,
  publicKeyFile,
  seal,
  sha256Hex,
  SIGNATURE_PATH,
  SignatureError,
  toBase64,
  toHex,
  TRUSTED_KEYS,
  verifySignature,
  type StoredFile,
  type TrustedKey,
} from '../src/index.ts';
import { testSigningKey } from '../src/test-key.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
/** Light Argon2 costs for keys made in tests. */
const LIGHT = {
  name: 'Argon2id' as const,
  memoryKiB: 1024,
  iterations: 1,
  parallelism: 1,
  salt: 'c2FsdC1zYWx0LXNhbHQ=',
};
const ENV = { id: 'demo', title: { en: 'Demo', fr: 'Démo' }, updatedAt: '2026-10-20T00:00:00Z' };

/** Builds a package in memory: stored files by path. */
async function build(passphrase?: string): Promise<Map<string, Uint8Array>> {
  const p = await Packer.create({
    kind: 'intranet',
    producer: 'test',
    environment: ENV,
    passphrase,
    signingKey: await testSigningKey(),
  });
  const out: StoredFile[] = [];
  out.push(await p.add('index.html', enc('<!doctype html>'), false));
  out.push(await p.add('environment.json', enc('{"id":"demo"}')));
  out.push(await p.add('media/lobby/a.jpg', new Uint8Array([1, 2, 3, 4])));
  out.push(...(await p.finish()).files);
  return new Map(out.map((f) => [f.path, f.data]));
}
const reader = (files: Map<string, Uint8Array>) =>
  PackageReader.open(async (path) => {
    const f = files.get(path);
    if (!f) throw new Error('missing');
    return f;
  });

afterEach(() => {
  delete (globalThis as { isSecureContext?: boolean }).isSecureContext;
});

describe('integrity manifest', () => {
  it('lists every file with its SHA-256 and a version/date stamp', async () => {
    const files = await build();
    const m = parseManifest(dec(files.get(MANIFEST_PATH)!));
    expect(m).toMatchObject({
      kind: 'intranet',
      offline: true,
      encryption: null,
      environment: ENV,
    });
    expect(m.files.map((f) => f.path)).toEqual([
      'environment.json',
      'index.html',
      'media/lobby/a.jpg',
    ]);
    expect(m.files[0]!.sha256).toBe(await sha256Hex(enc('{"id":"demo"}')));
    expect(Date.parse(m.createdAt)).not.toBeNaN();
    const r = await reader(files);
    expect(dec(await r.bytes('environment.json'))).toBe('{"id":"demo"}');
    await expect(r.verifyAll()).resolves.toBeUndefined();
  });

  it('refuses an altered file, an unlisted file and a missing one', async () => {
    const files = await build();
    files.set('media/lobby/a.jpg', new Uint8Array([1, 2, 3, 5]));
    const r = await reader(files);
    await expect(r.bytes('media/lobby/a.jpg')).rejects.toBeInstanceOf(IntegrityError);
    await expect(r.bytes('media/other.jpg')).rejects.toBeInstanceOf(IntegrityError);
    await expect(r.verifyAll()).rejects.toThrow(/a\.jpg" failed its integrity check/);
    // A file that cannot be read is a read problem, not proof of tampering.
    files.delete('environment.json');
    await expect(r.bytes('environment.json')).rejects.toBeInstanceOf(ReadError);
  });

  it('retries a read that fails once (a busy server), and is not fooled into an alarm', async () => {
    const files = await build();
    let failures = 1;
    const flaky = await PackageReader.open(async (p) => {
      if (p === 'environment.json' && failures-- > 0) throw new Error('503');
      const b = files.get(p);
      if (!b) throw new Error('404');
      return b;
    });
    expect(dec(await flaky.bytes('environment.json'))).toBe('{"id":"demo"}');
    const down = await PackageReader.open(async (p) => {
      if (p === 'environment.json') throw new Error('connection reset');
      return files.get(p)!;
    });
    const e = await down.bytes('environment.json').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ReadError);
    expect(e).not.toBeInstanceOf(IntegrityError);
    expect(String(e)).toMatch(/environment\.json" could not be read \(Error: connection reset\)/);
  });

  it('rejects manifests that are not ours or that escape the package', () => {
    const ok = {
      format: 'evactis-3dworkflow-package',
      formatVersion: 1,
      kind: 'evx',
      files: [{ path: 'a.jpg', size: 1, sha256: 'a'.repeat(64) }],
      encryption: null,
    };
    expect(() => parseManifest(JSON.stringify(ok))).not.toThrow();
    const accented = {
      ...ok,
      files: [{ ...ok.files[0], path: 'Quick start - Démarrage rapide.pdf' }],
    };
    expect(() => parseManifest(JSON.stringify(accented))).not.toThrow();
    for (const path of [
      '../x',
      '/etc/passwd',
      'a/../../b',
      'evx-manifest.json',
      'evx-manifest.sig',
      'a\\b',
    ])
      expect(() =>
        parseManifest(JSON.stringify({ ...ok, files: [{ ...ok.files[0], path }] })),
      ).toThrow(ManifestError);
    expect(() => parseManifest('{"format":"zip"}')).toThrow(/Not an EVACTIS/);
    // A web demo names the host names it opens at; nothing else is accepted there.
    const demo = (hosts: unknown) => () =>
      parseManifest(JSON.stringify({ ...ok, demo: { hosts } }));
    expect(demo(['evactis.ca', 'www.evactis.ca'])).not.toThrow();
    for (const hosts of [[], ['https://evactis.ca'], ['Evactis.ca'], ['a b'], 'evactis.ca'])
      expect(demo(hosts)).toThrow(/Invalid demo/);
    const kdf = {
      name: 'Argon2id',
      memoryKiB: 4 * 1024 * 1024,
      iterations: 2,
      parallelism: 1,
      salt: 'AA==',
    };
    expect(() =>
      parseManifest(
        JSON.stringify({
          ...ok,
          files: [...ok.files, { path: 'content/index.bin', size: 1, sha256: 'b'.repeat(64) }],
          encryption: { cipher: 'AES-256-GCM', kdf, index: 'content/index.bin' },
        }),
      ),
    ).toThrow(/Unsupported encryption/);
  });
});

describe('signatures', () => {
  it('signs the manifest; readers trust only their own keys and refuse any change', async () => {
    const files = await build();
    const r = await reader(files);
    expect(r.signer.id).toBe((await testSigningKey()).keyId);
    expect(TRUSTED_KEYS.some((k) => k.id === r.signer.id && k.test)).toBe(true);

    const reason = async (f: Map<string, Uint8Array>, trusted?: TrustedKey[]) => {
      const e = await PackageReader.open(
        async (p) => {
          const b = f.get(p);
          if (!b) throw new Error('missing');
          return b;
        },
        { trusted },
      ).catch((x: unknown) => x);
      expect(e).toBeInstanceOf(SignatureError);
      return (e as SignatureError).reason;
    };
    // Unsigned.
    const unsigned = new Map(files);
    unsigned.delete(SIGNATURE_PATH);
    expect(await reason(unsigned)).toBe('unsigned');
    // A manifest changed after signing (say, a file's hash replaced to match an edit).
    const edited = new Map(files);
    const text = dec(files.get(MANIFEST_PATH)!).replace('"producer": "test"', '"producer": "me"');
    edited.set(MANIFEST_PATH, enc(text));
    expect(await reason(edited)).toBe('invalid');
    // A key the reader does not trust: re-signed by someone else's key.
    const other = await openKeyFile(
      JSON.stringify((await createKeyFile('Someone else', 'not-evactis-key-1', LIGHT)).file),
      'not-evactis-key-1',
    );
    const resigned = new Map(files);
    resigned.set(SIGNATURE_PATH, other.sign(files.get(MANIFEST_PATH)!));
    expect(await reason(resigned)).toBe('unknown-key');
    // The same key with a forged id is still refused.
    const sig = JSON.parse(dec(resigned.get(SIGNATURE_PATH)!)) as { keyId: string };
    sig.keyId = r.signer.id;
    resigned.set(SIGNATURE_PATH, enc(JSON.stringify(sig)));
    expect(await reason(resigned)).toBe('invalid');
    // A build that does not trust the test key (a release build) refuses the package.
    expect(await reason(files, [])).toBe('unknown-key');
    expect(await reason(new Map([...files, [SIGNATURE_PATH, enc('{')]]))).toBe('invalid');
  }, 30_000);

  it('key files open only with their passphrase and are never stored in clear', async () => {
    const { file, trusted } = await createKeyFile('Evactis test', 'a long passphrase', LIGHT);
    const text = JSON.stringify(file);
    expect(trusted.id).toBe(await keyIdOf(fromBase64(trusted.publicKey)));
    await expect(openKeyFile(text, 'a wrong passphrase')).rejects.toBeInstanceOf(
      KeyPassphraseError,
    );
    const key = await openKeyFile(text, 'a long passphrase');
    const m = enc('{"x":1}\n');
    expect(verifySignature(m, key.sign(m), [trusted]).label).toBe('Evactis test');
    await expect(createKeyFile('x', 'too short', LIGHT)).rejects.toThrow(/12 characters/);
    await expect(openKeyFile('{"format":"x"}', 'a long passphrase')).rejects.toThrow(
      /not a package signing key/,
    );
  }, 30_000);

  it('saves the public half as a file that is checked when read back', async () => {
    const { trusted } = await createKeyFile('Evactis test', 'a long passphrase', LIGHT);
    const text = publicKeyFile(trusted);
    expect(text).not.toMatch(/sealed|kdf/);
    expect(await parsePublicKeyFile(text)).toEqual(trusted);
    // A bare release.json entry reads too.
    expect(await parsePublicKeyFile(JSON.stringify(trusted))).toEqual(trusted);
    const other = (await createKeyFile('x', 'a long passphrase', LIGHT)).trusted;
    const swapped = text.replace(trusted.publicKey, other.publicKey);
    await expect(parsePublicKeyFile(swapped)).rejects.toThrow(/not a package public key/);
    await expect(parsePublicKeyFile('{"format":"evactis-3dworkflow-package-key"}')).rejects.toThrow(
      /not a package public key/,
    );
    await expect(parsePublicKeyFile('not json')).rejects.toThrow(/not a package public key/);
  }, 30_000);
});

describe('passphrase encryption', () => {
  it('stores content as numbered blobs; names only in the encrypted index', async () => {
    const files = await build('correct horse battery');
    const paths = [...files.keys()].sort();
    expect(paths).toEqual([
      'content/000001.bin',
      'content/000002.bin',
      'content/index.bin',
      'evx-manifest.json',
      'evx-manifest.sig',
      'index.html',
    ]);
    const text = [...files.values()].map(dec).join('');
    expect(text).not.toContain('environment.json');
    expect(text).not.toContain('{"id":"demo"}');
    const m = parseManifest(dec(files.get(MANIFEST_PATH)!));
    expect(m.encryption).toMatchObject({
      cipher: 'AES-256-GCM',
      kdf: { name: 'Argon2id', memoryKiB: 65536 },
    });
  }, 30_000);

  it('opens with the right passphrase and refuses a wrong one', async () => {
    const files = await build('correct horse battery');
    const r = await reader(files);
    expect(r.locked).toBe(true);
    await expect(r.bytes('environment.json')).rejects.toBeInstanceOf(PassphraseError);
    await expect(r.unlock('wrong horse battery')).rejects.toBeInstanceOf(PassphraseError);
    expect(r.locked).toBe(true);
    await r.unlock('correct horse battery');
    expect(dec(await r.bytes('environment.json'))).toBe('{"id":"demo"}');
    expect([...(await r.bytes('media/lobby/a.jpg'))]).toEqual([1, 2, 3, 4]);
  }, 30_000);

  it('a swapped or altered blob fails even with the right passphrase', async () => {
    const files = await build('correct horse battery');
    const a = files.get('content/000001.bin')!;
    files.set('content/000001.bin', files.get('content/000002.bin')!);
    files.set('content/000002.bin', a);
    const r = await reader(files);
    // The manifest's hashes catch it first.
    await expect(r.unlock('correct horse battery')).resolves.toBeUndefined();
    await expect(r.bytes('environment.json')).rejects.toBeInstanceOf(IntegrityError);
  }, 30_000);

  it('WebCrypto and the pure-JavaScript fallback produce and read the same blobs', async () => {
    const key = new Uint8Array(32).fill(7);
    const viaSubtle = await seal(key, 'content/000001.bin', enc('hello'));
    (globalThis as { isSecureContext?: boolean }).isSecureContext = false;
    expect(dec(await open(key, 'content/000001.bin', viaSubtle))).toBe('hello');
    const viaNoble = await seal(key, 'content/000001.bin', enc('hello'));
    delete (globalThis as { isSecureContext?: boolean }).isSecureContext;
    expect(dec(await open(key, 'content/000001.bin', viaNoble))).toBe('hello');
    await expect(open(key, 'content/000002.bin', viaNoble)).rejects.toThrow(/decrypted/);
  });
});

/** The vector the Rust reader (crates/evx-package) is tested against, so both agree. */
describe('cross-implementation vector', () => {
  it('matches crates/evx-package/tests/vector.json', async () => {
    const v = JSON.parse(
      readFileSync(
        new URL('../../../crates/evx-package/tests/vector.json', import.meta.url),
        'utf8',
      ),
    ) as {
      passphrase: string;
      kdf: {
        name: 'Argon2id';
        memoryKiB: number;
        iterations: number;
        parallelism: number;
        salt: string;
      };
      key: string;
      name: string;
      nonce: string;
      plain: string;
      blob: string;
      signing: {
        seed: string;
        publicKey: string;
        keyId: string;
        manifest: string;
        signature: string;
      };
    };
    const key = await deriveKey(v.passphrase, v.kdf);
    expect(toHex(key)).toBe(v.key);
    const nonce = fromBase64(v.nonce);
    const body = gcm(key, nonce, enc(v.name)).encrypt(enc(v.plain));
    const blob = new Uint8Array([...nonce, ...body]);
    expect(toHex(blob)).toBe(v.blob);
    expect(dec(await open(key, v.name, blob))).toBe(v.plain);

    // Signatures: the same message prefix and key id in both readers.
    const s = v.signing;
    const pub = fromBase64(s.publicKey);
    const seed = Uint8Array.from(s.seed.match(/../g)!, (h) => parseInt(h, 16));
    expect(toBase64(ed25519.getPublicKey(seed))).toBe(s.publicKey);
    expect(await keyIdOf(pub)).toBe(s.keyId);
    const prefixed = enc(`EVACTIS 3DWORKFLOW package manifest v1\n${s.manifest}`);
    expect(toBase64(ed25519.sign(prefixed, seed))).toBe(s.signature);
    const file = enc(
      JSON.stringify({
        format: 'evactis-3dworkflow-signature',
        alg: 'Ed25519',
        keyId: s.keyId,
        signature: s.signature,
      }),
    );
    const trusted = [{ id: s.keyId, label: 'vector', publicKey: s.publicKey }];
    expect(verifySignature(enc(s.manifest), file, trusted).id).toBe(s.keyId);
  });
});
