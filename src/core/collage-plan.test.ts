/**
 * Mobile additions to the collage port (src/core/collage.ts): the frame plan that replaces the
 * web's canvas drawing, the export frame times, the draw list for an encoder and cutout paths.
 * The expected values follow the web's `drawCollageFrame` step by step, with the Steady pace.
 */
import {
  collageDraws,
  collageDurationMs,
  collageExportBlocker,
  collageFramePlan,
  collageFrameTimes,
  coverBox,
  createCollageDoc,
  cutoutPath,
  type CollageDoc,
  type CollageItem,
  type CollageLayer,
} from './collage'

const item = (id: string, patch: Partial<CollageItem> = {}): CollageItem => ({
  id,
  name: `${id}.jpg`,
  imageId: `img-${id}`,
  naturalWidth: 1080,
  naturalHeight: 1920,
  cutoutId: `cut-${id}`,
  failed: false,
  ...patch,
})

const docWith = (n: number, patch: Partial<CollageDoc> = {}): CollageDoc => ({
  ...createCollageDoc(),
  items: Array.from({ length: n }, (_, i) => item(String(i))),
  ...patch,
})

/** The layers as short strings, `kind:item@opacity`, for readable expectations. */
const summary = (layers: CollageLayer[]) =>
  layers.map((l) => (l.kind === 'fill' ? `${l.key}@${round(l.opacity)}` : `${l.kind}:${l.itemId}@${round(l.opacity)}`))
const round = (n: number) => Math.round(n * 100) / 100
const FULL = { x: 0, y: 0, width: 1080, height: 1920 }

describe('coverBox', () => {
  it('fills the frame exactly with a photo of the same shape', () => {
    expect(coverBox(item('a'), 1080, 1920)).toEqual(FULL)
  })

  it('covers the frame with a wide photo, centered, reaching past both sides', () => {
    expect(coverBox(item('a', { naturalWidth: 2000, naturalHeight: 1000 }), 1080, 1920)).toEqual({
      x: -1380,
      y: 0,
      width: 3840,
      height: 1920,
    })
  })
})

describe('collageFramePlan, Instagram style (the default)', () => {
  const doc = docWith(3)

  it('opens on the overlay and photo 1 in full, with no cutouts', () => {
    const plan = collageFramePlan(doc, 0)
    expect(summary(plan.layers)).toEqual(['overlay@1', 'photo:0@1'])
    expect(plan.layers[1]).toMatchObject({ rect: FULL, index: 0 })
    expect(plan).toMatchObject({ width: 1080, height: 1920, timeMs: 0 })
  })

  it('brings photo 2’s subject in over photo 1, rising into place', () => {
    // Arrival 0 starts at 350 ms; halfway through the subject's 450 ms fade it is 6 px low:
    // (1 - easeOut(0.5)) × 1920 × 0.025 = 0.125 × 48.
    const mid = collageFramePlan(doc, 350 + 225)
    expect(summary(mid.layers)).toEqual(['overlay@1', 'photo:0@1', 'cutout:1@0.5'])
    expect(mid.layers[2]).toMatchObject({ rect: { ...FULL, y: 6 } })
    // Fully in: no offset left. Its photo hasn't started (0 opacity), so it isn't planned.
    const full = collageFramePlan(doc, 800)
    expect(summary(full.layers)).toEqual(['overlay@1', 'photo:0@1', 'cutout:1@1'])
    expect(full.layers[2]).toMatchObject({ rect: FULL })
  })

  it('fades photo 2 in under its subject, then drops the subject once the photo is in', () => {
    expect(summary(collageFramePlan(doc, 1275).layers)).toEqual(['overlay@1', 'photo:0@1', 'photo:1@0.5', 'cutout:1@1'])
    expect(summary(collageFramePlan(doc, 1500).layers)).toEqual(['overlay@1', 'photo:0@1', 'photo:1@1'])
  })

  it('ends on photo 1 back in full, so the loop meets its start', () => {
    expect(summary(collageFramePlan(doc, collageDurationMs(doc)).layers)).toEqual(['overlay@1', 'photo:2@1', 'photo:0@1'])
  })

  it('plans no cutout until the photo has one', () => {
    const waiting = { ...doc, items: doc.items.map((it) => ({ ...it, cutoutId: null })) }
    expect(summary(collageFramePlan(waiting, 800).layers)).toEqual(['overlay@1', 'photo:0@1'])
  })

  it('shows a lone photo throughout, and nothing but the overlay without photos', () => {
    expect(summary(collageFramePlan(docWith(1), 1000).layers)).toEqual(['overlay@1', 'photo:0@1'])
    expect(summary(collageFramePlan(createCollageDoc(), 0).layers)).toEqual(['overlay@1'])
  })
})

describe('collageFramePlan, stacks', () => {
  // Steady: a subject every 1.5 s, its photo 0.7 s behind, 0.45 s fades, 25% dim.
  const flat = docWith(3, { style: 'stack', parallax: 0 })

  it('starts on the overlay and the dim alone', () => {
    expect(summary(collageFramePlan(flat, 0).layers)).toEqual(['overlay@1', 'dim@0.25'])
  })

  it('draws backgrounds under the dim and subjects over it', () => {
    expect(summary(collageFramePlan(flat, 1150).layers)).toEqual(['overlay@1', 'photo:0@1', 'dim@0.25', 'cutout:0@1'])
  })

  it('stacks the subjects while the photos fade away', () => {
    // At 1725 photo 0 is halfway out and subject 1 is fading in; both subjects are drawn.
    expect(summary(collageFramePlan(flat, 1725).layers)).toEqual(['overlay@1', 'photo:0@0.5', 'dim@0.25', 'cutout:0@1', 'cutout:1@0.5'])
    expect(summary(collageFramePlan(flat, collageDurationMs(flat)).layers)).toEqual([
      'overlay@1',
      'dim@0.25',
      'cutout:0@1',
      'cutout:1@1',
      'cutout:2@1',
    ])
  })

  it('skips photos hidden under a newer one that is fully in, when photos stay', () => {
    const stay = { ...flat, backgrounds: 'stay' as const }
    // Photo 1 is fully in at 1500 + 700 + 450 = 2650.
    expect(summary(collageFramePlan(stay, 2649).layers)).toContain('photo:0@1')
    expect(summary(collageFramePlan(stay, 2650).layers)).toEqual(['overlay@1', 'photo:1@1', 'dim@0.25', 'cutout:0@1', 'cutout:1@1'])
  })

  it('leaves the dim out when it is off', () => {
    expect(summary(collageFramePlan({ ...flat, dim: 0 }, 0).layers)).toEqual(['overlay@1'])
  })

  it('zooms the subject three times as far as its photo, around the subject’s center', () => {
    const anchor = { x: 0.25, y: 0.75 }
    const doc = docWith(1, { style: 'stack', backgrounds: 'stay', parallax: 1 })
    doc.items[0] = { ...doc.items[0]!, anchor }
    const end = collageFramePlan(doc, collageDurationMs(doc))
    const photo = end.layers.find((l) => l.kind === 'photo')!
    const cutout = end.layers.find((l) => l.kind === 'cutout')!
    if (photo.kind === 'fill' || cutout.kind === 'fill') throw new Error('expected image layers')
    // At the end of the move: 4% and 12% bigger.
    expect(photo.rect.width / 1080).toBeCloseTo(1.04)
    expect(cutout.rect.width / 1080).toBeCloseTo(1.12)
    // The anchor stays where it was in the frame (270, 1440).
    for (const { rect } of [photo, cutout]) {
      expect(rect.x + anchor.x * rect.width).toBeCloseTo(270)
      expect(rect.y + anchor.y * rect.height).toBeCloseTo(1440)
    }
  })

  it('zooms around the center when the photo has no cutout or anchor yet', () => {
    const doc = docWith(1, { style: 'stack', backgrounds: 'stay', parallax: 1 })
    doc.items[0] = { ...doc.items[0]!, cutoutId: null, anchor: { x: 0, y: 0 } }
    const photo = collageFramePlan(doc, collageDurationMs(doc)).layers.find((l) => l.kind === 'photo')!
    if (photo.kind === 'fill') throw new Error('expected an image layer')
    expect(photo.rect.x + photo.rect.width / 2).toBeCloseTo(540)
    expect(photo.rect.y + photo.rect.height / 2).toBeCloseTo(960)
  })
})

describe('layer keys', () => {
  it('are unique in every frame, in every style', () => {
    for (const patch of [{}, { style: 'stack' as const }, { style: 'stack' as const, backgrounds: 'stay' as const }]) {
      const doc = docWith(4, patch)
      for (let t = 0; t <= collageDurationMs(doc); t += 50) {
        const keys = collageFramePlan(doc, t).layers.map((l) => l.key)
        expect(new Set(keys).size).toBe(keys.length)
      }
    }
  })
})

describe('collageFrameTimes', () => {
  it('lists every frame at 30 fps, never one at the end', () => {
    const times = collageFrameTimes(docWith(3))
    expect(collageDurationMs(docWith(3))).toBe(4500)
    expect(times).toHaveLength(135)
    expect(times[0]).toBe(0)
    expect(times[1]).toBeCloseTo(33.333)
    expect(times.at(-1)!).toBeLessThan(4500)
  })

  it('is empty without photos', () => {
    expect(collageFrameTimes(createCollageDoc())).toEqual([])
  })
})

describe('collageDraws', () => {
  it('turns a plan into fills and image draws, looking files up by item', () => {
    const plan = collageFramePlan(docWith(3), 1275)
    const files = (id: string, kind: 'photo' | 'cutout') => `file:///${kind}-${id}.png`
    expect(collageDraws(plan, files)).toEqual([
      { kind: 'fill', color: '#000000', opacity: 1 },
      { kind: 'image', uri: 'file:///photo-0.png', rect: FULL, opacity: 1 },
      { kind: 'image', uri: 'file:///photo-1.png', rect: FULL, opacity: expect.closeTo(0.5) },
      { kind: 'image', uri: 'file:///cutout-1.png', rect: FULL, opacity: 1 },
    ])
  })

  it('skips layers whose file is not known', () => {
    const plan = collageFramePlan(docWith(3), 1275)
    const draws = collageDraws(plan, (id, kind) => (kind === 'cutout' ? null : `file:///${id}.jpg`))
    expect(draws.map((d) => d.kind)).toEqual(['fill', 'image', 'image'])
  })
})

describe('collageExportBlocker', () => {
  it('needs two photos, with every cutout finished or given up on', () => {
    expect(collageExportBlocker(docWith(1))).toBe('Add at least two photos')
    const doc = docWith(3)
    expect(collageExportBlocker(doc)).toBeNull()
    doc.items[1] = { ...doc.items[1]!, cutoutId: null }
    expect(collageExportBlocker(doc)).toBe('Waiting for 1 cutout')
    doc.items[1] = { ...doc.items[1]!, failed: true }
    expect(collageExportBlocker(doc)).toBeNull()
  })
})

describe('cutoutPath', () => {
  it('puts each attempt in its own file under cutouts/', () => {
    expect(cutoutPath('file:///cache/', 'abc', 1)).toBe('file:///cache/cutouts/abc-1.png')
    expect(cutoutPath('file:///cache', 'abc', 2)).toBe('file:///cache/cutouts/abc-2.png')
  })

  it('keeps the name file-safe', () => {
    expect(cutoutPath('file:///cache', '../evil id', 0)).toBe('file:///cache/cutouts/evil-id-1.png')
  })
})
