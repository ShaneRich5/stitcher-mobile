/**
 * Building the GIF's frames: which frame plays when (and for how long), where each photo sits in
 * the output, and the pixel work that letterboxes it onto the background.
 *
 * `fitContain` is PORTED FROM THE WEB APP (ShaneRich5/stitcher, src/lib/draw-frame.ts) and
 * `playbackSteps` from src/lib/encode-gif.ts, so a frame lands on the same pixels and holds for
 * the same time on both. The web draws with a canvas (`drawFrame`); the phone has no canvas in
 * JavaScript, so `letterboxFrame` does the same fill-then-draw on raw RGBA bytes. The scaling
 * itself happens natively (expo-image-manipulator) before the pixels get here.
 *
 * Pure TypeScript: no React Native or Expo, so it's all unit-tested.
 */
import { frameDurations, outputSize, type GifDoc, type GifFrame } from './gif-doc';

/** Raw pixels, 4 bytes per pixel (red, green, blue, alpha), rows top to bottom. */
export type RgbaImage = { width: number; height: number; data: Uint8Array };

/** The largest box of the source's shape that fits in `boxW` × `boxH`, centred, in whole pixels. */
export function fitContain(
  srcW: number,
  srcH: number,
  boxW: number,
  boxH: number,
): { width: number; height: number; x: number; y: number } {
  const scale = Math.min(boxW / srcW, boxH / srcH);
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  return {
    width,
    height,
    x: Math.round((boxW - width) / 2),
    y: Math.round((boxH - height) / 2),
  };
}

// ---------- timing ----------

/** One frame and how long it is held, in playback order. */
export type PlaybackStep<T> = { frame: T; delayMs: number };

/**
 * Pair each frame with its delay, put them in playback order, then add `holdLastMs` to whichever
 * frame ends up last. Delays are paired before reversing, so they travel with their own frame.
 * (Web: `playbackSteps` in encode-gif.ts, made generic over the frame type.)
 */
export function playbackSteps<T>(opts: {
  frames: T[];
  delayMs: number;
  frameDelaysMs?: (number | undefined)[];
  reverse?: boolean;
  holdLastMs?: number;
}): PlaybackStep<T>[] {
  const base = Math.max(20, Math.round(opts.delayMs));
  const steps: PlaybackStep<T>[] = opts.frames.map((frame, i) => {
    const own = opts.frameDelaysMs?.[i];
    return { frame, delayMs: own === undefined ? base : Math.max(20, Math.round(own)) };
  });
  if (opts.reverse) steps.reverse();

  const hold = Math.max(0, Math.round(opts.holdLastMs ?? 0));
  const last = steps.length - 1;
  if (hold && last >= 0) {
    steps[last] = { ...steps[last]!, delayMs: steps[last]!.delayMs + hold };
  }
  return steps;
}

/** The export's steps for a doc, called exactly as the web's GIF tool calls the encoder. */
export function gifExportSteps(doc: GifDoc): PlaybackStep<GifFrame>[] {
  return playbackSteps({
    frames: doc.frames,
    delayMs: doc.delayMs,
    frameDelaysMs: frameDurations(doc),
    reverse: doc.reverse,
    holdLastMs: doc.holdLastMs,
  });
}

/**
 * GIFs store delays in hundredths of a second, so every delay is rounded to 10 ms (gifenc does
 * `Math.round(ms / 10)`). The preview uses the exact milliseconds; the file can be up to 5 ms off
 * per frame. Below 2 (20 ms) most viewers slow the frame to 100 ms; our minimum is 40 ms.
 */
export function gifDelayCs(ms: number): number {
  return Math.round(ms / 10);
}

/** GIF's loop count: 0 = forever, -1 = no loop block, so it plays once. */
export function gifRepeat(doc: GifDoc): number {
  return doc.loopOnce ? -1 : 0;
}

// ---------- pixels ----------

/** `#rgb` or `#rrggbb` → [r, g, b]. Anything else is black, like a canvas given a bad color. */
export function parseHexColor(color: string): [number, number, number] {
  const hex = color.trim().replace(/^#/, '');
  const full = /^[0-9a-f]{3}$/i.test(hex) ? hex.replace(/./g, (c) => c + c) : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return [0, 0, 0];
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Fill an `outW` × `outH` frame with the background, then put `photo` at (`x`, `y`), blending any
 * transparency onto the background. Like the web's `drawFrame`, minus the scaling: `photo` is
 * already at its fitted size. Parts outside the frame are clipped (a photo one pixel too big
 * after native rounding still works). The result is always opaque.
 */
export function letterboxFrame(
  photo: RgbaImage,
  outW: number,
  outH: number,
  x: number,
  y: number,
  background: string,
): Uint8Array {
  const [br, bg, bb] = parseHexColor(background);
  const out = new Uint8Array(outW * outH * 4);
  // Fill with the background, one 32-bit word per pixel (much faster than 4 byte writes on Hermes).
  // Byte order in memory is r, g, b, a; on little-endian phones that's this word.
  const words = new Uint32Array(out.buffer);
  words.fill(((255 << 24) | (bb << 16) | (bg << 8) | br) >>> 0);
  if (!littleEndian()) {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = br;
      out[i + 1] = bg;
      out[i + 2] = bb;
      out[i + 3] = 255;
    }
  }

  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(outW, x + photo.width);
  const y1 = Math.min(outH, y + photo.height);
  if (x1 <= x0 || y1 <= y0) return out;

  const src = photo.data;
  for (let row = y0; row < y1; row++) {
    let s = ((row - y) * photo.width + (x0 - x)) * 4;
    let d = (row * outW + x0) * 4;
    for (let col = x0; col < x1; col++, s += 4, d += 4) {
      const a = src[s + 3]!;
      if (a === 255) {
        out[d] = src[s]!;
        out[d + 1] = src[s + 1]!;
        out[d + 2] = src[s + 2]!;
      } else if (a !== 0) {
        out[d] = (src[s]! * a + br * (255 - a) + 127) / 255;
        out[d + 1] = (src[s + 1]! * a + bg * (255 - a) + 127) / 255;
        out[d + 2] = (src[s + 2]! * a + bb * (255 - a) + 127) / 255;
      }
    }
  }
  return out;
}

let endian: boolean | undefined;
function littleEndian(): boolean {
  if (endian === undefined) endian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  return endian;
}

/**
 * The colors to build a frame's palette from: every pixel for small frames, an even sample of
 * about `maxPixels` for big ones. Building the 256-color palette costs time per pixel it looks at,
 * and a 100k-pixel sample of a photo finds the same colors as all 900k of a 720 × 1280 frame.
 * Every pixel is still mapped to the palette afterwards (gifenc's `applyPalette`).
 */
export const PALETTE_SAMPLE_PIXELS = 100_000;

export function paletteSample(rgba: Uint8Array, maxPixels = PALETTE_SAMPLE_PIXELS): Uint8Array {
  const pixels = rgba.length >> 2;
  if (pixels <= maxPixels) return rgba;
  const step = pixels / maxPixels;
  const out = new Uint8Array(maxPixels * 4);
  for (let i = 0; i < maxPixels; i++) {
    const s = Math.floor(i * step) * 4;
    out.set(rgba.subarray(s, s + 4), i * 4);
  }
  return out;
}

// ---------- planning ----------

export type GifFramePlan = {
  frame: GifFrame;
  delayMs: number;
  /** Where the photo goes in the output, and the size to render it at natively. */
  fit: { width: number; height: number; x: number; y: number };
};

export type GifExportPlan = {
  width: number;
  height: number;
  background: string;
  repeat: number;
  frames: GifFramePlan[];
};

/** Everything the exporter needs, decided up front: output size, then each frame in playback order. */
export function planGifExport(doc: GifDoc): GifExportPlan {
  const out = outputSize(doc.frames, doc.maxSize);
  return {
    width: out.width,
    height: out.height,
    background: doc.background,
    repeat: gifRepeat(doc),
    frames: gifExportSteps(doc).map(({ frame, delayMs }) => ({
      frame,
      delayMs,
      fit: fitContain(frame.naturalWidth, frame.naturalHeight, out.width, out.height),
    })),
  };
}

/**
 * A generous upper bound on the GIF's size, for the free-space check. Photos compress poorly at
 * 256 colors: about 0.5–1 byte per pixel per frame in practice; LZW's worst case is ~1.5.
 */
export function estimateGifBytes(plan: GifExportPlan): number {
  return Math.ceil(plan.frames.length * plan.width * plan.height * 1.5) + 1024;
}

/** Pixels the phone has to encode, for the "this will take a while" hint. */
export function gifWorkPixels(plan: GifExportPlan): number {
  return plan.frames.length * plan.width * plan.height;
}

/**
 * Mobile only (the web has no cap): the most frames one GIF takes. Each frame is a full photo
 * shown in the preview and about a second of encoding on a phone, so past this a GIF is slow to
 * make and heavy to post.
 */
export const MAX_GIF_FRAMES = 60;

/**
 * Above this many pixels of work (frames × width × height), say that the export takes a while.
 * About 36 portrait frames at the default 720 px (576 × 720 each), or 16 at 1080 px. Measured without a JIT (close to Hermes): roughly 0.5 s per frame
 * plus 0.7 s per million pixels, before the native resize.
 */
export const GIF_SLOW_PIXELS = 15_000_000;

export function isSlowGif(plan: GifExportPlan): boolean {
  return gifWorkPixels(plan) > GIF_SLOW_PIXELS;
}
