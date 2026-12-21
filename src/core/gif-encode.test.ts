/**
 * Encode tiny synthetic GIFs and read them back: header, size, frame count, delays and loop.
 */
import { createGifDoc, type GifDoc, type GifFrame } from './gif-doc';
import { createGifWriter, inspectGif } from './gif-encode';
import { gifDelayCs, letterboxFrame, planGifExport } from './gif-frame';

/** A solid `w` × `h` frame. */
const solid = (w: number, h: number, [r, g, b]: number[]) => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r!, g!, b!, 255], i);
  return data;
};

function encode(frames: Uint8Array[], delays: number[], w: number, h: number, repeat: number): Uint8Array {
  const writer = createGifWriter({ width: w, height: h, repeat });
  const chunks = frames.map((f, i) => writer.addFrame(f, delays[i]!));
  chunks.push(writer.finish());
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

describe('createGifWriter', () => {
  it('writes a looping GIF89a with every frame and its delay', () => {
    const bytes = encode([solid(4, 3, [255, 0, 0]), solid(4, 3, [0, 255, 0]), solid(4, 3, [0, 0, 255])], [400, 42, 1500], 4, 3, 0);
    expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a');
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    expect(inspectGif(bytes)).toEqual({ width: 4, height: 3, frameCount: 3, delaysCs: [40, 4, 150], loopCount: 0, complete: true });
  });

  it('leaves out the loop block to play once', () => {
    expect(inspectGif(encode([solid(2, 2, [1, 2, 3])], [100], 2, 2, -1)).loopCount).toBeNull();
  });

  it('streams: each frame comes back as its own chunk, header with the first', () => {
    const writer = createGifWriter({ width: 2, height: 2, repeat: 0 });
    const first = writer.addFrame(solid(2, 2, [0, 0, 0]), 100);
    const second = writer.addFrame(solid(2, 2, [255, 255, 255]), 100);
    expect(String.fromCharCode(...first.subarray(0, 6))).toBe('GIF89a');
    expect(String.fromCharCode(...second.subarray(0, 3))).not.toBe('GIF');
    expect(writer.frameCount).toBe(2);
    expect(Array.from(writer.finish())).toEqual([0x3b]);
  });

  it('refuses frames of the wrong size, an empty GIF and finishing twice', () => {
    const writer = createGifWriter({ width: 2, height: 2, repeat: 0 });
    expect(() => writer.addFrame(new Uint8Array(4), 100)).toThrow('2 × 2');
    expect(() => writer.finish()).toThrow('at least one frame');
    writer.addFrame(solid(2, 2, [0, 0, 0]), 100);
    writer.finish();
    expect(() => writer.finish()).toThrow('already finished');
  });

  it('keeps the colors of a two-color frame exactly', () => {
    const frame = solid(2, 1, [255, 0, 0]);
    frame.set([0, 0, 255, 255], 4);
    const bytes = encode([frame], [100], 2, 1, 0);
    // Global color table starts at byte 13; both colors must be in it.
    const table = Array.from(bytes.subarray(13, 13 + 3 * 256));
    const colors = new Set<string>();
    for (let i = 0; i < table.length; i += 3) colors.add(table.slice(i, i + 3).join(','));
    expect(colors.has('255,0,0')).toBe(true);
    expect(colors.has('0,0,255')).toBe(true);
  });

  it('can build palettes the faster, coarser way', () => {
    const writer = createGifWriter({ width: 2, height: 2, repeat: 0, paletteFormat: 'rgb444' });
    writer.addFrame(solid(2, 2, [255, 255, 255]), 100);
    expect(writer.finish().length).toBe(1);
  });
});

describe('inspectGif', () => {
  it('refuses a file that is not a GIF, and notices a missing trailer', () => {
    expect(() => inspectGif(new Uint8Array(20))).toThrow('Not a GIF');
    const bytes = encode([solid(2, 2, [0, 0, 0])], [100], 2, 2, 0);
    expect(inspectGif(bytes.subarray(0, bytes.length - 1)).complete).toBe(false);
  });
});

describe('doc → GIF, end to end (minus the native resize)', () => {
  const frame = (id: string, w: number, h: number): GifFrame => ({ id, name: id, imageId: id, naturalWidth: w, naturalHeight: h });

  it('writes the planned size, frames in playback order and the doc delays', () => {
    const doc: GifDoc = {
      ...createGifDoc(),
      frames: [frame('a', 40, 30), { ...frame('b', 30, 40), holdMs: 250 }, frame('c', 40, 40)],
      delayMs: 100,
      holdLastMs: 300,
      maxSize: 20,
      reverse: true,
      background: '#2f6f73',
    };
    const plan = planGifExport(doc);
    const chunks: Uint8Array[] = [];
    const writer = createGifWriter({ width: plan.width, height: plan.height, repeat: plan.repeat });
    for (const step of plan.frames) {
      // Stand in for the native resize: a solid photo at the fitted size.
      const photo = { width: step.fit.width, height: step.fit.height, data: solid(step.fit.width, step.fit.height, [200, 100, 50]) };
      chunks.push(writer.addFrame(letterboxFrame(photo, plan.width, plan.height, step.fit.x, step.fit.y, plan.background), step.delayMs));
    }
    chunks.push(writer.finish());
    const bytes = new Uint8Array(chunks.flatMap((c) => Array.from(c)));

    const info = inspectGif(bytes);
    expect([info.width, info.height]).toEqual([20, 20]);
    expect(info.frameCount).toBe(3);
    // Reversed: c, b (its own 250 ms), then a with the 300 ms last-frame hold.
    expect(info.delaysCs).toEqual([100, 250, 400].map(gifDelayCs));
    expect(info.loopCount).toBe(0);
  });
});
