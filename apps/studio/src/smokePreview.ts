/**
 * Smoke-test runs only (`--smoke-test … --smoke-import <panorama> --smoke-preview`):
 * measures whether the Tour preview really draws the imported panorama. The installed
 * app on Windows once showed a black preview (WebGL refused tiles from the asset
 * origin) while thumbnails looked fine; this is the check that catches it.
 */
import type { Viewer } from '@evactis-3dworkflow/viewer';

/** A pixel counts as lit when its R + G + B is above this (the clear colour is ~30). */
const LIT_SUM = 60;

/**
 * Share (0 to 1) of lit pixels in RGBA data, looking at every `step`-th pixel. An odd
 * step keeps the samples from lining up with the rows of a regular pattern.
 */
export function litShare(rgba: ArrayLike<number>, step = 7): number {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return 0;
  let lit = 0;
  let seen = 0;
  for (let p = 0; p < pixels; p += step) {
    const i = p * 4;
    if (rgba[i]! + rgba[i + 1]! + rgba[i + 2]! > LIT_SUM) lit++;
    seen++;
  }
  return lit / seen;
}

/**
 * Waits until the viewer has nothing left to load (at most `idleMs`), renders the
 * current view and returns its share of lit pixels.
 */
export async function samplePreview(v: Viewer, idleMs = 30_000): Promise<number> {
  await Promise.race([v.whenIdle(), new Promise((r) => setTimeout(r, idleMs))]);
  const frame = v.snapshot();
  const ctx = frame.getContext('2d');
  if (!ctx || frame.width === 0 || frame.height === 0) return 0;
  return litShare(ctx.getImageData(0, 0, frame.width, frame.height).data);
}
