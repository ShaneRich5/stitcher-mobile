/**
 * Photo in Photo: one frame as a list of draw operations.
 *
 * PORTED FROM THE WEB APP (ShaneRich5/stitcher, src/lib/pip.ts, `drawPipFrame` and `drawScene`).
 * The web draws straight onto a canvas with save/clip/transform; here the same recursion returns
 * what it would draw (see ./frame-ops.ts), so the RN preview and the native MP4 exporter paint the
 * exact same list. The canvas transform is tracked as a scale `k` plus an offset (the web only
 * ever scales and translates), and each clip is intersected with the clips above it.
 *
 * When `drawPipFrame` changes on the web, change `pipFramePlan` the same way and port its test.
 */
import { frameRect, intersectRect, parseColor, type DrawOp, type FrameRect } from './frame-ops';
import {
  clampInset,
  exportFrameCount,
  insetRect,
  photoBox,
  pipDurationMs,
  pipFrameTimes,
  pipViewAt,
  PIP_MAX_DEPTH,
  windowContent,
  windowOwner,
  type PipDoc,
} from './pip';
import { buildVideoSpec, type VideoSource, type VideoSpec } from './video-spec';

/** The web's soft window shadow: this many stacked fills, each this color. */
export const PIP_SHADOW_LAYERS = 5;
export const PIP_SHADOW_COLOR = 'rgba(0, 0, 0, 0.065)';

/** Canvas-style placement: a point p of the scene lands at k * p + (x, y) in the output. */
type Placement = { k: number; x: number; y: number };

function place(t: Placement, r: FrameRect): FrameRect {
  return { x: t.k * r.x + t.x, y: t.k * r.y + t.y, width: t.k * r.width, height: t.k * r.height };
}

/**
 * Every operation that draws `doc` at `timeMs`, in paint order, in output pixels.
 * `hasImage` says which photos are loaded; a missing one is skipped (its background still fills),
 * as on the web.
 */
export function pipFramePlan(doc: PipDoc, timeMs: number, hasImage: (imageId: string) => boolean = () => true): DrawOp[] {
  const { width, height } = doc;
  const frame = frameRect(width, height);
  const background = parseColor(doc.background);
  const shadow = parseColor(PIP_SHADOW_COLOR);
  const ops: DrawOp[] = [{ kind: 'fill', rect: frame, clip: frame, color: background, role: 'background', depth: 0 }];

  const view = pipViewAt(doc, timeMs);
  if (!view) return ops;

  // Web: clip to the frame, then transform(k, 0, 0, k, -view.x * width * k, -view.y * height * k).
  const k = 1 / view.m;
  scene(view.scene, 0, { k, x: -view.x * width * k, y: -view.y * height * k }, frame);
  return ops;

  // Web `drawScene`: photo `index`'s frame, its window, and (recursively) what's inside it.
  // `t.k` is the web's `screenScale`: output pixels per scene unit.
  function scene(index: number, depth: number, t: Placement, clip: FrameRect): void {
    const item = doc.items[index];
    if (!item) return;
    ops.push({ kind: 'fill', rect: place(t, frame), clip, color: background, role: 'background', depth });
    if (hasImage(item.imageId)) {
      const box = photoBox(item, width, height, doc.fit);
      ops.push({ kind: 'image', imageId: item.imageId, rect: place(t, box), clip, opacity: 1, depth });
    }
    const owner = windowOwner(doc, index);
    const content = windowContent(doc, index);
    if (owner === null || content === null || depth >= PIP_MAX_DEPTH) return;
    const inset = clampInset(doc.items[owner]!.inset);
    // Stop once the window would be under two pixels on screen (a loop nests forever otherwise).
    if (t.k * inset.scale * Math.max(width, height) < 2) return;
    const r = insetRect(inset, width, height);
    if (doc.insetShadow) {
      // Drawn under the parent's clip, before clipping to the window, as on the web.
      const pad = Math.min(r.width, r.height) * 0.035;
      for (let i = PIP_SHADOW_LAYERS; i >= 1; i--) {
        const spread = (pad * i) / PIP_SHADOW_LAYERS;
        const rect = { x: r.x - spread, y: r.y - spread + pad * 0.5, width: r.width + 2 * spread, height: r.height + 2 * spread };
        ops.push({ kind: 'fill', rect: place(t, rect), clip, color: shadow, role: 'shadow', depth });
      }
    }
    const inner = intersectRect(clip, place(t, r));
    // Web: clip to the window, then transform(scale, 0, 0, scale, r.x, r.y).
    scene(content, depth + 1, { k: t.k * inset.scale, x: t.k * r.x + t.x, y: t.k * r.y + t.y }, inner);
  }
}

/** The plan for every frame an export renders: frame `i` is `pipFramePlan` at `pipFrameTimes(doc)[i]`. */
export function pipVideoFrames(doc: PipDoc, hasImage?: (imageId: string) => boolean): DrawOp[][] {
  return pipFrameTimes(doc).map((t) => pipFramePlan(doc, t, hasImage));
}

/** Which export frame the preview shows at `timeMs`: the last one at or before it. */
export function pipFrameIndexAt(doc: PipDoc, timeMs: number): number {
  const count = exportFrameCount(pipDurationMs(doc), doc.fps);
  const i = Math.floor((Math.max(0, timeMs) * doc.fps) / 1000 + 1e-9);
  return Math.min(count - 1, Math.max(0, i));
}

/** The native encoder's spec for `doc`: exactly `pipFrameTimes(doc)` frames, photos from `sources`. */
export function pipVideoSpec(doc: PipDoc, sources: Record<string, VideoSource>): VideoSpec {
  const frames = pipVideoFrames(doc, (imageId) => imageId in sources);
  return buildVideoSpec({ width: doc.width, height: doc.height, fps: doc.fps, frames, sources });
}
