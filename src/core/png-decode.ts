/**
 * A small PNG decoder: file bytes → RGBA pixels, in pure TypeScript.
 *
 * Why it exists: React Native has no canvas, so to letterbox and quantize a frame in JavaScript we
 * need its raw pixels. expo-image-manipulator can resize a photo natively and save it as PNG, and
 * this turns that PNG back into pixels. We don't use `fast-png` because it creates a
 * `TextDecoder('latin1')` when it loads, and Hermes (React Native's JS engine) may not support
 * that, which would crash the screen on import. The decompression is `fflate` (pure JS, MIT).
 *
 * Supports what iOS writes (`UIImage.pngData()`): 8- and 16-bit RGBA and RGB (16-bit appears when
 * the photo is wide-color), plus gray, gray+alpha and 8-bit palette images for good measure.
 * Not supported: interlaced PNGs and bit depths below 8 (iOS doesn't write them); those throw.
 * Color profiles (iCCP) are ignored, so wide-color photos are read as if they were sRGB.
 */
import { unzlibSync } from 'fflate';

import type { RgbaImage } from './gif-frame';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Channels per pixel for each PNG color type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function decodePng(bytes: Uint8Array): RgbaImage {
  if (bytes.length < 8 || SIGNATURE.some((v, i) => bytes[i] !== v)) throw new Error('Not a PNG file');
  const u32 = (i: number) => ((bytes[i]! << 24) >>> 0) + (bytes[i + 1]! << 16) + (bytes[i + 2]! << 8) + bytes[i + 3]!;

  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = -1;
  let palette: Uint8Array | null = null;
  let paletteAlpha: Uint8Array | null = null;
  const data: Uint8Array[] = [];
  let dataLength = 0;

  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = u32(at);
    const type = String.fromCharCode(bytes[at + 4]!, bytes[at + 5]!, bytes[at + 6]!, bytes[at + 7]!);
    const start = at + 8;
    if (start + length > bytes.length) throw new Error('This PNG is cut off');
    const body = bytes.subarray(start, start + length);
    if (type === 'IHDR') {
      width = u32(start);
      height = u32(start + 4);
      depth = body[8]!;
      colorType = body[9]!;
      if (body[12] !== 0) throw new Error('Interlaced PNGs are not supported');
      if (!(colorType in CHANNELS)) throw new Error(`Unknown PNG color type ${colorType}`);
      if (depth !== 8 && depth !== 16) throw new Error(`PNG bit depth ${depth} is not supported`);
      if (colorType === 3 && depth !== 8) throw new Error('Only 8-bit palette PNGs are supported');
    } else if (type === 'PLTE') {
      palette = body;
    } else if (type === 'tRNS') {
      paletteAlpha = body;
    } else if (type === 'IDAT') {
      data.push(body);
      dataLength += length;
    } else if (type === 'IEND') {
      break;
    }
    at = start + length + 4; // skip the CRC
  }
  if (!width || !height || colorType < 0) throw new Error('This PNG has no header');
  if (!dataLength) throw new Error('This PNG has no pixels');
  if (colorType === 3 && !palette) throw new Error('This PNG has no palette');

  const compressed = data.length === 1 ? data[0]! : concat(data, dataLength);
  const channels = CHANNELS[colorType]!;
  const bytesPerPixel = channels * (depth / 8);
  const stride = width * bytesPerPixel;
  const raw = unzlibSync(compressed);
  if (raw.length < (stride + 1) * height) throw new Error('This PNG is cut off');

  unfilter(raw, height, stride, bytesPerPixel);

  const out = new Uint8Array(width * height * 4);
  const step = depth / 8; // read the high byte of 16-bit samples
  for (let y = 0; y < height; y++) {
    let s = y * (stride + 1) + 1;
    let d = y * width * 4;
    for (let x = 0; x < width; x++, d += 4) {
      if (colorType === 6) {
        out[d] = raw[s]!;
        out[d + 1] = raw[s + step]!;
        out[d + 2] = raw[s + 2 * step]!;
        out[d + 3] = raw[s + 3 * step]!;
      } else if (colorType === 2) {
        out[d] = raw[s]!;
        out[d + 1] = raw[s + step]!;
        out[d + 2] = raw[s + 2 * step]!;
        out[d + 3] = 255;
      } else if (colorType === 0) {
        out[d] = out[d + 1] = out[d + 2] = raw[s]!;
        out[d + 3] = 255;
      } else if (colorType === 4) {
        out[d] = out[d + 1] = out[d + 2] = raw[s]!;
        out[d + 3] = raw[s + step]!;
      } else {
        const p = raw[s]!;
        out[d] = palette![p * 3] ?? 0;
        out[d + 1] = palette![p * 3 + 1] ?? 0;
        out[d + 2] = palette![p * 3 + 2] ?? 0;
        out[d + 3] = paletteAlpha?.[p] ?? 255;
      }
      s += bytesPerPixel;
    }
  }
  return { width, height, data: out };
}

/** Undo PNG's per-row filters in place. Each row starts with its filter type (0–4). */
function unfilter(raw: Uint8Array, height: number, stride: number, bpp: number): void {
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row]!;
    const cur = row + 1;
    const prev = cur - (stride + 1); // only read when y > 0
    switch (filter) {
      case 0:
        break;
      case 1: // Sub
        for (let i = bpp; i < stride; i++) raw[cur + i] = (raw[cur + i]! + raw[cur + i - bpp]!) & 255;
        break;
      case 2: // Up
        if (y > 0) for (let i = 0; i < stride; i++) raw[cur + i] = (raw[cur + i]! + raw[prev + i]!) & 255;
        break;
      case 3: // Average
        for (let i = 0; i < stride; i++) {
          const left = i >= bpp ? raw[cur + i - bpp]! : 0;
          const up = y > 0 ? raw[prev + i]! : 0;
          raw[cur + i] = (raw[cur + i]! + ((left + up) >> 1)) & 255;
        }
        break;
      case 4: // Paeth
        for (let i = 0; i < stride; i++) {
          const a = i >= bpp ? raw[cur + i - bpp]! : 0;
          const b = y > 0 ? raw[prev + i]! : 0;
          const c = i >= bpp && y > 0 ? raw[prev + i - bpp]! : 0;
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          raw[cur + i] = (raw[cur + i]! + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
        }
        break;
      default:
        throw new Error(`Unknown PNG filter ${filter}`);
    }
  }
}

function concat(parts: Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
