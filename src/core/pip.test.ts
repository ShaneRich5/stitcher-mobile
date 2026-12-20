/**
 * PORTED FROM THE WEB APP (ShaneRich5/stitcher, src/lib/pip.test.ts) with the drawing tests
 * removed. These are the parity tests: if one fails, the phone and the website would export
 * different videos from the same settings.
 */
import {
  applyInsetToAll,
  applyPhotoHolds,
  aspectPresetFor,
  clampInset,
  createPipDoc,
  defaultInset,
  dimensionError,
  exportFrameCount,
  ease,
  frameStutterProgress,
  isFrameStutter,
  initialInset,
  placeInset,
  placeWindows,
  exportBlocker,
  insetRect,
  itemIndexAt,
  itemStartMs,
  moveItem,
  photoBox,
  PIP_MAX_SCALE,
  PIP_MIN_SCALE,
  PIP_PACES,
  PIP_STUTTER_MOVE,
  PIP_STUTTER_STEPS,
  pipDurationMs,
  pipFrameTimes,
  pipPaceFor,
  pipPhaseAt,
  pipTimeline,
  pipViewAt,
  removeItem,
  resizeDoc,
  sizeFor,
  windowContent,
  windowHost,
  windowOwner,
  zoomProgress,
  type PipDoc,
  type PipItem,
  type PipView,
} from './pip'
import { FORMAT_PRESETS } from './formats'

const item = (id: string, patch: Partial<PipItem> = {}): PipItem => ({
  id,
  name: `${id}.jpg`,
  imageId: id,
  naturalWidth: 1080,
  naturalHeight: 1920,
  inset: defaultInset(),
  ...patch,
})

/** A doc for the geometry tests, zooming in unless a test says otherwise. */
const withItems = (n: number, patch: Partial<PipDoc> = {}): PipDoc => ({
  ...createPipDoc(),
  direction: 'in',
  stutterStyle: 'bursts',
  loop: true,
  holdMs: 1000,
  transitionMs: 500,
  ...patch,
  items: Array.from({ length: n }, (_, i) => item(String(i))),
})

/** Where a point of the `scene` frame (fractions) lands on screen (fractions), for `view`. */
const toScreen = (view: PipView, px: number, py: number) => ({ x: (px - view.x) / view.m, y: (py - view.y) / view.m })

describe('createPipDoc', () => {
  it('starts as a 1080 × 1920, 30 fps MP4 that zooms out with a stutter, without a loop', () => {
    const doc = createPipDoc()
    expect(doc).toMatchObject({ width: 1080, height: 1920, fps: 30, format: 'mp4', direction: 'out', stutter: true, loop: false, items: [] })
    expect(dimensionError(doc.width, doc.height)).toBeNull()
  })

  it('opens on a clean first photo by default: zooming out, photo 0 has no window at t=0', () => {
    const doc = { ...createPipDoc(), items: Array.from({ length: 3 }, (_, i) => item(String(i))) }
    expect(doc.direction).toBe('out')
    expect(windowOwner(doc, 0)).toBeNull()
  })

  it('a looping zoom-out opens with the last photo nested in the first', () => {
    const doc = { ...createPipDoc(), loop: true, items: Array.from({ length: 3 }, (_, i) => item(String(i))) }
    expect(windowOwner(doc, 0)).not.toBeNull()
  })

  it('opens with a centered window wholly inside the frame', () => {
    expect(clampInset(defaultInset())).toEqual(defaultInset())
  })
})

describe('clampInset', () => {
  it('keeps the size within bounds', () => {
    expect(clampInset({ x: 0.5, y: 0.5, scale: 0.01 }).scale).toBe(PIP_MIN_SCALE)
    expect(clampInset({ x: 0.5, y: 0.5, scale: 3 }).scale).toBe(PIP_MAX_SCALE)
  })

  it('pulls a window back inside the frame', () => {
    expect(clampInset({ x: 0.98, y: 0.01, scale: 0.4 })).toEqual({ x: 0.8, y: 0.2, scale: 0.4 })
  })

  it('falls back to the default for missing or broken values', () => {
    expect(clampInset({ x: Number.NaN, y: undefined, scale: Number.POSITIVE_INFINITY })).toEqual(defaultInset())
    expect(clampInset(null)).toEqual(defaultInset())
  })
})

describe('insetRect', () => {
  it('has the output aspect ratio in any format', () => {
    for (const p of FORMAT_PRESETS) {
      const r = insetRect({ x: 0.3, y: 0.7, scale: 0.25 }, p.width, p.height)
      expect(r.width / r.height).toBeCloseTo(p.width / p.height, 9)
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y + r.height).toBeLessThanOrEqual(p.height + 1e-9)
    }
  })
})

describe('photoBox', () => {
  it('covers the frame, cropping around the focus', () => {
    const landscape = { naturalWidth: 4000, naturalHeight: 3000 }
    const centered = photoBox(landscape, 1080, 1920, 'cover')
    expect(centered.height).toBeCloseTo(1920)
    expect(centered.x).toBeCloseTo((1080 - centered.width) / 2)
    expect(photoBox({ ...landscape, focusX: 0 }, 1080, 1920, 'cover').x).toBeCloseTo(0)
    expect(photoBox({ ...landscape, focusX: 1 }, 1080, 1920, 'cover').x).toBeCloseTo(1080 - centered.width)
  })

  it('fits the whole photo without stretching it', () => {
    const box = photoBox({ naturalWidth: 4000, naturalHeight: 3000 }, 1080, 1920, 'contain')
    expect(box.width).toBeCloseTo(1080)
    expect(box.width / box.height).toBeCloseTo(4 / 3)
  })
})

describe('sizes', () => {
  it('gives Full HD both ways and square from the shared formats', () => {
    const preset = (id: string) => FORMAT_PRESETS.find((p) => p.id === id)!
    expect(sizeFor(preset('story'), 1920)).toEqual({ width: 1080, height: 1920 })
    expect(sizeFor(preset('wide'), 1920)).toEqual({ width: 1920, height: 1080 })
    expect(sizeFor(preset('square'), 1080)).toEqual({ width: 1080, height: 1080 })
  })

  it('always gives even sizes, and keeps the ratio within rounding', () => {
    for (const p of FORMAT_PRESETS) {
      for (const long of [1920, 1080, 720, 480]) {
        const { width, height } = sizeFor(p, long)
        expect(width % 2).toBe(0)
        expect(height % 2).toBe(0)
        expect(aspectPresetFor(width, height)?.id).toBe(p.id)
      }
    }
  })

  it('calls a size with no shared ratio custom', () => {
    expect(aspectPresetFor(1000, 700)).toBeNull()
  })

  it('explains a size that can’t be exported', () => {
    expect(dimensionError(1081, 1920)).toMatch(/even/)
    expect(dimensionError(0, 1920)).toMatch(/whole number/)
    expect(dimensionError(1080.5, 1920)).toMatch(/whole number/)
    expect(dimensionError(8000, 1080)).toMatch(/at most/)
    expect(dimensionError(1000, 700)).toBeNull()
  })

  it('keeps windows where they were when the size or ratio changes', () => {
    const doc = withItems(2)
    doc.items[0]!.inset = { x: 0.3, y: 0.65, scale: 0.3 }
    const wide = resizeDoc(doc, 1920, 1080)
    expect(wide.items[0]!.inset).toEqual({ x: 0.3, y: 0.65, scale: 0.3 })
    expect([wide.width, wide.height]).toEqual([1920, 1080])
  })
})

describe('pipTimeline', () => {
  it('holds each photo, then hands it to the next, and loops back to the first', () => {
    const doc = withItems(3)
    expect(pipTimeline(doc).map((s) => (s.kind === 'hold' ? `h${s.index}` : `t${s.from}${s.to}`))).toEqual([
      'h0',
      't01',
      'h1',
      't12',
      'h2',
      't20',
    ])
    expect(pipDurationMs(doc)).toBe(3 * 1500)
  })

  it('ends on the last hold without looping', () => {
    const doc = withItems(3, { loop: false })
    expect(pipTimeline(doc).at(-1)).toMatchObject({ kind: 'hold', index: 2 })
    expect(pipDurationMs(doc)).toBe(3 * 1000 + 2 * 500)
  })

  it('uses a photo’s own timing over the doc’s', () => {
    const doc = withItems(2)
    doc.items[1] = { ...doc.items[1]!, holdMs: 200, transitionMs: 100 }
    expect(pipDurationMs(doc)).toBe(1000 + 500 + 200 + 100)
    expect(itemStartMs(doc, 1)).toBe(1500)
  })

  it('ignores broken timing', () => {
    const doc = withItems(2, { holdMs: -5, transitionMs: Number.NaN })
    expect(pipDurationMs(doc)).toBe(0)
  })

  it('has no transitions with fewer than two photos', () => {
    expect(pipTimeline(withItems(1))).toEqual([{ kind: 'hold', index: 0, startMs: 0, endMs: 1000 }])
    expect(pipDurationMs(withItems(0))).toBe(0)
  })
})

describe('pipPhaseAt', () => {
  const doc = withItems(3)

  it('finds the hold or the transition, with its progress', () => {
    expect(pipPhaseAt(doc, 0)).toEqual({ kind: 'hold', index: 0 })
    expect(pipPhaseAt(doc, 1250)).toEqual({ kind: 'transition', from: 0, to: 1, progress: 0.5 })
    expect(pipPhaseAt(doc, 1500)).toEqual({ kind: 'hold', index: 1 })
  })

  it('wraps a loop, so its end is its start', () => {
    expect(pipPhaseAt(doc, 4500)).toEqual(pipPhaseAt(doc, 0))
    expect(pipPhaseAt(doc, 4500 + 1250)).toEqual(pipPhaseAt(doc, 1250))
    expect(pipPhaseAt(doc, -250)).toEqual(pipPhaseAt(doc, 4250))
  })

  it('stays on the last photo past the end without looping', () => {
    const once = withItems(3, { loop: false })
    expect(pipPhaseAt(once, 99999)).toEqual({ kind: 'hold', index: 2 })
    expect(pipPhaseAt(once, -10)).toEqual({ kind: 'hold', index: 0 })
  })

  it('cuts straight across a zero-length transition', () => {
    const cut = withItems(2, { transitionMs: 0 })
    expect(pipPhaseAt(cut, 999)).toEqual({ kind: 'hold', index: 0 })
    expect(pipPhaseAt(cut, 1000)).toEqual({ kind: 'hold', index: 1 })
  })

  it('is the same however it’s reached', () => {
    const times = [3100, 200, 4400, 1250, 3100]
    expect(pipPhaseAt(doc, times[0]!)).toEqual(pipPhaseAt(doc, times[4]!))
  })

  it('names the photo on screen or arriving', () => {
    expect(itemIndexAt(doc, 1200)).toBe(1)
    expect(itemIndexAt(doc, 4200)).toBe(0)
    expect(pipPhaseAt(withItems(0), 10)).toEqual({ kind: 'empty' })
  })
})

describe('ease', () => {
  it('starts at 0 and ends at 1 for every easing', () => {
    for (const e of ['linear', 'ease-out', 'ease-in-out'] as const) {
      expect(ease(e, 0)).toBe(0)
      expect(ease(e, 1)).toBe(1)
      expect(ease(e, -1)).toBe(0)
      expect(ease(e, 2)).toBe(1)
    }
    expect(ease('ease-in-out', 0.5)).toBeCloseTo(0.5)
    expect(ease('ease-out', 0.5)).toBeGreaterThan(0.5)
  })
})

describe('zoomProgress', () => {
  const easings = ['linear', 'ease-out', 'ease-in-out'] as const

  it('just eases when the stutter is off', () => {
    for (const easing of easings)
      for (const p of [0, 0.1, 0.33, 0.5, 0.9, 1]) expect(zoomProgress({ easing, stutter: false }, p)).toBe(ease(easing, p))
  })

  it('stutters unless it’s turned off, so older docs keep the default', () => {
    expect(zoomProgress({ easing: 'linear' }, 0.1)).toBe(zoomProgress({ easing: 'linear', stutter: true }, 0.1))
    expect(zoomProgress({ easing: 'linear' }, 0.1)).not.toBe(zoomProgress({ easing: 'linear', stutter: false }, 0.1))
  })

  for (const easing of easings) {
    it(`stuttering (${easing}), moves in even bursts and sits still between them`, () => {
      const doc = { easing, stutter: true }
      expect(zoomProgress(doc, 0)).toBe(0)
      expect(zoomProgress(doc, 1)).toBe(1)
      expect(zoomProgress(doc, -1)).toBe(0)
      expect(zoomProgress(doc, 2)).toBe(1)
      const beat = 1 / PIP_STUTTER_STEPS
      for (let k = 0; k < PIP_STUTTER_STEPS; k++) {
        // Each burst covers an even share of the zoom, then holds there until the next beat.
        expect(zoomProgress(doc, k * beat)).toBeCloseTo(k * beat, 9)
        for (const f of [PIP_STUTTER_MOVE, (PIP_STUTTER_MOVE + 1) / 2, 0.999]) {
          expect(zoomProgress(doc, (k + f) * beat)).toBeCloseTo((k + 1) * beat, 9)
        }
      }
    })

    it(`stuttering (${easing}), never steps backwards`, () => {
      let previous = 0
      for (let p = 0; p <= 1; p += 0.001) {
        const z = zoomProgress({ easing, stutter: true }, p)
        expect(z).toBeGreaterThanOrEqual(previous - 1e-12)
        previous = z
      }
    })
  }
})

describe('frame-held stop motion', () => {
  it('is the new default but preserves the classic style for older docs', () => {
    expect(isFrameStutter(createPipDoc())).toBe(true)
    expect(isFrameStutter({ stutter: true })).toBe(false)
    expect(isFrameStutter({ stutter: false, stutterStyle: 'frames' })).toBe(false)
  })

  it('jumps immediately and holds exactly six intermediate poses for four output frames each', () => {
    const doc = { ...createPipDoc(), items: [item('a'), item('b')] }
    const at = (frame: number) => pipViewAt(doc, frame * 1000 / doc.fps)
    expect(at(5)).toMatchObject({ scene: 0, m: 1 })
    expect(at(6)!.scene).toBe(1)
    expect(at(6)!.m).toBeGreaterThan(doc.items[0]!.inset.scale)
    expect(doc.items[0]!.inset.scale / at(6)!.m).toBeCloseTo(0.64, 5)
    for (let i = 0; i < 6; i++) {
      const frame = 6 + i * 4
      expect(at(frame)).toEqual(at(frame + 1))
      expect(at(frame)).toEqual(at(frame + 2))
      expect(at(frame)).toEqual(at(frame + 3))
      expect(at(frame + 4)!.m).toBeGreaterThan(at(frame)!.m)
    }
    expect(at(30)).toEqual({ scene: 1, x: 0, y: 0, m: 1 })
    expect(at(35)).toEqual(at(30))
    expect(pipDurationMs(doc)).toBe(1200)
  })

  it('keeps preview and export poses identical within a frame and respects overrides', () => {
    const doc = { ...createPipDoc(), items: [item('a', { holdMs: 101, transitionMs: 201 }), item('b')] }
    expect(itemStartMs(doc, 1)).toBe(300)
    expect(pipViewAt(doc, 120)).toEqual(pipViewAt(doc, 100))
    expect(pipViewAt(doc, 300)).toEqual({ scene: 1, x: 0, y: 0, m: 1 })
  })

  it('uses bounded, monotonically increasing hard steps and lands exactly at the endpoint', () => {
    expect(frameStutterProgress(0, 6)).toBe(0.3)
    expect(frameStutterProgress(0.1, 6)).toBe(0.3)
    expect(frameStutterProgress(1, 6)).toBe(1)
    for (const steps of [2, 6, 12]) {
      let last = 0
      for (let i = 0; i <= 100; i++) {
        const next = frameStutterProgress(i / 100, steps)
        expect(next).toBeGreaterThanOrEqual(last)
        last = next
      }
    }
  })
})

describe('inset placement', () => {
  it('starts small and off center with stable varied placement', () => {
    const seeds = Array.from({ length: 20 }, (_, i) => String(i))
    const insets = seeds.map(initialInset)
    expect(new Set(insets.map((i) => `${i.x},${i.y}`)).size).toBeGreaterThan(1)
    for (const [i, inset] of insets.entries()) {
      expect(inset.scale).toBe(0.14)
      expect(inset.x === 0.5 && inset.y === 0.5).toBe(false)
      expect(initialInset(seeds[i]!)).toEqual(inset)
    }
  })
  it('bulk placement edits only windows in the chosen host scenes and preserves sizes', () => {
    const doc = withItems(4, { direction: 'out', loop: false })
    const next = placeWindows(doc, ['1', '3'], 'bottom-right')
    expect(next.items[0]!.inset).toEqual(placeInset(doc.items[0]!.inset, 'bottom-right', '0'))
    expect(next.items[2]!.inset).toEqual(placeInset(doc.items[2]!.inset, 'bottom-right', '2'))
    expect(next.items[1]).toBe(doc.items[1])
    expect(next.items[3]).toBe(doc.items[3])
    expect(placeWindows(next, ['1'], 'center').items[0]!.inset).toEqual(defaultInset())
  })
  it('shrinks to a 14% off-center final window with decelerating jumps', () => {
    const doc = { ...createPipDoc(), items: [item('a', { inset: initialInset('a') }), item('b')] }
    const widths = Array.from({ length: 7 }, (_, i) => doc.items[0]!.inset.scale / pipViewAt(doc, (6 + i * 4) * 1000 / doc.fps)!.m)
    expect(widths[0]).toBeCloseTo(0.64, 5)
    expect(widths.at(-1)).toBeCloseTo(0.14, 5)
    const jumps = widths.slice(1).map((w, i) => widths[i]! - w)
    expect(jumps.every((j, i) => i === 0 || j < jumps[i - 1]!)).toBe(true)
  })
})

describe('photo holds', () => {
  it('extends selected holds, including the opening and ending photo, without changing transitions', () => {
    const doc = { ...createPipDoc(), items: [item('a'), item('b'), item('c')] }
    const next = applyPhotoHolds(doc, ['a', 'c'], 1500)
    expect(next.items.map((i) => i.holdMs)).toEqual([1500, undefined, 1500])
    expect(next.transitionMs).toBe(doc.transitionMs)
    expect(next.items[0]!.inset).toBe(doc.items[0]!.inset)
    expect(itemStartMs(next, 1)).toBe(2300)
    expect(pipDurationMs(next)).toBe(4800)
    expect(pipDurationMs(applyPhotoHolds(next, ['a', 'c'], null))).toBe(pipDurationMs(doc))
  })
})

describe('windows', () => {
  it('zooming in, each photo holds its own window onto the next', () => {
    const doc = withItems(3)
    expect([0, 1, 2].map((i) => windowOwner(doc, i))).toEqual([0, 1, 2])
    expect([0, 1, 2].map((i) => windowContent(doc, i))).toEqual([1, 2, 0])
    expect([0, 1, 2].map((i) => windowHost(doc, i))).toEqual([0, 1, 2])
  })

  it('zooming out, each photo shows the one before it inside', () => {
    const doc = withItems(3, { direction: 'out' })
    expect([0, 1, 2].map((i) => windowOwner(doc, i))).toEqual([2, 0, 1])
    expect([0, 1, 2].map((i) => windowContent(doc, i))).toEqual([2, 0, 1])
    expect([0, 1, 2].map((i) => windowHost(doc, i))).toEqual([1, 2, 0])
  })

  it('has no window past the end of a sequence that doesn’t loop', () => {
    expect(windowOwner(withItems(3, { loop: false }), 2)).toBeNull()
    expect(windowOwner(withItems(3, { loop: false, direction: 'out' }), 0)).toBeNull()
    expect(windowHost(withItems(3, { loop: false }), 2)).toBeNull()
    expect(windowOwner(withItems(1), 0)).toBeNull()
  })
})

describe('pipViewAt', () => {
  const insets = [
    { x: 0.5, y: 0.5, scale: 0.4 },
    { x: 0.25, y: 0.75, scale: 0.3 },
    { x: 0.85, y: 0.15, scale: 0.2 },
  ]
  const make = (patch: Partial<PipDoc>) => {
    const doc = withItems(3, patch)
    doc.items.forEach((it, i) => (it.inset = insets[i]!))
    return doc
  }

  for (const direction of ['in', 'out'] as const) {
    for (const easing of ['linear', 'ease-out', 'ease-in-out'] as const) {
      for (const stutter of [true, false]) {
        it(`zooming ${direction} (${easing}${stutter ? ', stutter' : ''}), starts on the outgoing frame and ends with the window filling the frame`, () => {
          const doc = make({ direction, easing, stutter })
          for (let k = 0; k < 3; k++) {
            const start = 1000 + k * 1500
            const end = start + 500
            const inset = insets[k]!
            const host = windowHost(doc, k)!
            const before = pipViewAt(doc, start - 1)!
            const first = pipViewAt(doc, start)!
            const last = pipViewAt(doc, end - 1e-6)!
            const after = pipViewAt(doc, end)!
            // Zooming in, the transition opens on photo k as held and closes on its window, filled.
            const [held, filled] = direction === 'in' ? [first, last] : [last, first]
            expect(held).toMatchObject({ scene: host })
            expect(held.m).toBeCloseTo(1, 5)
            expect(held.x).toBeCloseTo(0, 5)
            expect(held.y).toBeCloseTo(0, 5)
            const r = insetRect(inset, 1, 1)
            expect(filled.scene).toBe(host)
            expect(filled.m).toBeCloseTo(r.width, 5)
            expect(filled.x).toBeCloseTo(r.x, 5)
            expect(filled.y).toBeCloseTo(r.y, 5)
            // The holds on either side are exact.
            expect(before).toEqual({ scene: k, x: 0, y: 0, m: 1 })
            expect(after).toEqual({ scene: (k + 1) % 3, x: 0, y: 0, m: 1 })
          }
        })
      }
    }
  }

  it('keeps the window’s corners heading straight for the frame’s', () => {
    const doc = make({ easing: 'linear', stutter: false })
    const r = insetRect(insets[1]!, 1, 1)
    let previous = 0
    for (let t = 2500; t < 3000; t += 50) {
      const v = pipViewAt(doc, t)!
      const tl = toScreen(v, r.x, r.y)
      const br = toScreen(v, r.x + r.width, r.y + r.height)
      // The window stays the output's shape and grows steadily.
      expect((br.x - tl.x) / (br.y - tl.y)).toBeCloseTo(1, 9)
      expect(br.x - tl.x).toBeGreaterThan(previous)
      previous = br.x - tl.x
      // Never leaves a blank edge: the frame always covers the screen.
      expect(v.x).toBeGreaterThanOrEqual(-1e-9)
      expect(v.y).toBeGreaterThanOrEqual(-1e-9)
      expect(v.x + v.m).toBeLessThanOrEqual(1 + 1e-9)
      expect(v.y + v.m).toBeLessThanOrEqual(1 + 1e-9)
    }
  })

  it('zooms at an even rate on a log scale when linear', () => {
    const doc = make({ easing: 'linear', stutter: false })
    const ms = [0, 0.25, 0.5, 0.75].map((p) => pipViewAt(doc, 1000 + p * 500)!.m)
    const ratios = ms.slice(1).map((m, i) => m / ms[i]!)
    for (const r of ratios) expect(r).toBeCloseTo(ratios[0]!, 9)
  })

  it('stuttering, pauses at even steps of the zoom on a log scale', () => {
    const doc = make({ easing: 'ease-in-out', stutter: true })
    const beatMs = 500 / PIP_STUTTER_STEPS
    // The still part of each beat, the last being the end of the zoom.
    const ms = [1, ...Array.from({ length: PIP_STUTTER_STEPS }, (_, k) => pipViewAt(doc, 1000 + (k + 0.9) * beatMs)!.m)]
    expect(ms[ms.length - 1]).toBeCloseTo(insets[0]!.scale, 9)
    for (let k = 1; k < ms.length; k++) expect(ms[k]! / ms[k - 1]!).toBeCloseTo(insets[0]!.scale ** (1 / PIP_STUTTER_STEPS), 9)
    // And holds still within a pause.
    expect(pipViewAt(doc, 1000 + 0.8 * beatMs)).toEqual(pipViewAt(doc, 1000 + 0.95 * beatMs))
  })

  it('closes the loop on the first photo, as it opened', () => {
    const doc = make({})
    expect(pipViewAt(doc, pipDurationMs(doc))).toEqual(pipViewAt(doc, 0))
  })

  it('is null with no photos', () => {
    expect(pipViewAt(withItems(0), 0)).toBeNull()
  })
})

describe('edits', () => {
  it('keeps settings with the photo, not its place, when reordering or removing', () => {
    const doc = withItems(3)
    doc.items[0] = { ...doc.items[0]!, inset: { x: 0.3, y: 0.3, scale: 0.3 }, holdMs: 250 }
    const moved = moveItem(doc, 0, 2)
    expect(moved.items.map((i) => i.id)).toEqual(['1', '2', '0'])
    expect(moved.items[2]).toMatchObject({ id: '0', holdMs: 250, inset: { x: 0.3, y: 0.3, scale: 0.3 } })
    expect(removeItem(moved, '1').items.map((i) => i.id)).toEqual(['2', '0'])
    expect(moveItem(doc, 0, 9)).toBe(doc)
  })

  it('applies one window to all without touching their timing', () => {
    const doc = withItems(2)
    doc.items[1] = { ...doc.items[1]!, holdMs: 300 }
    const next = applyInsetToAll(doc, { x: 0.2, y: 0.2, scale: 0.3 })
    expect(next.items.map((i) => i.inset)).toEqual([
      { x: 0.2, y: 0.2, scale: 0.3 },
      { x: 0.2, y: 0.2, scale: 0.3 },
    ])
    expect(next.items[1]!.holdMs).toBe(300)
    expect(next.items[0]!.inset).not.toBe(next.items[1]!.inset)
  })
})

describe('pace presets', () => {
  it('names the default timing Reference and matches every preset', () => {
    expect(pipPaceFor(createPipDoc())).toBe('reference')
    for (const p of PIP_PACES) expect(pipPaceFor({ ...createPipDoc(), ...p.pace })).toBe(p.id)
    expect(pipPaceFor({ ...createPipDoc(), holdMs: 123 })).toBeNull()
  })
})

describe('exportBlocker', () => {
  it('needs two photos, all of them loaded, and a valid size', () => {
    expect(exportBlocker(withItems(1), () => true)).toMatch(/two photos/)
    expect(exportBlocker(withItems(2), (id) => id !== '1')).toMatch(/1\.jpg/)
    expect(exportBlocker({ ...withItems(2), width: 1081 }, () => true)).toMatch(/even/)
    expect(exportBlocker(withItems(2), () => true)).toBeNull()
  })
})

describe('export frames (mobile)', () => {
  it('renders every frame from 0 up to, but not including, the end', () => {
    const doc = withItems(3, { fps: 30, loop: false }) // 3 holds of 1s + 2 zooms of 0.5s = 4s
    const times = pipFrameTimes(doc)
    expect(pipDurationMs(doc)).toBe(4000)
    expect(times).toHaveLength(120)
    expect(times[0]).toBe(0)
    expect(times[times.length - 1]).toBeLessThan(4000)
    times.slice(1).forEach((t, i) => expect(t - times[i]!).toBeCloseTo(1000 / 30))
  })

  it('always renders at least one frame, and never an extra one from float error', () => {
    expect(exportFrameCount(0, 30)).toBe(1)
    expect(exportFrameCount(1000, 30)).toBe(30)
    expect(exportFrameCount(1000 / 3, 30)).toBe(10)
    expect(exportFrameCount(1001, 30)).toBe(31)
  })

  it('gives the smoke checklist its number: 3 photos at the defaults are 66 frames (2.2 s)', () => {
    const doc = { ...createPipDoc(), items: [item('a'), item('b'), item('c')] }
    expect(pipDurationMs(doc)).toBeCloseTo(2200, 6)
    expect(pipFrameTimes(doc)).toHaveLength(66)
  })
})
