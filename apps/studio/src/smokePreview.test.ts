import { describe, expect, it } from 'vitest';
import { litShare } from './smokePreview.ts';

/** RGBA data of `n` pixels, each from `colour(i)`. */
function pixels(n: number, colour: (i: number) => [number, number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) out.set([...colour(i), 255], i * 4);
  return out;
}

describe('litShare (Studio smoke preview check)', () => {
  it('reads the viewer clear colour and black as unlit', () => {
    expect(litShare(pixels(1000, () => [10, 10, 10]))).toBe(0);
    expect(litShare(pixels(1000, () => [0, 0, 0]))).toBe(0);
  });

  it('reads a drawn panorama as lit', () => {
    expect(litShare(pixels(1000, () => [200, 40, 90]))).toBe(1);
    // Dark but drawn (a dim room) still counts.
    expect(litShare(pixels(1000, () => [30, 25, 20]))).toBe(1);
  });

  it('measures a partly drawn frame', () => {
    const half = litShare(
      pixels(7000, (i) => (i < 3500 ? [255, 255, 255] : [10, 10, 10])),
      1,
    );
    expect(half).toBe(0.5);
    const sampled = litShare(pixels(7000, (i) => (i < 3500 ? [255, 255, 255] : [10, 10, 10])));
    expect(sampled).toBeCloseTo(0.5, 2);
  });

  it('is zero for an empty frame', () => {
    expect(litShare(new Uint8ClampedArray(0))).toBe(0);
  });
});
