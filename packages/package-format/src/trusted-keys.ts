/**
 * The public keys this build trusts to sign packages (ADR 0030). `keys/release.json` holds
 * Evactis's package keys (public halves only; the private keys never enter the
 * repository). `keys/test.json` is the CI/development test key: a release build swaps
 * `release-build.ts` for `release-build.release.ts` (EVX_RELEASE=1), so the test key is
 * left out of the bundle altogether; `tools/release-kit.mjs --verify` checks that it is.
 */
import release from '../keys/release.json' with { type: 'json' };
import test from '../keys/test.json' with { type: 'json' };
import { RELEASE_BUILD } from './release-build.ts';
import type { TrustedKey } from './sign.ts';

export const TRUSTED_KEYS: readonly TrustedKey[] = RELEASE_BUILD
  ? (release.keys as TrustedKey[])
  : [...(release.keys as TrustedKey[]), ...(test.keys as TrustedKey[])];
