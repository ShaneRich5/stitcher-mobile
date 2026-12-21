/**
 * What the native MP4 encoder is asked to render: the output size and frame rate, the photos (as
 * files), and every frame's draw operations (./frame-ops.ts). The JS side writes this as JSON into
 * the export's job folder; the native module (modules/stitcher-video) reads it, draws each frame
 * with CoreGraphics and encodes H.264 with AVAssetWriter.
 *
 * Kept generic so any tool that can describe its frames as draw ops (Photo in Photo now, Collage
 * Maker later) gets MP4 export from the same encoder.
 *
 * Size tricks, all lossless:
 * - Consecutive identical frames are sent once as a "run" with a count (holds and stop-motion
 *   poses repeat a lot); the encoder draws a run once and appends it `count` times.
 * - Ops that paint nothing (clipped away, or transparent) are dropped.
 * - Coordinates are rounded to 1/1000 pixel.
 */
import { isVisible, type DrawOp, type FrameRect } from './frame-ops';

export const VIDEO_SPEC_VERSION = 1;
/** H.264 at roughly this many bits per pixel per frame: visually clean for photos. */
export const VIDEO_BITS_PER_PIXEL = 0.15;
export const VIDEO_MIN_BITRATE = 2_000_000;
export const VIDEO_MAX_BITRATE = 40_000_000;
/**
 * Photos are decoded no larger than this many times the output's long edge. A zoom shows a photo
 * magnified only for a moment, and 8 full-size 48 MP photos wouldn't fit in an iPhone's memory.
 */
export const VIDEO_MAX_IMAGE_UPSCALE = 1.5;

/** [x, y, width, height] in output pixels, origin top-left. */
export type SpecRect = [number, number, number, number];

export type VideoSpecOp =
  | { kind: 'fill'; rect: SpecRect; clip: SpecRect; color: [number, number, number, number] }
  | { kind: 'image'; image: number; rect: SpecRect; clip: SpecRect; opacity: number };

export type VideoSpecImage = {
  /** A readable file (file://), never a Photos `ph://` id. */
  uri: string;
  /** Decode no larger than this on the long edge (ImageIO thumbnail size). */
  maxPixelSize: number;
};

export type VideoSpecRun = { count: number; ops: VideoSpecOp[] };

export type VideoSpec = {
  version: typeof VIDEO_SPEC_VERSION;
  width: number;
  height: number;
  fps: number;
  /** The sum of every run's count: exactly the number of frames in the file. */
  frameCount: number;
  bitRate: number;
  images: VideoSpecImage[];
  runs: VideoSpecRun[];
};

export type VideoSource = { uri: string; naturalWidth: number; naturalHeight: number };

export type VideoSpecInput = {
  width: number;
  height: number;
  fps: number;
  /** Frame `i` is shown at `i / fps` seconds. */
  frames: DrawOp[][];
  /** imageId → file. Every image op's id must be here. */
  sources: Record<string, VideoSource>;
};

const round = (n: number) => Math.round(n * 1000) / 1000;
const rect = (r: FrameRect): SpecRect => [round(r.x), round(r.y), round(r.width), round(r.height)];

/** Why this can't be encoded, or null. H.264 needs even sides; AVFoundation wants a whole fps. */
export function videoSpecError(input: Pick<VideoSpecInput, 'width' | 'height' | 'fps' | 'frames'>): string | null {
  for (const [label, n] of [
    ['Width', input.width],
    ['Height', input.height],
  ] as const) {
    if (!Number.isInteger(n) || n < 16 || n > 3840) return `${label} must be a whole number of pixels from 16 to 3840`;
    if (n % 2) return `${label} must be even (video encoders need even sizes)`;
  }
  if (!Number.isInteger(input.fps) || input.fps < 1 || input.fps > 60) return 'The frame rate must be a whole number from 1 to 60';
  if (!input.frames.length) return 'A video needs at least one frame';
  return null;
}

/** The bit rate the encoder is asked for. */
export function videoBitRate(width: number, height: number, fps: number): number {
  const bits = Math.round(width * height * fps * VIDEO_BITS_PER_PIXEL);
  return Math.min(VIDEO_MAX_BITRATE, Math.max(VIDEO_MIN_BITRATE, bits));
}

/** About how big the MP4 will be, for the free-space check (`spaceProblem` doubles it). */
export function estimateVideoBytes(spec: Pick<VideoSpec, 'bitRate' | 'frameCount' | 'fps'>): number {
  return Math.ceil((spec.bitRate * spec.frameCount) / spec.fps / 8) + 256 * 1024;
}

/** Build the encoder's spec. Throws on an invalid size or an image op without a source. */
export function buildVideoSpec(input: VideoSpecInput): VideoSpec {
  const error = videoSpecError(input);
  if (error) throw new Error(error);
  const { width, height, fps } = input;

  const imageIndex = new Map<string, number>();
  const images: VideoSpecImage[] = [];
  /** The largest long edge each image is drawn at, in output pixels. */
  const drawn: number[] = [];
  const limit = Math.ceil(Math.max(width, height) * VIDEO_MAX_IMAGE_UPSCALE);

  const toSpec = (op: DrawOp): VideoSpecOp => {
    if (op.kind === 'fill') {
      const { r, g, b, a } = op.color;
      return { kind: 'fill', rect: rect(op.rect), clip: rect(op.clip), color: [r, g, b, a] };
    }
    let index = imageIndex.get(op.imageId);
    if (index === undefined) {
      const source = input.sources[op.imageId];
      if (!source) throw new Error(`No file for image ${op.imageId}`);
      index = images.length;
      imageIndex.set(op.imageId, index);
      images.push({ uri: source.uri, maxPixelSize: 1 });
      drawn.push(0);
    }
    drawn[index] = Math.max(drawn[index]!, op.rect.width, op.rect.height);
    return { kind: 'image', image: index, rect: rect(op.rect), clip: rect(op.clip), opacity: round(op.opacity) };
  };

  const runs: VideoSpecRun[] = [];
  let previous = '';
  for (const frame of input.frames) {
    const ops = frame.filter(isVisible).map(toSpec);
    const key = JSON.stringify(ops);
    const last = runs[runs.length - 1];
    if (last && key === previous) last.count++;
    else runs.push({ count: 1, ops });
    previous = key;
  }

  // Decode each photo at the size it's drawn, but never above its own size or the upscale limit.
  imageIndex.forEach((index, imageId) => {
    const source = input.sources[imageId]!;
    const natural = Math.max(1, Math.round(Math.max(source.naturalWidth, source.naturalHeight)));
    images[index]!.maxPixelSize = Math.max(1, Math.min(natural, limit, Math.ceil(drawn[index]!)));
  });

  return {
    version: VIDEO_SPEC_VERSION,
    width,
    height,
    fps,
    frameCount: input.frames.length,
    bitRate: videoBitRate(width, height, fps),
    images,
    runs,
  };
}

/** The frames a spec encodes, one entry per output frame (for tests and debugging). */
export function expandRuns(spec: Pick<VideoSpec, 'runs'>): VideoSpecOp[][] {
  return spec.runs.flatMap((run) => Array.from({ length: run.count }, () => run.ops));
}
