import { importDecision, MAX_SOURCE_PIXELS, sniffImage, type ImageHeader } from './image-header';

/** A minimal JPEG: SOI, an EXIF APP1 with one Orientation entry, a SOF0, then EOI. */
function jpeg(width: number, height: number, orientation: number, order: 'II' | 'MM'): Uint8Array {
  const le = order === 'II';
  const u16 = (n: number) => (le ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const u32 = (n: number) => (le ? [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24] : [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  const tiff = [...order.split('').map((c) => c.charCodeAt(0)), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0)];
  const exif = [...'Exif'.split('').map((c) => c.charCodeAt(0)), 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 0xff, ...exif];
  const sof = [0xff, 0xc0, 0, 17, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, ...app1, ...sof, 0xff, 0xd9]);
}

describe('sniffImage', () => {
  it('reads size and orientation from little- and big-endian EXIF', () => {
    for (const order of ['II', 'MM'] as const) {
      const h = sniffImage(jpeg(4032, 3024, 6, order));
      expect(h).toMatchObject({ type: 'jpeg', width: 4032, height: 3024, orientation: 6, complete: true });
      expect(h.display).toEqual({ width: 3024, height: 4032 });
    }
  });

  it('notices a JPEG that is cut off', () => {
    const whole = jpeg(100, 50, 1, 'II');
    expect(sniffImage(whole.subarray(0, whole.length - 2)).complete).toBe(false);
  });

  it('calls empty or unrecognized bytes unknown instead of throwing', () => {
    expect(sniffImage(new Uint8Array())).toEqual({ type: 'unknown', complete: null });
    expect(sniffImage(new Uint8Array([0xff, 0xd8])).type).toBe('unknown');
    expect(() => sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))).not.toThrow();
  });
});

describe('importDecision', () => {
  const ok = (width: number, height: number): ImageHeader => ({ type: 'jpeg', width, height, display: { width, height }, complete: true });

  it('accepts a 48 MP iPhone photo as is', () => {
    expect(importDecision(ok(8064, 6048)).action).toBe('accept');
  });

  it('downscales a giant to the working limit, keeping its shape', () => {
    const d = importDecision(ok(16000, 8000));
    expect(d.action).toBe('downscale');
    if (d.action === 'downscale') {
      expect(d.to.width * d.to.height).toBeLessThanOrEqual(50_000_000);
      expect(d.to.width / d.to.height).toBeCloseTo(2, 2);
    }
  });

  it('refuses absurd sizes, unreadable sizes and incomplete files', () => {
    const side = Math.ceil(Math.sqrt(MAX_SOURCE_PIXELS)) + 1;
    expect(importDecision(ok(side, side)).action).toBe('reject');
    expect(importDecision({ type: 'png', complete: true }).action).toBe('reject');
    expect(importDecision({ ...ok(10, 10), complete: false }).action).toBe('reject');
  });

  it('trusts a HEIC whose completeness it cannot check', () => {
    expect(importDecision({ ...ok(640, 480), type: 'heic', complete: null }).action).toBe('accept');
  });
});
