/**
 * Carousel: split one photo across N slides (and optionally cut each slide into a profile grid).
 *
 * This is the mobile MVP of the web app's "Split" flow: one photo, filling the whole row of
 * slides, positioned by a focus point. The plan says, for every output file, which pixels of the
 * source to crop and what size to save it at. The native side (expo-image-manipulator or a
 * custom renderer) just follows the plan, so all the math is tested here.
 *
 * Matches the web app (ShaneRich5/stitcher):
 * - file names: `slide-01.jpg`, or `slide-01_r1_c2.jpg` per grid cell (export-carousel.ts)
 * - grid cells round their edges like `cutCell` (export-carousel.ts)
 * - MAX_SLIDES = 20 and LOW_RES_UPSCALE = 1.5 (carousel.ts)
 */
import { coverCrop, splitEdges, type Focus, type Rect, type Size, CENTER } from './geometry';

export const MAX_SLIDES = 20;
export const MAX_GRID = 4;
/** Above this, the export invents pixels and looks soft (same threshold as the web). */
export const LOW_RES_UPSCALE = 1.5;

export type ImageFormat = 'jpeg' | 'png';

export type CarouselSplitInput = {
  /** The photo's displayed size (after EXIF orientation: see `orientedSize`). */
  source: Size;
  /** One slide's size in pixels, e.g. 1080 × 1350 for 4:5. */
  slide: Size;
  count: number;
  /** Profile-grid cut per slide; 1 × 1 means one file per slide. */
  grid?: { cols: number; rows: number };
  /** Where the crop centers when the photo is wider/taller than the row. Default: center. */
  focus?: Focus;
  format?: ImageFormat;
};

export type CarouselTile = {
  slide: number;
  /** 0-based row and column within the slide's grid. */
  row: number;
  col: number;
  /** Integer pixels of the source to crop. Neighboring tiles share edges exactly. */
  crop: Rect;
  /** The size to save this tile at. */
  output: Size;
  fileName: string;
};

export type CarouselSplitPlan = {
  tiles: CarouselTile[];
  /** The part of the source the whole row shows, before rounding. */
  rowCrop: Rect;
  /** Output pixels per source pixel. Above 1 the photo is stretched. */
  upscale: number;
  lowRes: boolean;
};

/** Why these settings can't be exported, or null when they can. */
export function carouselSplitError(input: CarouselSplitInput): string | null {
  const { source, slide, count } = input;
  const grid = input.grid ?? { cols: 1, rows: 1 };
  if (!(source.width >= 1 && source.height >= 1)) return 'The photo has no size. Try importing it again';
  if (!(slide.width >= 1 && slide.height >= 1)) return 'Choose a slide format';
  if (!Number.isInteger(count) || count < 1 || count > MAX_SLIDES) return `Use 1 to ${MAX_SLIDES} slides`;
  for (const n of [grid.cols, grid.rows]) {
    if (!Number.isInteger(n) || n < 1 || n > MAX_GRID) return `A grid can be 1 to ${MAX_GRID} cells each way`;
  }
  return null;
}

/** `slide-01.jpg` or `slide-01_r1_c2.jpg`; numbers are padded to at least two digits. */
export function slideFileName(
  slide: number,
  count: number,
  format: ImageFormat,
  cell?: { row: number; col: number },
): string {
  const pad = Math.max(2, String(count).length);
  const name = `slide-${String(slide + 1).padStart(pad, '0')}`;
  const ext = format === 'png' ? 'png' : 'jpg';
  return cell ? `${name}_r${cell.row + 1}_c${cell.col + 1}.${ext}` : `${name}.${ext}`;
}

export function planCarouselSplit(input: CarouselSplitInput): CarouselSplitPlan {
  const error = carouselSplitError(input);
  if (error) throw new Error(error);

  const { source, slide, count } = input;
  const grid = input.grid ?? { cols: 1, rows: 1 };
  const format = input.format ?? 'jpeg';
  const row: Size = { width: slide.width * count, height: slide.height };
  const rowCrop = coverCrop(source, row, input.focus ?? CENTER);
  const upscale = row.width / rowCrop.width;

  // Source edges: every slide edge and every grid line, each rounded once.
  const xEdges = splitEdges(rowCrop.x, rowCrop.width, count * grid.cols);
  const yEdges = splitEdges(rowCrop.y, rowCrop.height, grid.rows);
  // Output edges inside one slide, rounded the way the web's cutCell does.
  const outX = splitEdges(0, slide.width, grid.cols);
  const outY = splitEdges(0, slide.height, grid.rows);
  const single = grid.cols * grid.rows === 1;

  const tiles: CarouselTile[] = [];
  for (let s = 0; s < count; s++) {
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const k = s * grid.cols + c;
        tiles.push({
          slide: s,
          row: r,
          col: c,
          crop: { x: xEdges[k]!, y: yEdges[r]!, width: xEdges[k + 1]! - xEdges[k]!, height: yEdges[r + 1]! - yEdges[r]! },
          output: { width: outX[c + 1]! - outX[c]!, height: outY[r + 1]! - outY[r]! },
          fileName: slideFileName(s, count, format, single ? undefined : { row: r, col: c }),
        });
      }
    }
  }
  if (tiles.some((t) => t.crop.width < 1 || t.crop.height < 1)) {
    throw new Error('This photo is too small to split that many ways');
  }
  return { tiles, rowCrop, upscale, lowRes: upscale > LOW_RES_UPSCALE };
}

/**
 * A generous guess at the bytes an export writes, for the free-space check before it starts.
 * JPEG at quality ~0.92 runs well under 1 byte per pixel; PNG can approach 3–4.
 */
export function estimateExportBytes(plan: Pick<CarouselSplitPlan, 'tiles'>, format: ImageFormat = 'jpeg'): number {
  const perPixel = format === 'png' ? 4 : 1;
  return plan.tiles.reduce((sum, t) => sum + t.output.width * t.output.height * perPixel, 0);
}
