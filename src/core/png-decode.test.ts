/**
 * @jest-environment node
 */
/// <reference types="node" />
import { readFileSync } from 'fs';
import { join } from 'path';

import { zlibSync } from 'fflate';

import { decodePng } from './png-decode';

// ---------- a tiny PNG writer, so each feature can be tested on its own ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function chunk(type: string, body: number[] | Uint8Array): number[] {
  const typed = new Uint8Array([...type].map((c) => c.charCodeAt(0)).concat(Array.from(body)));
  return [...u32(body.length), ...typed, ...u32(crc32(typed))];
}

type PngSpec = {
  width: number;
  height: number;
  depth: 8 | 16;
  colorType: 0 | 2 | 3 | 4 | 6;
  /** Unfiltered sample bytes, row by row. */
  rows: number[][];
  /** Filter per row (0–4); each row is filtered for real, so decoding has to undo it. */
  filters?: number[];
  plte?: number[];
  trns?: number[];
  interlace?: 0 | 1;
  /** Split the compressed data over this many IDAT chunks. */
  idats?: number;
};

function filterRow(row: number[], prev: number[] | null, bpp: number, type: number): number[] {
  return row.map((x, i) => {
    const a = i >= bpp ? row[i - bpp]! : 0;
    const b = prev ? prev[i]! : 0;
    const c = prev && i >= bpp ? prev[i - bpp]! : 0;
    let pred = 0;
    if (type === 1) pred = a;
    else if (type === 2) pred = b;
    else if (type === 3) pred = (a + b) >> 1;
    else if (type === 4) {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }
    return (x - pred) & 255;
  });
}

function makePng(s: PngSpec): Uint8Array {
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[s.colorType];
  const bpp = channels * (s.depth / 8);
  const raw: number[] = [];
  s.rows.forEach((row, y) => {
    const f = s.filters?.[y] ?? 0;
    raw.push(f, ...filterRow(row, y ? s.rows[y - 1]! : null, bpp, f));
  });
  const z = zlibSync(new Uint8Array(raw));
  const parts = s.idats ?? 1;
  const size = Math.ceil(z.length / parts);
  const idats: number[] = [];
  for (let i = 0; i < z.length; i += size) idats.push(...chunk('IDAT', z.subarray(i, i + size)));
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...u32(s.width), ...u32(s.height), s.depth, s.colorType, 0, 0, s.interlace ?? 0]),
    ...(s.plte ? chunk('PLTE', s.plte) : []),
    ...(s.trns ? chunk('tRNS', s.trns) : []),
    ...idats,
    ...chunk('IEND', []),
  ]);
}

const pixels = (img: { data: Uint8Array }) => Array.from(img.data);

describe('decodePng', () => {
  // A 3 × 3 RGBA gradient, so every filter has neighbours to predict from.
  const rgbaRows = [0, 1, 2].map((y) => [0, 1, 2].flatMap((x) => [x * 80, y * 90, (x + y) * 40, 255 - x * y * 20]));

  it.each([0, 1, 2, 3, 4])('undoes filter %i (8-bit RGBA)', (f) => {
    const img = decodePng(makePng({ width: 3, height: 3, depth: 8, colorType: 6, rows: rgbaRows, filters: [f, f, f] }));
    expect(img.width).toBe(3);
    expect(img.height).toBe(3);
    expect(pixels(img)).toEqual(rgbaRows.flat());
  });

  it('handles a different filter on every row, and data split over several IDAT chunks', () => {
    const img = decodePng(makePng({ width: 3, height: 3, depth: 8, colorType: 6, rows: rgbaRows, filters: [4, 3, 1], idats: 3 }));
    expect(pixels(img)).toEqual(rgbaRows.flat());
  });

  it('reads 8-bit RGB as opaque', () => {
    const img = decodePng(makePng({ width: 2, height: 1, depth: 8, colorType: 2, rows: [[10, 20, 30, 40, 50, 60]], filters: [1] }));
    expect(pixels(img)).toEqual([10, 20, 30, 255, 40, 50, 60, 255]);
  });

  it('keeps the high byte of 16-bit samples (what iOS writes for wide-color photos)', () => {
    const row = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xff, 0xff, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x80, 0x00];
    const img = decodePng(makePng({ width: 2, height: 2, depth: 16, colorType: 6, rows: [row, row], filters: [0, 4] }));
    expect(pixels(img)).toEqual([0x12, 0x56, 0x9a, 0xff, 0x01, 0x03, 0x05, 0x80, 0x12, 0x56, 0x9a, 0xff, 0x01, 0x03, 0x05, 0x80]);
  });

  it('reads gray, gray + alpha and palette images', () => {
    expect(pixels(decodePng(makePng({ width: 2, height: 1, depth: 8, colorType: 0, rows: [[0, 200]] })))).toEqual([0, 0, 0, 255, 200, 200, 200, 255]);
    expect(pixels(decodePng(makePng({ width: 1, height: 1, depth: 8, colorType: 4, rows: [[90, 7]] })))).toEqual([90, 90, 90, 7]);
    const pal = decodePng(makePng({ width: 2, height: 1, depth: 8, colorType: 3, rows: [[1, 0]], plte: [1, 2, 3, 4, 5, 6], trns: [0] }));
    expect(pixels(pal)).toEqual([4, 5, 6, 255, 1, 2, 3, 0]);
  });

  it('refuses what it cannot read, with a reason', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow('Not a PNG');
    expect(() => decodePng(makePng({ width: 1, height: 1, depth: 8, colorType: 6, rows: [[1, 2, 3, 4]], interlace: 1 }))).toThrow('Interlaced');
    const whole = makePng({ width: 3, height: 3, depth: 8, colorType: 6, rows: rgbaRows });
    expect(() => decodePng(whole.subarray(0, whole.length - 30))).toThrow();
  });

  it('decodes the transparent PNG fixture: 256 × 256, top-left corner clear, middle opaque', () => {
    const file = new Uint8Array(readFileSync(join(__dirname, '../../fixtures/media/square-alpha-256.png')));
    const img = decodePng(file);
    expect([img.width, img.height]).toEqual([256, 256]);
    const alphaAt = (x: number, y: number) => img.data[(y * 256 + x) * 4 + 3];
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(63, 63)).toBe(0);
    expect(alphaAt(128, 128)).toBe(255);
  });
});
