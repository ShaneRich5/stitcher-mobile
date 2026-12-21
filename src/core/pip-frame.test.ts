/**
 * The `drawPipFrame` tests PORTED FROM THE WEB APP (ShaneRich5/stitcher, src/lib/pip.test.ts).
 * The web records what a fake canvas is asked to draw; here the plan *is* that record: an image
 * op's `rect` is where the web's recorder sees `drawImage` land on screen.
 * The rest (clips, shadows, export frames) covers what the mobile renderers rely on.
 */
import type { DrawOp, ImageOp } from './frame-ops';
import {
  createPipDoc,
  defaultInset,
  insetRect,
  pipFrameTimes,
  PIP_MAX_DEPTH,
  PIP_MAX_SCALE,
  PIP_MIN_SCALE,
  type PipDoc,
  type PipItem,
} from './pip';
import { pipFrameIndexAt, pipFramePlan, pipVideoFrames, pipVideoSpec, PIP_SHADOW_LAYERS } from './pip-frame';
import { expandRuns } from './video-spec';

const item = (id: string, patch: Partial<PipItem> = {}): PipItem => ({
  id,
  name: `${id}.jpg`,
  imageId: id,
  naturalWidth: 1080,
  naturalHeight: 1920,
  inset: defaultInset(),
  ...patch,
});

/** Same helper as the web test: zooming in, looping, 1 s holds and 0.5 s zooms. */
const withItems = (n: number, patch: Partial<PipDoc> = {}): PipDoc => ({
  ...createPipDoc(),
  direction: 'in',
  stutterStyle: 'bursts',
  loop: true,
  holdMs: 1000,
  transitionMs: 500,
  ...patch,
  items: Array.from({ length: n }, (_, i) => item(String(i))),
});

/** The web recorder's `draws`: image ops only. */
const draws = (ops: DrawOp[]) =>
  ops.filter((op): op is ImageOp => op.kind === 'image').map((op) => ({ id: op.imageId, x: op.rect.x, y: op.rect.y, w: op.rect.width, h: op.rect.height }));

describe('pipFramePlan (web drawPipFrame parity)', () => {
  it('draws the held photo full frame, with the next one in its window', () => {
    const doc = withItems(2, { loop: false });
    const ops = pipFramePlan(doc, 0);
    const d = draws(ops);
    expect(d.map((x) => x.id)).toEqual(['0', '1']);
    const r = insetRect(defaultInset(), doc.width, doc.height);
    expect(d[1]).toMatchObject({ x: r.x, y: r.y });
    expect(d[1]!.w).toBeCloseTo(r.width);
    // Web: the save/restore stack is balanced. Here: one level per window, nothing left open.
    expect(ops.filter((op) => op.kind === 'image').map((op) => op.depth)).toEqual([0, 1]);
  });

  it('lands the next photo exactly full frame at the end of a transition', () => {
    const doc = withItems(2, { loop: false });
    const next = draws(pipFramePlan(doc, 1500 - 1e-7)).find((d) => d.id === '1')!;
    expect(next.x).toBeCloseTo(0, 3);
    expect(next.y).toBeCloseTo(0, 3);
    expect(next.w).toBeCloseTo(doc.width, 3);
    expect(next.h).toBeCloseTo(doc.height, 3);
  });

  it('stops nesting a loop at the depth limit or once a window is too small to see', () => {
    const deep = withItems(2);
    deep.items.forEach((i) => (i.inset = { x: 0.5, y: 0.5, scale: PIP_MAX_SCALE }));
    expect(draws(pipFramePlan(deep, 0)).length).toBe(PIP_MAX_DEPTH + 1);

    const tiny = withItems(2);
    tiny.items.forEach((i) => (i.inset = { x: 0.5, y: 0.5, scale: PIP_MIN_SCALE }));
    expect(draws(pipFramePlan(tiny, 0)).length).toBeLessThan(PIP_MAX_DEPTH + 1);
  });

  it('draws the same frame for the same time, however it got there', () => {
    const doc = withItems(3);
    const first = pipFramePlan(doc, 2600);
    pipFramePlan(doc, 400);
    pipFramePlan(doc, 4100);
    expect(pipFramePlan(doc, 2600)).toEqual(first);
  });

  it('skips missing photos and empty docs without throwing', () => {
    expect(draws(pipFramePlan(withItems(3), 1200, () => false))).toEqual([]);
    expect(() => pipFramePlan(withItems(0), 0)).not.toThrow();
    expect(() => pipFramePlan(withItems(1), 0)).not.toThrow();
  });
});

describe('pipFramePlan (mobile renderers)', () => {
  it('starts with the background over the whole frame, and an empty doc is only that', () => {
    const doc = withItems(0, { background: '#ff0000' });
    expect(pipFramePlan(doc, 0)).toEqual([
      { kind: 'fill', rect: { x: 0, y: 0, width: 1080, height: 1920 }, clip: { x: 0, y: 0, width: 1080, height: 1920 }, color: { r: 255, g: 0, b: 0, a: 1 }, role: 'background', depth: 0 },
    ]);
  });

  it('clips each nested photo to its window, inside the clips above it', () => {
    const doc = withItems(2, { loop: false });
    const [outer, inner] = pipFramePlan(doc, 0).filter((op) => op.kind === 'image');
    expect(outer!.clip).toEqual({ x: 0, y: 0, width: 1080, height: 1920 });
    const r = insetRect(defaultInset(), doc.width, doc.height);
    expect(inner!.clip.x).toBeCloseTo(r.x);
    expect(inner!.clip.y).toBeCloseTo(r.y);
    expect(inner!.clip.width).toBeCloseTo(r.width);
    expect(inner!.clip.height).toBeCloseTo(r.height);

    // Deeper windows are never bigger than the ones holding them.
    const deep = pipFramePlan(withItems(2, { items: [item('0'), item('1')] }), 0).filter((op) => op.kind === 'image');
    for (let i = 1; i < deep.length; i++) {
      expect(deep[i]!.clip.width).toBeLessThanOrEqual(deep[i - 1]!.clip.width + 1e-9);
      expect(deep[i]!.clip.x).toBeGreaterThanOrEqual(deep[i - 1]!.clip.x - 1e-9);
    }
  });

  it('draws the layered window shadow only when it is on, under the parent clip', () => {
    const on = pipFramePlan(withItems(2, { loop: false, insetShadow: true }), 0);
    const shadows = on.filter((op) => op.kind === 'fill' && op.role === 'shadow');
    expect(shadows).toHaveLength(PIP_SHADOW_LAYERS);
    expect(shadows.every((op) => op.depth === 0 && op.clip.width === 1080)).toBe(true);
    expect(shadows[0]!.kind === 'fill' && shadows[0]!.color).toEqual({ r: 0, g: 0, b: 0, a: 0.065 });
    // The widest layer first, each a little smaller, all offset down by half the pad.
    expect(shadows[0]!.rect.width).toBeGreaterThan(shadows[4]!.rect.width);
    // Shadows sit between the host photo and the window's content.
    const kinds = on.map((op) => (op.kind === 'image' ? `image:${op.imageId}` : op.role));
    expect(kinds.indexOf('shadow')).toBeGreaterThan(kinds.indexOf('image:0'));
    expect(kinds.lastIndexOf('shadow')).toBeLessThan(kinds.indexOf('image:1'));

    const off = pipFramePlan(withItems(2, { loop: false, insetShadow: false }), 0);
    expect(off.some((op) => op.kind === 'fill' && op.role === 'shadow')).toBe(false);
  });
});

describe('export frames', () => {
  // The iPhone smoke checklist's Photo in Photo case: 3 photos, default settings.
  const smoke = { ...createPipDoc(), items: [item('a'), item('b'), item('c')] };

  it('plans exactly pipFrameTimes(doc) frames (66 for the smoke checklist case)', () => {
    expect(pipVideoFrames(smoke)).toHaveLength(pipFrameTimes(smoke).length);
    expect(pipFrameTimes(smoke)).toHaveLength(66);
  });

  it('starts on photo 1 in full and ends on photo 3 in full (smoke V3)', () => {
    const frames = pipVideoFrames(smoke);
    const first = frames[0]!.find((op) => op.kind === 'image')!;
    const last = frames[frames.length - 1]!.find((op) => op.kind === 'image')!;
    expect(first).toMatchObject({ imageId: 'a', depth: 0 });
    expect(last).toMatchObject({ imageId: 'c', depth: 0 });
  });

  it('builds an encoder spec whose runs add up to every frame, in order', () => {
    const sources = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, { uri: `file:///${id}.jpg`, naturalWidth: 1080, naturalHeight: 1920 }]));
    const spec = pipVideoSpec(smoke, sources);
    expect(spec).toMatchObject({ width: 1080, height: 1920, fps: 30, frameCount: 66 });
    expect(spec.runs.reduce((n, r) => n + r.count, 0)).toBe(66);
    // Holds and stop-motion poses repeat, so there are far fewer runs than frames.
    expect(spec.runs.length).toBeLessThan(66);
    expect(expandRuns(spec)).toHaveLength(66);
    expect(spec.images.map((i) => i.uri)).toEqual(['file:///a.jpg', 'file:///b.jpg', 'file:///c.jpg']);
  });

  it('maps a preview time to the export frame shown then', () => {
    expect(pipFrameIndexAt(smoke, 0)).toBe(0);
    expect(pipFrameIndexAt(smoke, 1000 / 30)).toBe(1);
    expect(pipFrameIndexAt(smoke, 1000 / 30 - 0.01)).toBe(0);
    expect(pipFrameIndexAt(smoke, 99999)).toBe(65);
    expect(pipFrameIndexAt(smoke, -5)).toBe(0);
  });
});
