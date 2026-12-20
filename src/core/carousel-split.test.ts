import { carouselSplitError, estimateExportBytes, MAX_SLIDES, planCarouselSplit, slideFileName, type CarouselSplitInput } from './carousel-split';
import { FORMAT_PRESETS } from './formats';

const portrait = { width: 1080, height: 1350 };
/** A typical iPhone photo after orientation: 4032 × 3024 landscape. */
const landscapePhoto = { width: 4032, height: 3024 };

const base: CarouselSplitInput = { source: landscapePhoto, slide: portrait, count: 3 };

describe('slideFileName', () => {
  it('matches the web app: slide-01.jpg, and slide-01_r1_c2.png per grid cell', () => {
    expect(slideFileName(0, 3, 'jpeg')).toBe('slide-01.jpg');
    expect(slideFileName(0, 3, 'png', { row: 0, col: 1 })).toBe('slide-01_r1_c2.png');
    expect(slideFileName(9, 10, 'jpeg')).toBe('slide-10.jpg');
  });

  it('sorts correctly in Files and Photos (padded to at least two digits)', () => {
    const names = Array.from({ length: 12 }, (_, i) => slideFileName(i, 12, 'jpeg'));
    expect([...names].sort()).toEqual(names);
  });
});

describe('planCarouselSplit', () => {
  it('makes one tile per slide, each at the slide size', () => {
    const plan = planCarouselSplit(base);
    expect(plan.tiles.map((t) => t.fileName)).toEqual(['slide-01.jpg', 'slide-02.jpg', 'slide-03.jpg']);
    plan.tiles.forEach((t) => expect(t.output).toEqual(portrait));
  });

  it('crops slides edge to edge, with no gap or overlap, inside the photo', () => {
    const { tiles, rowCrop } = planCarouselSplit({ ...base, count: 7 });
    tiles.slice(1).forEach((t, i) => expect(t.crop.x).toBe(tiles[i]!.crop.x + tiles[i]!.crop.width));
    const first = tiles[0]!;
    const last = tiles[tiles.length - 1]!;
    expect(first.crop.x).toBe(Math.round(rowCrop.x));
    expect(last.crop.x + last.crop.width).toBe(Math.round(rowCrop.x + rowCrop.width));
    tiles.forEach((t) => {
      expect(t.crop.x).toBeGreaterThanOrEqual(0);
      expect(t.crop.y).toBeGreaterThanOrEqual(0);
      expect(t.crop.x + t.crop.width).toBeLessThanOrEqual(landscapePhoto.width);
      expect(t.crop.y + t.crop.height).toBeLessThanOrEqual(landscapePhoto.height);
      [t.crop.x, t.crop.y, t.crop.width, t.crop.height].forEach((n) => expect(Number.isInteger(n)).toBe(true));
    });
  });

  it('keeps each crop within a pixel of the slide shape, so nothing looks stretched', () => {
    for (const f of FORMAT_PRESETS) {
      const { tiles } = planCarouselSplit({ source: landscapePhoto, slide: f, count: 3 });
      tiles.forEach((t) => {
        const expectedWidth = t.crop.height * (f.width / f.height);
        expect(Math.abs(t.crop.width - expectedWidth)).toBeLessThanOrEqual(1.5);
      });
    }
  });

  it('uses the focus to pick which part of a too-wide photo shows', () => {
    const wide = { width: 12000, height: 1350 };
    const left = planCarouselSplit({ ...base, source: wide, focus: { x: 0, y: 0.5 } });
    const right = planCarouselSplit({ ...base, source: wide, focus: { x: 1, y: 0.5 } });
    expect(left.tiles[0]!.crop.x).toBe(0);
    const lastRight = right.tiles[right.tiles.length - 1]!;
    expect(lastRight.crop.x + lastRight.crop.width).toBe(12000);
  });

  it('cuts each slide into a profile grid, row by row, sharing edges', () => {
    const { tiles } = planCarouselSplit({ ...base, count: 2, grid: { cols: 3, rows: 2 }, format: 'png' });
    expect(tiles).toHaveLength(12);
    expect(tiles.slice(0, 4).map((t) => t.fileName)).toEqual([
      'slide-01_r1_c1.png',
      'slide-01_r1_c2.png',
      'slide-01_r1_c3.png',
      'slide-01_r2_c1.png',
    ]);
    // Output cells use the web's cutCell rounding: 1080 / 3 = 360, 1350 / 2 = 675.
    tiles.forEach((t) => expect(t.output).toEqual({ width: 360, height: 675 }));
    // Row 2 starts where row 1 ends, in the source too.
    const r1 = tiles.find((t) => t.slide === 0 && t.row === 0 && t.col === 0)!;
    const r2 = tiles.find((t) => t.slide === 0 && t.row === 1 && t.col === 0)!;
    expect(r2.crop.y).toBe(r1.crop.y + r1.crop.height);
  });

  it('flags a photo that would be stretched (low resolution)', () => {
    expect(planCarouselSplit(base).lowRes).toBe(false);
    const small = planCarouselSplit({ ...base, source: { width: 800, height: 600 }, count: 5 });
    expect(small.upscale).toBeGreaterThan(1.5);
    expect(small.lowRes).toBe(true);
  });

  it('explains settings that cannot be exported', () => {
    expect(carouselSplitError(base)).toBeNull();
    expect(carouselSplitError({ ...base, count: 0 })).toMatch(/1 to 20 slides/);
    expect(carouselSplitError({ ...base, count: MAX_SLIDES + 1 })).toMatch(/1 to 20 slides/);
    expect(carouselSplitError({ ...base, count: 2.5 })).toMatch(/slides/);
    expect(carouselSplitError({ ...base, grid: { cols: 5, rows: 1 } })).toMatch(/grid/);
    expect(carouselSplitError({ ...base, source: { width: 0, height: 100 } })).toMatch(/no size/);
    expect(() => planCarouselSplit({ ...base, count: 0 })).toThrow(/slides/);
  });

  it('refuses to split a tiny photo into zero-pixel crops', () => {
    expect(() =>
      planCarouselSplit({ ...base, source: { width: 8, height: 8 }, count: 20, grid: { cols: 4, rows: 4 } }),
    ).toThrow(/too small/);
  });
});

describe('estimateExportBytes', () => {
  it('scales with pixels, and PNG costs more than JPEG', () => {
    const plan = planCarouselSplit(base);
    expect(estimateExportBytes(plan, 'jpeg')).toBe(3 * 1080 * 1350);
    expect(estimateExportBytes(plan, 'png')).toBe(4 * 3 * 1080 * 1350);
  });
});
