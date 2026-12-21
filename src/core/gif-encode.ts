/**
 * Encode an animated GIF from RGBA frames, one frame at a time, with `gifenc` (pure JS, MIT;
 * the same encoder the web app uses in src/lib/encode-gif.ts).
 *
 * The web builds the whole file in memory. On a phone we stream instead: each `addFrame` returns
 * that frame's bytes, the caller appends them to the file, and the encoder's buffer is emptied, so
 * memory stays at about one frame however long the loop is.
 *
 * Like the web: one 256-color palette per frame (the first frame's is the global table), no
 * dithering, delays in milliseconds rounded to hundredths of a second by gifenc.
 *
 * `inspectGif` reads a finished file back (size, frame count, delays, loop), so tests (and the
 * exporter, before it saves to Photos) can check what was written.
 */
import { applyPalette, GIFEncoder, quantize } from 'gifenc';

import { paletteSample, PALETTE_SAMPLE_PIXELS } from './gif-frame';

export type GifWriterOptions = {
  width: number;
  height: number;
  /** 0 = loop forever, -1 = play once. */
  repeat: number;
  /** Pixels looked at to build each palette (see `paletteSample`). */
  paletteSamplePixels?: number;
  /**
   * How finely colors are binned while building the palette. 'rgb565' (the default, as on the
   * web) looks best; 'rgb444' builds the palette about 10× faster with visibly coarser colors.
   * Measured without a JIT (`node --jitless`, close to Hermes): rgb565 costs ~420 ms per frame
   * whatever its size, rgb444 ~40 ms.
   */
  paletteFormat?: 'rgb565' | 'rgb444';
};

export type GifWriter = {
  /** Encode one opaque `width` × `height` RGBA frame; returns the bytes to append to the file. */
  addFrame(rgba: Uint8Array, delayMs: number): Uint8Array;
  /** The file's last byte (the trailer). Call once, after the last frame. */
  finish(): Uint8Array;
  readonly frameCount: number;
};

export function createGifWriter(options: GifWriterOptions): GifWriter {
  const { width, height, repeat } = options;
  const samplePixels = options.paletteSamplePixels ?? PALETTE_SAMPLE_PIXELS;
  const format = options.paletteFormat ?? 'rgb565';
  if (width < 1 || height < 1 || width > 65535 || height > 65535) throw new Error(`A GIF can't be ${width} × ${height}`);
  // auto: false so we decide which frame is first; that lets us empty the buffer between frames.
  const gif = GIFEncoder({ auto: false, initialCapacity: 64 * 1024 });
  let frameCount = 0;
  let finished = false;

  const take = () => {
    const chunk = gif.stream.bytes(); // a copy: the buffer is reused for the next frame
    gif.stream.reset();
    return chunk;
  };

  return {
    addFrame(rgba, delayMs) {
      if (finished) throw new Error('This GIF is already finished');
      if (rgba.length !== width * height * 4) throw new Error(`Expected a ${width} × ${height} frame`);
      const first = frameCount === 0;
      if (first) gif.writeHeader();
      const palette = quantize(paletteSample(rgba, samplePixels), 256, { format });
      const index = applyPalette(rgba, palette, format);
      gif.writeFrame(index, width, height, { palette, delay: delayMs, first, ...(first ? { repeat } : {}) });
      frameCount++;
      return take();
    },
    finish() {
      if (finished) throw new Error('This GIF is already finished');
      if (frameCount === 0) throw new Error('Need at least one frame to encode a GIF');
      finished = true;
      gif.finish();
      return take();
    },
    get frameCount() {
      return frameCount;
    },
  };
}

// ---------- reading a GIF back ----------

export type GifInfo = {
  width: number;
  height: number;
  frameCount: number;
  /** Each frame's delay in hundredths of a second, in file order. */
  delaysCs: number[];
  /** The loop block's count (0 = forever), or null when there's none (plays once). */
  loopCount: number | null;
  /** True when the file ends with the trailer byte. */
  complete: boolean;
};

/** Walk a GIF's blocks without decoding pixels. Throws if it isn't a GIF. */
export function inspectGif(b: Uint8Array): GifInfo {
  const ascii = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  const u16 = (at: number) => b[at]! | (b[at + 1]! << 8);
  if (b.length < 13 || ascii(0, 3) !== 'GIF') throw new Error('Not a GIF file');

  const info: GifInfo = { width: u16(6), height: u16(8), frameCount: 0, delaysCs: [], loopCount: null, complete: false };
  let at = 13;
  const flags = b[10]!;
  if (flags & 0x80) at += 3 * (1 << ((flags & 7) + 1)); // global color table

  const skipSubBlocks = () => {
    while (at < b.length) {
      const size = b[at]!;
      at += 1 + size;
      if (size === 0) return;
    }
  };

  let pendingDelay = 0;
  while (at < b.length) {
    const block = b[at]!;
    if (block === 0x3b) {
      info.complete = true;
      break;
    }
    if (block === 0x21) {
      const label = b[at + 1]!;
      if (label === 0xf9) {
        pendingDelay = u16(at + 4);
      } else if (label === 0xff && ascii(at + 3, 11) === 'NETSCAPE2.0') {
        info.loopCount = u16(at + 16);
      }
      at += 2;
      skipSubBlocks();
    } else if (block === 0x2c) {
      const local = b[at + 9]!;
      at += 10;
      if (local & 0x80) at += 3 * (1 << ((local & 7) + 1));
      at += 1; // LZW minimum code size
      skipSubBlocks();
      info.frameCount++;
      info.delaysCs.push(pendingDelay);
      pendingDelay = 0;
    } else {
      throw new Error(`Unexpected GIF block 0x${block.toString(16)} at byte ${at}`);
    }
  }
  return info;
}
