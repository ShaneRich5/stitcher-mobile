import { coverCrop, orientedSize, splitEdges } from './geometry';

describe('orientedSize', () => {
  it('swaps width and height for the rotated EXIF orientations (5–8)', () => {
    // An iPhone portrait photo: stored 4032 × 3024 with orientation 6.
    expect(orientedSize(4032, 3024, 6)).toEqual({ width: 3024, height: 4032 });
    for (const o of [5, 7, 8]) expect(orientedSize(400, 300, o)).toEqual({ width: 300, height: 400 });
  });

  it('keeps the stored size for orientations 1–4 and missing values', () => {
    for (const o of [1, 2, 3, 4, undefined, null, 0, 99]) {
      expect(orientedSize(400, 300, o)).toEqual({ width: 400, height: 300 });
    }
  });
});

describe('coverCrop', () => {
  it('crops the sides of a wide photo for a tall box, centered by default', () => {
    expect(coverCrop({ width: 4000, height: 3000 }, { width: 1080, height: 1350 })).toEqual({
      x: 800,
      y: 0,
      width: 2400,
      height: 3000,
    });
  });

  it('moves the crop with the focus, and never leaves the photo', () => {
    const left = coverCrop({ width: 4000, height: 3000 }, { width: 1, height: 1 }, { x: 0, y: 0.5 });
    const right = coverCrop({ width: 4000, height: 3000 }, { width: 1, height: 1 }, { x: 1, y: 0.5 });
    expect(left.x).toBe(0);
    expect(right.x + right.width).toBe(4000);
    const wild = coverCrop({ width: 4000, height: 3000 }, { width: 1, height: 1 }, { x: 7, y: NaN });
    expect(wild.x + wild.width).toBeLessThanOrEqual(4000);
    expect(wild.y).toBe(0);
  });

  it('keeps the target aspect ratio', () => {
    const c = coverCrop({ width: 3024, height: 4032 }, { width: 3240, height: 1350 });
    expect(c.width / c.height).toBeCloseTo(3240 / 1350, 9);
    expect(c.width).toBe(3024);
  });
});

describe('splitEdges', () => {
  it('gives integer edges that start and end at the rounded span', () => {
    const edges = splitEdges(10.4, 1000, 3);
    expect(edges).toEqual([10, 344, 677, 1010]);
    edges.forEach((e) => expect(Number.isInteger(e)).toBe(true));
  });

  it('never gaps or overlaps: piece widths add up to the whole', () => {
    const edges = splitEdges(0, 1081, 7);
    const widths = edges.slice(1).map((e, i) => e - edges[i]!);
    expect(widths.reduce((a, b) => a + b, 0)).toBe(1081);
    widths.forEach((w) => expect(Math.abs(w - 1081 / 7)).toBeLessThanOrEqual(1));
  });
});
