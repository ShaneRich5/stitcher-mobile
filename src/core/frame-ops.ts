/**
 * Draw operations: a frame described as data instead of drawn.
 *
 * The web app draws each video frame straight onto a <canvas>. The phone has two renderers for
 * the same frame, the on-screen preview (React Native views) and the MP4 exporter (CoreGraphics in
 * a native module), so a tool first turns "the doc at time t" into a flat list of these ops, and
 * both renderers just paint the list in order. Same list, same picture: preview == export.
 *
 * Every op is axis-aligned (tools only scale and move photos, never rotate them), so a rectangle
 * and a rectangular clip describe it completely, and nested clips are just their intersection.
 * Coordinates are output pixels, origin top-left, y down (like the canvas and like RN layout).
 *
 * Generic on purpose: Photo in Photo (#8) emits fills and images; Collage Maker (#2) can emit the
 * same ops with `opacity` for its fades and reuse both renderers.
 */

export type FrameRect = { x: number; y: number; width: number; height: number };

/** A color as numbers: `r`, `g`, `b` 0–255 and `a` (alpha) 0–1. */
export type Rgba = { r: number; g: number; b: number; a: number };

export type FillOp = {
  kind: 'fill';
  /** The area to fill, before clipping. */
  rect: FrameRect;
  /** Only the part of `rect` inside this is painted. */
  clip: FrameRect;
  color: Rgba;
  /** What the fill is for. Renderers ignore it; it makes plans readable and testable. */
  role: 'background' | 'shadow';
  /** How many windows deep this op sits (0 = the frame the camera is on). */
  depth: number;
};

export type ImageOp = {
  kind: 'image';
  /** Which photo (the tool's image id, resolved to a file by the renderer). */
  imageId: string;
  /** Where the whole photo is drawn (stretched to exactly this box), before clipping. */
  rect: FrameRect;
  clip: FrameRect;
  /** 0–1. Photo in Photo always uses 1; Collage fades use less. */
  opacity: number;
  depth: number;
};

export type DrawOp = FillOp | ImageOp;

// ---------- rectangles ----------

export function frameRect(width: number, height: number): FrameRect {
  return { x: 0, y: 0, width, height };
}

/** The overlap of two rectangles; zero-sized (never negative) when they don't overlap. */
export function intersectRect(a: FrameRect, b: FrameRect): FrameRect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

export function isEmptyRect(r: FrameRect): boolean {
  return !(r.width > 0 && r.height > 0);
}

/** The part of an op that actually shows: its rect inside its clip. */
export function visibleRect(op: DrawOp): FrameRect {
  return intersectRect(op.rect, op.clip);
}

/** Whether painting `op` changes any pixel. Renderers may skip the rest. */
export function isVisible(op: DrawOp): boolean {
  if (isEmptyRect(visibleRect(op))) return false;
  return op.kind === 'fill' ? op.color.a > 0 : op.opacity > 0;
}

// ---------- colors ----------

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };

function clampNumber(n: number, min: number, max: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

/**
 * Parse the CSS colors the tools use: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb(…)`,
 * `rgba(…)` and `transparent`. Anything else is black, the docs' default background.
 */
export function parseColor(css: string): Rgba {
  const s = css.trim().toLowerCase();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3,8})$/.exec(s)?.[1];
  if (hex && [3, 4, 6, 8].includes(hex.length)) {
    const short = hex.length <= 4;
    const parts = short ? hex.split('').map((c) => c + c) : hex.match(/../g)!;
    const [r, g, b, a = 'ff'] = parts as [string, string, string, string?];
    return { r: parseInt(r, 16), g: parseInt(g, 16), b: parseInt(b, 16), a: Math.round((parseInt(a, 16) / 255) * 1000) / 1000 };
  }
  const fn = /^rgba?\(([^)]*)\)$/.exec(s)?.[1];
  if (fn) {
    const nums = fn.split(/[\s,/]+/).filter(Boolean).map(Number);
    if (nums.length >= 3 && nums.every(Number.isFinite)) {
      return {
        r: clampNumber(Math.round(nums[0]!), 0, 255),
        g: clampNumber(Math.round(nums[1]!), 0, 255),
        b: clampNumber(Math.round(nums[2]!), 0, 255),
        a: nums.length > 3 ? clampNumber(nums[3]!, 0, 1) : 1,
      };
    }
  }
  return { ...BLACK };
}

/** Back to CSS, for React Native styles. */
export function toCss(color: Rgba): string {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${color.a})`;
}
