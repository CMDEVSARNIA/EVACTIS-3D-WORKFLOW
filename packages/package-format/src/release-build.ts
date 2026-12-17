/**
 * Development and CI builds: the test signing key is trusted. Release builds replace this
 * module with `release-build.release.ts` (see `trusted-keys.ts`).
 */
export const RELEASE_BUILD: boolean = false;
