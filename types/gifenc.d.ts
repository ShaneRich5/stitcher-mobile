// gifenc (MIT, https://github.com/mattdesl/gifenc) ships no TypeScript types. These cover the
// parts src/core/gif-encode.ts uses; signatures follow gifenc 1.0.3's README and source.
declare module 'gifenc' {
  export type Palette = number[][];
  export type QuantizeFormat = 'rgb565' | 'rgb444' | 'rgba4444';

  export type QuantizeOptions = {
    format?: QuantizeFormat;
    oneBitAlpha?: boolean | number;
    clearAlpha?: boolean;
    clearAlphaThreshold?: number;
    clearAlphaColor?: number;
  };

  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number, options?: QuantizeOptions): Palette;
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: Palette, format?: QuantizeFormat): Uint8Array;

  export type WriteFrameOptions = {
    palette?: Palette;
    /** Only read when the encoder was created with `auto: false`. */
    first?: boolean;
    transparent?: boolean;
    transparentIndex?: number;
    /** Milliseconds; written as hundredths of a second (`Math.round(delay / 10)`). */
    delay?: number;
    /** 0 = loop forever, -1 = play once (no loop block), n = repeat n times. First frame only. */
    repeat?: number;
    colorDepth?: number;
    dispose?: number;
  };

  export type GifStream = {
    reset(): void;
    bytesView(): Uint8Array;
    bytes(): Uint8Array;
  };

  export type Encoder = {
    reset(): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    readonly buffer: ArrayBuffer;
    readonly stream: GifStream;
    writeHeader(): void;
    writeFrame(index: Uint8Array, width: number, height: number, options?: WriteFrameOptions): void;
  };

  export function GIFEncoder(options?: { initialCapacity?: number; auto?: boolean }): Encoder;
}
