/**
 * Read an image's type, size and EXIF orientation from its first bytes, without decoding it.
 *
 * Why: decoding a huge or broken file is how photo apps crash on import. Reading the header
 * first lets us reject junk and downscale giants before any pixels are decoded. It's also what
 * the fixture test uses to prove each fixture is what manifest.json says it is.
 *
 * Supports JPEG, PNG, HEIC/HEIF and GIF. Pure TypeScript: works on any Uint8Array.
 */
import { orientedSize, type Size } from './geometry';

export type ImageType = 'jpeg' | 'png' | 'heic' | 'gif' | 'unknown';

export type ImageHeader = {
  type: ImageType;
  /** Stored pixel size, before EXIF orientation. Missing if the header couldn't be read. */
  width?: number;
  height?: number;
  /** EXIF orientation 1–8 (JPEG only; HEIC rotation isn't read here). */
  orientation?: number;
  /** Displayed size: stored size with orientation applied. */
  display?: Size;
  /** false when the file is visibly cut off; null when the format can't tell cheaply. */
  complete: boolean | null;
};

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));
const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u32be = (b: Uint8Array, i: number) => ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);

export function sniffImage(bytes: Uint8Array): ImageHeader {
  const header = readHeader(bytes);
  if (header.width && header.height) {
    header.display = orientedSize(header.width, header.height, header.orientation);
  }
  return header;
}

function readHeader(b: Uint8Array): ImageHeader {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return readJpeg(b);
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return readPng(b);
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp' && HEIF_BRANDS.has(ascii(b, 8, 4))) return readHeic(b);
  if (ascii(b, 0, 4) === 'GIF8' && b.length >= 10) {
    return { type: 'gif', width: u16le(b, 6), height: u16le(b, 8), complete: b[b.length - 1] === 0x3b };
  }
  return { type: 'unknown', complete: null };
}

// ---------- JPEG ----------

const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function readJpeg(b: Uint8Array): ImageHeader {
  const out: ImageHeader = { type: 'jpeg', complete: b.length >= 4 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9 };
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) break;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break; // image data starts: no more headers
    const length = u16be(b, i + 2);
    const start = i + 4;
    if (marker === 0xe1 && ascii(b, start, 6) === 'Exif\0\0') {
      out.orientation = readExifOrientation(b, start + 6) ?? out.orientation;
    }
    if (SOF.has(marker) && start + 5 <= b.length) {
      out.height = u16be(b, start + 1);
      out.width = u16be(b, start + 3);
    }
    i += 2 + length;
  }
  return out;
}

/** The Orientation tag (0x0112) from a TIFF block starting at `tiff`. */
function readExifOrientation(b: Uint8Array, tiff: number): number | undefined {
  const order = ascii(b, tiff, 2);
  if (order !== 'II' && order !== 'MM') return undefined;
  const le = order === 'II';
  const u16 = (i: number) => (le ? u16le(b, i) : u16be(b, i));
  const u32 = (i: number) => (le ? (u16le(b, i) | (u16le(b, i + 2) << 16)) >>> 0 : u32be(b, i));
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > b.length) return undefined;
  const count = u16(ifd);
  for (let k = 0; k < count; k++) {
    const entry = ifd + 2 + k * 12;
    if (entry + 12 > b.length) return undefined;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : undefined;
    }
  }
  return undefined;
}

// ---------- PNG ----------

function readPng(b: Uint8Array): ImageHeader {
  const iend = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  const complete = b.length >= 8 && startsWith(b, iend, b.length - 8);
  if (b.length < 24 || ascii(b, 12, 4) !== 'IHDR') return { type: 'png', complete };
  return { type: 'png', width: u32be(b, 16), height: u32be(b, 20), complete };
}

// ---------- HEIC ----------

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

/**
 * HEIC stores sizes in `ispe` boxes. iPhone photos are grids of 512px tiles: each tile has an
 * `ispe` and so does the whole image, which is the largest. Good enough for a header check.
 */
function readHeic(b: Uint8Array): ImageHeader {
  let best: { width: number; height: number } | undefined;
  for (let i = 4; i + 16 <= b.length; i++) {
    if (b[i] === 0x69 && ascii(b, i, 4) === 'ispe') {
      const width = u32be(b, i + 8);
      const height = u32be(b, i + 12);
      if (!best || width * height > best.width * best.height) best = { width, height };
    }
  }
  return { type: 'heic', ...best, complete: null };
}

// ---------- import policy ----------

/** Working copies above this many pixels get downscaled on import. Just above a 48 MP iPhone photo. */
export const MAX_WORKING_PIXELS = 50_000_000;
/** Anything above this is refused outright (it's almost certainly not a real photo). */
export const MAX_SOURCE_PIXELS = 400_000_000;

export type ImportDecision =
  | { action: 'accept'; size: Size }
  | { action: 'downscale'; from: Size; to: Size }
  | { action: 'reject'; reason: string };

/** What to do with a file before decoding it, from its header alone. */
export function importDecision(header: ImageHeader): ImportDecision {
  if (header.type === 'unknown') return { action: 'reject', reason: "This file isn't a photo Stitcher can open" };
  if (header.complete === false) return { action: 'reject', reason: 'This photo is incomplete. If it’s in iCloud, wait for it to download and try again' };
  const size = header.display;
  if (!size || size.width < 1 || size.height < 1) return { action: 'reject', reason: "This photo's size can't be read" };
  const pixels = size.width * size.height;
  if (pixels > MAX_SOURCE_PIXELS) return { action: 'reject', reason: 'This image is too large to edit on a phone' };
  if (pixels <= MAX_WORKING_PIXELS) return { action: 'accept', size };
  const k = Math.sqrt(MAX_WORKING_PIXELS / pixels);
  return { action: 'downscale', from: size, to: { width: Math.floor(size.width * k), height: Math.floor(size.height * k) } };
}
