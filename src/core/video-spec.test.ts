import { frameRect, type DrawOp } from './frame-ops';
import { buildVideoSpec, estimateVideoBytes, expandRuns, videoBitRate, videoSpecError, VIDEO_MAX_IMAGE_UPSCALE } from './video-spec';

const bg = (w = 100, h = 200): DrawOp => ({ kind: 'fill', rect: frameRect(w, h), clip: frameRect(w, h), color: { r: 0, g: 0, b: 0, a: 1 }, role: 'background', depth: 0 });
const img = (imageId: string, size: number, clip = frameRect(100, 200)): DrawOp => ({
  kind: 'image',
  imageId,
  rect: { x: 0, y: 0, width: size, height: size * 2 },
  clip,
  opacity: 1,
  depth: 0,
});
const sources = {
  a: { uri: 'file:///a.jpg', naturalWidth: 4000, naturalHeight: 3000 },
  b: { uri: 'file:///b.jpg', naturalWidth: 50, naturalHeight: 80 },
};

describe('videoSpecError', () => {
  it('needs even sizes, a whole frame rate and at least one frame', () => {
    expect(videoSpecError({ width: 100, height: 200, fps: 30, frames: [[]] })).toBeNull();
    expect(videoSpecError({ width: 101, height: 200, fps: 30, frames: [[]] })).toMatch(/even/);
    expect(videoSpecError({ width: 100, height: 8, fps: 30, frames: [[]] })).toMatch(/16 to 3840/);
    expect(videoSpecError({ width: 100, height: 200, fps: 29.97, frames: [[]] })).toMatch(/frame rate/);
    expect(videoSpecError({ width: 100, height: 200, fps: 30, frames: [] })).toMatch(/one frame/);
  });
});

describe('buildVideoSpec', () => {
  it('sends repeated frames once, with a count, and keeps every frame in order', () => {
    const frames = [[bg(), img('a', 100)], [bg(), img('a', 100)], [bg(), img('b', 100)], [bg(), img('a', 100)]];
    const spec = buildVideoSpec({ width: 100, height: 200, fps: 30, frames, sources });
    expect(spec.frameCount).toBe(4);
    expect(spec.runs.map((r) => r.count)).toEqual([2, 1, 1]);
    expect(expandRuns(spec).map((ops) => (ops[1]!.kind === 'image' ? ops[1]!.image : -1))).toEqual([0, 0, 1, 0]);
    expect(spec.images.map((i) => i.uri)).toEqual(['file:///a.jpg', 'file:///b.jpg']);
  });

  it('writes colors as numbers and rounds coordinates', () => {
    const op: DrawOp = { kind: 'fill', rect: { x: 1 / 3, y: 0, width: 10, height: 10 }, clip: frameRect(100, 200), color: { r: 0, g: 0, b: 0, a: 0.065 }, role: 'shadow', depth: 1 };
    const spec = buildVideoSpec({ width: 100, height: 200, fps: 30, frames: [[op]], sources });
    expect(spec.runs[0]!.ops[0]).toEqual({ kind: 'fill', rect: [0.333, 0, 10, 10], clip: [0, 0, 100, 200], color: [0, 0, 0, 0.065] });
  });

  it('drops ops that paint nothing', () => {
    const hidden = img('a', 100, { x: 500, y: 500, width: 10, height: 10 });
    const spec = buildVideoSpec({ width: 100, height: 200, fps: 30, frames: [[bg(), hidden]], sources });
    expect(spec.runs[0]!.ops).toHaveLength(1);
    expect(spec.images).toEqual([]);
  });

  it('decodes each photo at the size it is drawn, within its own size and the upscale limit', () => {
    const frames = [[img('a', 50), img('b', 1000)], [img('a', 120)], [img('a', 10000)]];
    const spec = buildVideoSpec({ width: 100, height: 200, fps: 30, frames, sources });
    // a: drawn up to 20000 tall, capped at 1.5 × the 200 px long edge.
    expect(spec.images[0]!.maxPixelSize).toBe(200 * VIDEO_MAX_IMAGE_UPSCALE);
    // b: its own long edge is 80.
    expect(spec.images[1]!.maxPixelSize).toBe(80);
  });

  it('refuses an image op without a file, and an invalid size', () => {
    expect(() => buildVideoSpec({ width: 100, height: 200, fps: 30, frames: [[img('zzz', 10)]], sources })).toThrow(/zzz/);
    expect(() => buildVideoSpec({ width: 99, height: 200, fps: 30, frames: [[bg()]], sources })).toThrow(/even/);
  });
});

describe('size estimates', () => {
  it('asks for about 0.15 bits per pixel, within limits', () => {
    expect(videoBitRate(1080, 1920, 30)).toBe(Math.round(1080 * 1920 * 30 * 0.15));
    expect(videoBitRate(16, 16, 1)).toBe(2_000_000);
    expect(videoBitRate(3840, 3840, 60)).toBe(40_000_000);
  });

  it('estimates the file from the bit rate and length', () => {
    // 66 frames at 30 fps is 2.2 s.
    const bytes = estimateVideoBytes({ bitRate: 8_000_000, frameCount: 66, fps: 30 });
    expect(bytes).toBe(Math.ceil((8_000_000 * 2.2) / 8) + 256 * 1024);
  });
});
