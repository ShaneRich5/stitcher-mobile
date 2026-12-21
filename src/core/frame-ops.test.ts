import { frameRect, intersectRect, isEmptyRect, isVisible, parseColor, toCss, visibleRect, type DrawOp } from './frame-ops';

describe('rectangles', () => {
  it('intersects overlapping rectangles and gives an empty one otherwise', () => {
    expect(intersectRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 2, width: 10, height: 4 })).toEqual({ x: 5, y: 2, width: 5, height: 4 });
    const apart = intersectRect({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 20, width: 5, height: 5 });
    expect(apart.width).toBe(0);
    expect(apart.height).toBe(0);
    expect(isEmptyRect(apart)).toBe(true);
    expect(isEmptyRect(frameRect(2, 2))).toBe(false);
  });

  it('knows what part of an op shows, and whether any of it does', () => {
    const fill: DrawOp = { kind: 'fill', rect: { x: -5, y: -5, width: 20, height: 20 }, clip: frameRect(10, 10), color: { r: 0, g: 0, b: 0, a: 1 }, role: 'background', depth: 0 };
    expect(visibleRect(fill)).toEqual(frameRect(10, 10));
    expect(isVisible(fill)).toBe(true);
    expect(isVisible({ ...fill, color: { r: 0, g: 0, b: 0, a: 0 } })).toBe(false);
    expect(isVisible({ ...fill, clip: { x: 50, y: 50, width: 1, height: 1 } })).toBe(false);
    const image: DrawOp = { kind: 'image', imageId: 'a', rect: frameRect(10, 10), clip: frameRect(10, 10), opacity: 0, depth: 0 };
    expect(isVisible(image)).toBe(false);
    expect(isVisible({ ...image, opacity: 0.5 })).toBe(true);
  });
});

describe('colors', () => {
  it('parses the hex and rgb() colors the tools use', () => {
    expect(parseColor('#000000')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseColor('#FF8000')).toEqual({ r: 255, g: 128, b: 0, a: 1 });
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#ff000080')).toEqual({ r: 255, g: 0, b: 0, a: 0.502 });
    expect(parseColor('rgba(0, 0, 0, 0.065)')).toEqual({ r: 0, g: 0, b: 0, a: 0.065 });
    expect(parseColor('rgb(10 20 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor('transparent').a).toBe(0);
  });

  it('falls back to black for anything else, and round-trips through CSS', () => {
    expect(parseColor('papayawhip')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseColor('#12345')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(toCss({ r: 1, g: 2, b: 3, a: 0.5 })).toBe('rgba(1, 2, 3, 0.5)');
    expect(parseColor(toCss({ r: 1, g: 2, b: 3, a: 0.5 }))).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
  });
});
