/**
 * Small, pure geometry helpers shared by the tools. No React Native here, so everything is
 * unit-testable with plain Jest (see geometry.test.ts).
 */

export type Size = { width: number; height: number };
export type Rect = { x: number; y: number; width: number; height: number };
/** A point as fractions (0–1) of something's width and height. 0.5, 0.5 is the center. */
export type Focus = { x: number; y: number };

export const CENTER: Focus = { x: 0.5, y: 0.5 };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The size an image really has on screen, given its EXIF orientation (1–8).
 * Orientations 5–8 are rotated a quarter turn, so width and height swap. Phones store most
 * portrait photos as landscape pixels plus orientation 6, which is why this matters.
 * Unknown or missing values are treated as 1 (as stored).
 */
export function orientedSize(width: number, height: number, orientation?: number | null): Size {
  const quarterTurn = orientation === 5 || orientation === 6 || orientation === 7 || orientation === 8;
  return quarterTurn ? { width: height, height: width } : { width, height };
}

/**
 * The part of a `source` image that covers a box of `target`'s shape (aspect ratio), as large
 * as the source allows, positioned by `focus` across the part that gets cropped away.
 * Returned in the source's own pixels. This is "object-fit: cover", seen from the source side.
 */
export function coverCrop(source: Size, target: Size, focus: Focus = CENTER): Rect {
  const sw = Math.max(1, source.width);
  const sh = Math.max(1, source.height);
  const targetRatio = Math.max(1e-9, target.width) / Math.max(1e-9, target.height);
  let width = sw;
  let height = sw / targetRatio;
  if (height > sh) {
    height = sh;
    width = sh * targetRatio;
  }
  const fx = clamp(Number.isFinite(focus.x) ? focus.x : 0.5, 0, 1);
  const fy = clamp(Number.isFinite(focus.y) ? focus.y : 0.5, 0, 1);
  return { x: (sw - width) * fx, y: (sh - height) * fy, width, height };
}

/**
 * Split the span [start, start + length] into `parts` integer pieces that share edges exactly:
 * each edge is rounded once, so neighbors never overlap or leave a 1px gap.
 */
export function splitEdges(start: number, length: number, parts: number): number[] {
  const n = Math.max(1, Math.floor(parts));
  return Array.from({ length: n + 1 }, (_, k) => Math.round(start + (k * length) / n));
}
