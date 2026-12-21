/**
 * `fitContain` and `playbackSteps` are ported from the web (src/lib/draw-frame.ts and
 * src/lib/encode-gif.ts); the web has no unit tests for them, so these were written here.
 */
import { createGifDoc, playbackDurations, setFrameDuration, type GifDoc, type GifFrame } from './gif-doc';
import {
  estimateGifBytes,
  fitContain,
  gifDelayCs,
  gifExportSteps,
  isSlowGif,
  letterboxFrame,
  paletteSample,
  parseHexColor,
  planGifExport,
  playbackSteps,
  type RgbaImage,
} from './gif-frame';

const frame = (id: string, naturalWidth: number, naturalHeight: number): GifFrame => ({ id, name: id, imageId: id, naturalWidth, naturalHeight });

describe('fitContain', () => {
  it('fits a wide photo across a tall box, centred, in whole pixels', () => {
    expect(fitContain(1600, 900, 720, 900)).toEqual({ width: 720, height: 405, x: 0, y: 248 });
  });

  it('fills a box of the same shape exactly', () => {
    expect(fitContain(2160, 2700, 720, 900)).toEqual({ width: 720, height: 900, x: 0, y: 0 });
  });

  it('never returns an empty box', () => {
    expect(fitContain(10000, 1, 100, 100).height).toBe(1);
  });
});

describe('playbackSteps', () => {
  const frames = ['a', 'b', 'c'];

  it('pairs each frame with its own delay, falling back to the shared one', () => {
    expect(playbackSteps({ frames, delayMs: 100, frameDelaysMs: [undefined, 300, undefined] }).map((s) => s.delayMs)).toEqual([100, 300, 100]);
  });

  it('reverses after pairing, so a hold travels with its frame, and adds the last hold at the end', () => {
    const steps = playbackSteps({ frames, delayMs: 100, frameDelaysMs: [500, undefined, undefined], reverse: true, holdLastMs: 1000 });
    expect(steps).toEqual([
      { frame: 'c', delayMs: 100 },
      { frame: 'b', delayMs: 100 },
      { frame: 'a', delayMs: 1500 },
    ]);
  });
});

describe('gifExportSteps', () => {
  const base: GifDoc = { ...createGifDoc(), frames: [frame('a', 10, 10), frame('b', 10, 10), frame('c', 10, 10)], delayMs: 200, holdLastMs: 700 };

  // The preview times each frame by playbackDurations (strip order); the export writes these
  // steps (playback order). They must agree, or the preview lies about the file.
  it.each([false, true])('matches the preview timing (reverse: %s)', (reverse) => {
    const doc = { ...setFrameDuration(base, 'b', 450), reverse };
    const preview = playbackDurations(doc);
    const steps = gifExportSteps(doc);
    expect(steps.map((s) => s.delayMs)).toEqual(steps.map((s) => preview[doc.frames.indexOf(s.frame)]));
    expect(steps.map((s) => s.frame.id)).toEqual(reverse ? ['c', 'b', 'a'] : ['a', 'b', 'c']);
  });
});

describe('gifDelayCs', () => {
  it('rounds milliseconds to hundredths of a second, like gifenc', () => {
    expect([40, 42, 45, 400, 2000].map(gifDelayCs)).toEqual([4, 4, 5, 40, 200]);
  });
});

describe('planGifExport', () => {
  it('sizes the output, letterboxes each frame and keeps playback order and loop', () => {
    const doc: GifDoc = { ...createGifDoc(), frames: [frame('tall', 1080, 1350), frame('wide', 1600, 900)], maxSize: 720, reverse: true, loopOnce: true };
    const plan = planGifExport(doc);
    expect([plan.width, plan.height]).toEqual([720, 608]);
    expect(plan.repeat).toBe(-1);
    expect(plan.frames.map((f) => f.frame.id)).toEqual(['wide', 'tall']);
    expect(plan.frames[0]!.fit).toEqual({ width: 720, height: 405, x: 0, y: 102 });
    expect(plan.frames[1]!.fit).toEqual({ width: 486, height: 608, x: 117, y: 0 });
    expect(estimateGifBytes(plan)).toBeGreaterThan(2 * 720 * 608);
  });

  it('flags long, large exports as slow', () => {
    const many = Array.from({ length: 30 }, (_, i) => frame(String(i), 1080, 1350));
    expect(isSlowGif(planGifExport({ ...createGifDoc(), frames: many, maxSize: 1080 }))).toBe(true);
    expect(isSlowGif(planGifExport({ ...createGifDoc(), frames: many.slice(0, 5), maxSize: 1080 }))).toBe(false);
  });

  it('loops forever by default', () => {
    expect(planGifExport({ ...createGifDoc(), frames: [frame('a', 10, 10)] }).repeat).toBe(0);
  });
});

describe('parseHexColor', () => {
  it('reads long and short hex, and treats anything else as black', () => {
    expect(parseHexColor('#2f6f73')).toEqual([0x2f, 0x6f, 0x73]);
    expect(parseHexColor('#fff')).toEqual([255, 255, 255]);
    expect(parseHexColor('teal')).toEqual([0, 0, 0]);
  });
});

describe('letterboxFrame', () => {
  const solid = (width: number, height: number, rgba: number[]): RgbaImage => ({
    width,
    height,
    data: new Uint8Array(Array.from({ length: width * height }, () => rgba).flat()),
  });
  const px = (out: Uint8Array, w: number, x: number, y: number) => Array.from(out.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));

  it('fills the bars with the background and puts the photo at its offset', () => {
    const out = letterboxFrame(solid(2, 1, [255, 0, 0, 255]), 4, 3, 1, 1, '#0000ff');
    expect(px(out, 4, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(out, 4, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(px(out, 4, 2, 1)).toEqual([255, 0, 0, 255]);
    expect(px(out, 4, 3, 1)).toEqual([0, 0, 255, 255]);
    expect(px(out, 4, 1, 2)).toEqual([0, 0, 255, 255]);
  });

  it('blends transparency onto the background, so the GIF is opaque', () => {
    const out = letterboxFrame(solid(1, 1, [255, 255, 255, 128]), 1, 1, 0, 0, '#000000');
    expect(px(out, 1, 0, 0)).toEqual([128, 128, 128, 255]);
    const clear = letterboxFrame(solid(1, 1, [255, 255, 255, 0]), 1, 1, 0, 0, '#2f6f73');
    expect(px(clear, 1, 0, 0)).toEqual([0x2f, 0x6f, 0x73, 255]);
  });

  it('clips a photo that overhangs the frame', () => {
    const out = letterboxFrame(solid(3, 3, [9, 9, 9, 255]), 2, 2, -1, 1, '#ffffff');
    expect(px(out, 2, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(out, 2, 0, 1)).toEqual([9, 9, 9, 255]);
    expect(px(out, 2, 1, 1)).toEqual([9, 9, 9, 255]);
  });
});

describe('paletteSample', () => {
  it('keeps small frames whole and samples big ones evenly', () => {
    const small = new Uint8Array(40);
    expect(paletteSample(small, 10)).toBe(small);
    const big = new Uint8Array(400).map((_, i) => i >> 2); // pixel n has value n
    const sample = paletteSample(big, 10);
    expect(sample.length).toBe(40);
    expect(Array.from(sample.filter((_, i) => i % 4 === 0))).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
  });
});
