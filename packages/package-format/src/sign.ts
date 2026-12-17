/**
 * Package signatures (ADR 0030). Every package carries `evx-manifest.sig`: an Ed25519
 * signature over its manifest's exact bytes, made with Evactis's package key. The manifest
 * lists every other file with its SHA-256, so the signature covers the whole package.
 * Readers trust only the public keys built into them (`trusted-keys.ts`), so a package
 * changed or made by anyone without the key is refused.
 *
 * The private key lives only in a key file Evactis holds offline, encrypted with a
 * passphrase (Argon2id + AES-256-GCM, as encrypted packages are). It is opened in memory
 * for one packaging run and never written anywhere else.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import {
  deriveKey,
  fromBase64,
  newKdf,
  open,
  seal,
  sha256,
  toBase64,
  toHex,
  DecryptError,
  type KdfParams,
} from './crypto.ts';

export const SIGNATURE_PATH = 'evx-manifest.sig';
export const SIGNATURE_FORMAT = 'evactis-3dworkflow-signature';
export const KEY_FILE_FORMAT = 'evactis-3dworkflow-package-key';
export const PUBLIC_KEY_FORMAT = 'evactis-3dworkflow-public-key';
/** Signed messages start with this, so the key's signatures mean nothing anywhere else. */
const CONTEXT = new TextEncoder().encode('EVACTIS 3DWORKFLOW package manifest v1\n');
/** The sealed seed's name (associated data) inside a key file. */
const SEED_NAME = 'package-signing-key';

/** A public key readers trust. */
export interface TrustedKey {
  /** First 8 bytes of the public key's SHA-256, hex. */
  id: string;
  /** Who holds it, e.g. "Evactis package key 2027". */
  label: string;
  /** Base64, 32 bytes. */
  publicKey: string;
  /** A test key: trusted only by development and CI builds, never by a release. */
  test?: boolean;
}

/** The signature file. */
export interface PackageSignature {
  format: typeof SIGNATURE_FORMAT;
  alg: 'Ed25519';
  keyId: string;
  /** Base64, 64 bytes. */
  signature: string;
}

/** The key file Evactis keeps offline. */
export interface KeyFile {
  format: typeof KEY_FILE_FORMAT;
  version: 1;
  label: string;
  keyId: string;
  publicKey: string;
  kdf: KdfParams;
  /** The 32-byte private seed, sealed with the passphrase's key (base64). */
  sealed: string;
}

/** Why a package's signature is refused. */
export class SignatureError extends Error {
  override name = 'SignatureError';
  readonly reason: 'unsigned' | 'unknown-key' | 'invalid';
  constructor(reason: SignatureError['reason']) {
    super(
      reason === 'unsigned'
        ? 'The package is not signed'
        : reason === 'unknown-key'
          ? 'The package is signed with a key this program does not trust'
          : 'The package signature does not match its manifest',
    );
    this.reason = reason;
  }
}

/** The key file's passphrase is wrong (or the file is damaged). */
export class KeyPassphraseError extends Error {
  override name = 'KeyPassphraseError';
  constructor() {
    super('This passphrase does not open the signing key');
  }
}

export async function keyIdOf(publicKey: Uint8Array): Promise<string> {
  return toHex((await sha256(publicKey)).subarray(0, 8));
}

const message = (manifest: Uint8Array) => {
  const m = new Uint8Array(CONTEXT.length + manifest.length);
  m.set(CONTEXT);
  m.set(manifest, CONTEXT.length);
  return m;
};

/** An opened signing key (in memory for one run). */
export interface SigningKey {
  keyId: string;
  label: string;
  publicKey: Uint8Array;
  /** The signature file for a manifest's exact bytes. */
  sign(manifest: Uint8Array): Uint8Array;
}

function signingKey(seed: Uint8Array, keyId: string, label: string): SigningKey {
  const publicKey = ed25519.getPublicKey(seed);
  return {
    keyId,
    label,
    publicKey,
    sign(manifest) {
      const sig: PackageSignature = {
        format: SIGNATURE_FORMAT,
        alg: 'Ed25519',
        keyId,
        signature: toBase64(ed25519.sign(message(manifest), seed)),
      };
      return new TextEncoder().encode(JSON.stringify(sig, null, 2) + '\n');
    },
  };
}

/** A new key pair, sealed into a key file with the passphrase (12 characters or more). */
export async function createKeyFile(
  label: string,
  passphrase: string,
  kdf: KdfParams = newKdf(),
): Promise<{ file: KeyFile; trusted: TrustedKey }> {
  if (passphrase.length < 12) throw new Error('The key passphrase needs at least 12 characters');
  const { secretKey: seed, publicKey } = ed25519.keygen();
  const keyId = await keyIdOf(publicKey);
  const key = await deriveKey(passphrase, kdf);
  const sealed = await seal(key, SEED_NAME, seed);
  key.fill(0);
  seed.fill(0);
  const pub = toBase64(publicKey);
  return {
    file: {
      format: KEY_FILE_FORMAT,
      version: 1,
      label,
      keyId,
      publicKey: pub,
      kdf,
      sealed: toBase64(sealed),
    },
    trusted: { id: keyId, label, publicKey: pub },
  };
}

/** Reads a key file (untrusted JSON) without opening it. */
/**
 * The public half of a new key as a small file saved beside it (`<name>.public.json`),
 * to be added to `keys/release.json` (`node tools/package-key.mjs trust <file>`). It
 * holds nothing secret.
 */
export function publicKeyFile(key: TrustedKey): string {
  const { id, label, publicKey } = key;
  return JSON.stringify({ format: PUBLIC_KEY_FORMAT, id, label, publicKey }, null, 2) + '\n';
}

/** Reads a public key file (or a bare `{id, label, publicKey}` entry) and checks its id. */
export async function parsePublicKeyFile(text: string): Promise<TrustedKey> {
  const bad = () => new Error('This is not a package public key');
  let k: Partial<TrustedKey> & { format?: string };
  try {
    k = JSON.parse(text) as typeof k;
  } catch {
    throw bad();
  }
  if (
    (k?.format !== undefined && k.format !== PUBLIC_KEY_FORMAT) ||
    typeof k.id !== 'string' ||
    typeof k.label !== 'string' ||
    typeof k.publicKey !== 'string'
  )
    throw bad();
  let bytes: Uint8Array;
  try {
    bytes = fromBase64(k.publicKey);
  } catch {
    throw bad();
  }
  if (bytes.length !== 32 || (await keyIdOf(bytes)) !== k.id) throw bad();
  return { id: k.id, label: k.label, publicKey: k.publicKey };
}

export function parseKeyFile(text: string): KeyFile {
  let k: KeyFile;
  try {
    k = JSON.parse(text) as KeyFile;
  } catch {
    throw new Error('This is not a package signing key');
  }
  if (
    k?.format !== KEY_FILE_FORMAT ||
    k.version !== 1 ||
    typeof k.label !== 'string' ||
    !/^[0-9a-f]{16}$/.test(k.keyId) ||
    typeof k.publicKey !== 'string' ||
    typeof k.sealed !== 'string' ||
    k.kdf?.name !== 'Argon2id' ||
    typeof k.kdf.salt !== 'string' ||
    ![k.kdf.memoryKiB, k.kdf.iterations, k.kdf.parallelism].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    k.kdf.memoryKiB > 1024 * 1024 ||
    k.kdf.iterations > 64 ||
    k.kdf.parallelism > 16
  )
    throw new Error('This is not a package signing key');
  return k;
}

/** Opens a key file with its passphrase; throws KeyPassphraseError for a wrong one. */
export async function openKeyFile(
  text: string,
  passphrase: string,
  onProgress?: (fraction: number) => void,
): Promise<SigningKey> {
  const k = parseKeyFile(text);
  const key = await deriveKey(passphrase, k.kdf, onProgress);
  let seed: Uint8Array;
  try {
    seed = await open(key, SEED_NAME, fromBase64(k.sealed));
  } catch (e) {
    if (e instanceof DecryptError) throw new KeyPassphraseError();
    throw e;
  } finally {
    key.fill(0);
  }
  const s = signingKey(seed, k.keyId, k.label);
  if (toBase64(s.publicKey) !== k.publicKey || (await keyIdOf(s.publicKey)) !== k.keyId)
    throw new Error('This signing key file is damaged');
  return s;
}

/**
 * Checks a package's signature file against its manifest bytes; returns the trusted key
 * that signed it, or throws SignatureError.
 */
export function verifySignature(
  manifest: Uint8Array,
  signature: Uint8Array | null,
  trusted: readonly TrustedKey[],
): TrustedKey {
  if (!signature) throw new SignatureError('unsigned');
  let s: PackageSignature;
  try {
    s = JSON.parse(new TextDecoder().decode(signature)) as PackageSignature;
  } catch {
    throw new SignatureError('invalid');
  }
  if (s?.format !== SIGNATURE_FORMAT || s.alg !== 'Ed25519' || typeof s.signature !== 'string')
    throw new SignatureError('invalid');
  const key = trusted.find((k) => k.id === s.keyId);
  if (!key) throw new SignatureError('unknown-key');
  let ok = false;
  try {
    const sig = fromBase64(s.signature);
    ok =
      sig.length === 64 &&
      ed25519.verify(sig, message(manifest), fromBase64(key.publicKey), { zip215: false });
  } catch {
    ok = false;
  }
  if (!ok) throw new SignatureError('invalid');
  return key;
}
