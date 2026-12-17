/**
 * The TEST signing key, for tests, e2e fixtures and CI packaging only (ADR 0030). Its
 * private half is public in this repository; release builds never trust it. Import it
 * from `@evactis-3dworkflow/package-format/test-key`, never from shipped code.
 */
import keyFile from '../keys/test-signing-key.json' with { type: 'json' };
import { openKeyFile, type SigningKey } from './sign.ts';

export const TEST_KEY_PASSPHRASE = 'evactis-test-signing-key';
export const TEST_KEY_FILE = JSON.stringify(keyFile);

let opened: Promise<SigningKey> | undefined;
export function testSigningKey(): Promise<SigningKey> {
  return (opened ??= openKeyFile(TEST_KEY_FILE, TEST_KEY_PASSPHRASE));
}
