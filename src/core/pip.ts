/**
 * Photo in Photo: pure timeline and camera math.
 *
 * PORTED FROM THE WEB APP (ShaneRich5/stitcher, src/lib/pip.ts) so the phone and the website
 * produce the same video from the same settings. Only the DOM-free part was copied; drawing
 * (`drawPipFrame`) will be re-implemented with a native renderer. When you change behavior here,
 * change it on the web too (or the other way round) and port the matching test.
 *
 * Mobile differences from the web copy:
 * - `format` is always 'mp4' (iOS can't encode WebM).
 * - `exportFrameCount` / `pipFrameTimes` are added: the exact timestamps an exporter renders.
 * - Code style (no semicolons) is kept as on the web so the two files are easy to diff.
 */
import { FORMAT_PRESETS, type FormatPreset } from './formats';

/** iOS (AVFoundation) encodes MP4/H.264; WebM is web-only. */
export type VideoExportFormat = 'mp4';
/**
 * Photo in Photo: each photo holds a window, and through it the next photo; the camera zooms
 * through the window until the next photo fills the frame, and so on (or the reverse, pulling
 * back to reveal each photo was inside the next).
 *
 * Time convention: photo 0 holds, then transitions to photo 1, which holds, and so on. A looping
 * sequence ends with the last photo's transition back to photo 0, so the end meets the start; one
 * that doesn't loop ends on the last photo's hold, with no outgoing transition.
 *
 * The geometry is all normalized to the output frame, so changing the size or the aspect ratio
 * keeps every window where it was. A window always has the output's own aspect ratio: the scene
 * inside it is the whole next frame, scaled down.
 */

/**
 * `out` (the default, and the trend) pulls back from each photo to reveal the next one around it;
 * `in` zooms into each window until the next photo fills the frame.
 */
export type PipDirection = 'in' | 'out'
export type PipEasing = 'linear' | 'ease-out' | 'ease-in-out'
/** How a photo fills its frame: `cover` crops (around its focus), `contain` shows all of it on the background. */
export type PipFit = 'cover' | 'contain'

/**
 * Where a window sits: its center as fractions of the frame's width and height, and its width as a
 * fraction of the frame's (its height follows, at the output's aspect ratio).
 */
export type PipInset = { x: number; y: number; scale: number }

export type PipItem = {
  /** Stable, so selection and settings follow the photo when the order changes. */
  id: string
  name: string
  /** The photo. On mobile this is a MediaRef id (see src/core/files.ts), not a web image-registry id. */
  imageId: string
  naturalWidth: number
  naturalHeight: number
  /**
   * The window for this photo's outgoing transition, to whichever photo follows it now. Zooming in,
   * it's where the next photo sits inside this one; zooming out, where this one sits inside the next.
   */
  inset: PipInset
  /** Where a `cover` crop centers, 0–1 across the part that's cropped away. 0.5 when unset. */
  focusX?: number
  focusY?: number
  /** This photo's own hold, or null/unset to use the doc's. */
  holdMs?: number | null
  /** This photo's own outgoing transition, or null/unset to use the doc's. */
  transitionMs?: number | null
}

export type PipDoc = {
  items: PipItem[]
  /** Output size in pixels: even integers, independent of each other. */
  width: number
  height: number
  fps: number
  /** How long each photo sits still in full. */
  holdMs: number
  /** How long each zoom from one photo to the next takes. */
  transitionMs: number
  direction: PipDirection
  easing: PipEasing
  /** Stop motion or eased bursts instead of one glide. Off only when explicitly false. */
  stutter?: boolean
  /** Frame-held stop motion is the default for new docs; older docs retain eased bursts. */
  stutterStyle?: 'frames' | 'bursts'
  /** Number of distinct intermediate poses, excluding the full-photo holds. */
  stutterSteps?: number
  /** Soft photographic shadow around nested windows. */
  insetShadow?: boolean
  /** Close the sequence with a transition from the last photo back to the first. */
  loop: boolean
  fit: PipFit
  /** Behind `contain` photos, and anywhere a photo is missing. */
  background: string
  format: VideoExportFormat
}

export const PIP_FPS = 30
/** Windows are kept between these widths, as fractions of the frame. */
export const PIP_MIN_SCALE = 0.1
export const PIP_MAX_SCALE = 0.8
/** Holds and transitions are kept within this many milliseconds. */
export const PIP_MAX_TIMING_MS = 10000
/** Output sides are kept between these, in pixels. */
export const PIP_MIN_SIDE = 16
export const PIP_MAX_SIDE = 3840
/** Windows within windows are drawn this many deep at most (and no smaller than a couple of pixels). */
export const PIP_MAX_DEPTH = 8
/** The long-edge sizes offered for every aspect ratio. */
export const PIP_LONG_EDGES = [1920, 1440, 1080, 720, 480] as const
/** A stuttering zoom moves in this many bursts, one to each beat. */
export const PIP_STUTTER_STEPS = 3
/** The part of each beat spent moving; the rest is still. */
export const PIP_STUTTER_MOVE = 0.6

export function defaultInset(): PipInset {
  return { x: 0.5, y: 0.5, scale: 0.4 }
}

export const INSET_PLACEMENTS = [
  { id: 'top-left', label: 'Top left', x: 0.22, y: 0.22 },
  { id: 'top', label: 'Top', x: 0.5, y: 0.22 },
  { id: 'top-right', label: 'Top right', x: 0.78, y: 0.22 },
  { id: 'left', label: 'Left', x: 0.22, y: 0.5 },
  { id: 'center', label: 'Center', x: 0.5, y: 0.5 },
  { id: 'right', label: 'Right', x: 0.78, y: 0.5 },
  { id: 'bottom-left', label: 'Bottom left', x: 0.22, y: 0.78 },
  { id: 'bottom', label: 'Bottom', x: 0.5, y: 0.78 },
  { id: 'bottom-right', label: 'Bottom right', x: 0.78, y: 0.78 },
] as const
export type InsetPlacement = (typeof INSET_PLACEMENTS)[number]['id'] | 'varied'

/** Stable per-photo variation, seeded once by the imported item's random UUID. */
export function placeInset(inset: PipInset, placement: InsetPlacement, seed: string): PipInset {
  const sides = INSET_PLACEMENTS.filter((p) => p.id !== 'center')
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619)
  const point = placement === 'varied' ? sides[(hash >>> 0) % sides.length]! : INSET_PLACEMENTS.find((p) => p.id === placement)!
  return clampInset({ ...inset, x: point.x, y: point.y })
}

export function initialInset(seed: string): PipInset {
  return placeInset({ x: 0.5, y: 0.5, scale: 0.14 }, 'varied', seed)
}

/** Reposition the windows shown in the selected host photos without changing size or timing. */
export function placeWindows(doc: PipDoc, hostIds: readonly string[], placement: InsetPlacement): PipDoc {
  const selected = new Set(hostIds)
  const owners = new Set<number>()
  doc.items.forEach((item, index) => {
    const owner = windowOwner(doc, index)
    if (selected.has(item.id) && owner !== null) owners.add(owner)
  })
  return { ...doc, items: doc.items.map((item, i) => owners.has(i) ? { ...item, inset: placeInset(item.inset, placement, item.id) } : item) }
}

export function createPipDoc(): PipDoc {
  return {
    items: [],
    width: 1080,
    height: 1920,
    fps: PIP_FPS,
    holdMs: 200,
    transitionMs: 800,
    direction: 'out',
    easing: 'ease-in-out',
    stutter: true,
    stutterStyle: 'frames',
    stutterSteps: 6,
    insetShadow: true,
    // Off: a looping zoom-out can't open clean, since the first photo then hosts the last one's window.
    loop: false,
    fit: 'cover',
    background: '#000000',
    format: 'mp4',
  }
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** A window that fits: a valid size, and wholly inside the frame. */
export function clampInset(inset: Partial<PipInset> | null | undefined): PipInset {
  const d = defaultInset()
  const scale = clamp(finite(inset?.scale, d.scale), PIP_MIN_SCALE, PIP_MAX_SCALE)
  const half = scale / 2
  return {
    x: clamp(finite(inset?.x, d.x), half, 1 - half),
    y: clamp(finite(inset?.y, d.y), half, 1 - half),
    scale,
  }
}

export type Rect = { x: number; y: number; width: number; height: number }

/** A window's rectangle in a `width` × `height` frame. */
export function insetRect(inset: PipInset, width: number, height: number): Rect {
  const s = clampInset(inset)
  const w = s.scale * width
  const h = s.scale * height
  return { x: s.x * width - w / 2, y: s.y * height - h / 2, width: w, height: h }
}

/** Where a photo is drawn to fill (`cover`) or fit inside (`contain`) a `width` × `height` frame. */
export function photoBox(item: Pick<PipItem, 'naturalWidth' | 'naturalHeight' | 'focusX' | 'focusY'>, width: number, height: number, fit: PipFit): Rect {
  const w = Math.max(1, item.naturalWidth)
  const h = Math.max(1, item.naturalHeight)
  const scale = fit === 'cover' ? Math.max(width / w, height / h) : Math.min(width / w, height / h)
  const bw = w * scale
  const bh = h * scale
  const fx = fit === 'cover' ? clamp(finite(item.focusX, 0.5), 0, 1) : 0.5
  const fy = fit === 'cover' ? clamp(finite(item.focusY, 0.5), 0, 1) : 0.5
  return { x: (width - bw) * fx, y: (height - bh) * fy, width: bw, height: bh }
}

// ---------- output size ----------

/** Round down to an even pixel count within the allowed sides. */
export function evenSide(n: number): number {
  const r = Math.round(finite(n, PIP_MIN_SIDE))
  return clamp(r - (r % 2), PIP_MIN_SIDE, PIP_MAX_SIDE)
}

/** The size with `preset`'s aspect ratio and `longEdge` pixels on its longer side, in even pixels. */
export function sizeFor(preset: Pick<FormatPreset, 'width' | 'height'>, longEdge: number): { width: number; height: number } {
  const long = Math.max(preset.width, preset.height)
  return { width: evenSide((preset.width / long) * longEdge), height: evenSide((preset.height / long) * longEdge) }
}

/** The shared format whose aspect ratio this size has (within rounding), or null for a custom size. */
export function aspectPresetFor(width: number, height: number): FormatPreset | null {
  const ratio = width / Math.max(1, height)
  return FORMAT_PRESETS.find((p) => Math.abs(p.width / p.height - ratio) / ratio < 0.01) ?? null
}

/** Why a size can't be exported, or null when it's fine. Browsers may still refuse a valid size. */
export function dimensionError(width: number, height: number): string | null {
  for (const [label, n] of [
    ['Width', width],
    ['Height', height],
  ] as const) {
    if (!Number.isInteger(n) || n <= 0) return `${label} must be a whole number of pixels`
    if (n % 2) return `${label} must be even (video encoders need even sizes): try ${n - 1} or ${n + 1}`
    if (n < PIP_MIN_SIDE) return `${label} must be at least ${PIP_MIN_SIDE} pixels`
    if (n > PIP_MAX_SIDE) return `${label} can be at most ${PIP_MAX_SIDE} pixels`
  }
  return null
}

// ---------- timing ----------

export function isFrameStutter(doc: Pick<PipDoc, 'stutter' | 'stutterStyle'>): boolean {
  return doc.stutter !== false && doc.stutterStyle === 'frames'
}

export function stutterStepCount(doc: Pick<PipDoc, 'stutterSteps'>): number {
  return clamp(Math.round(finite(doc.stutterSteps, 6)), 2, 12)
}

export function msToFrames(ms: number, fps: number): number {
  return Math.max(0, Math.round(ms * fps / 1000))
}

export function framesToMs(frames: number, fps: number): number {
  return frames * 1000 / fps
}

/** A hard initial reveal, then held logarithmically spaced poses. No interpolation within a pose. */
export function frameStutterProgress(progress: number, steps: number, firstProgress = 0.30): number {
  const p = clamp(finite(progress, 0), 0, 1)
  if (p === 1) return 1
  const n = stutterStepCount({ stutterSteps: steps })
  const step = Math.min(n - 1, Math.floor(p * n + 1e-9))
  const first = clamp(firstProgress, 0, 0.75)
  // Larger early jumps and smaller late ones feel like hand-placed stop motion.
  return first + (1 - first) * (step / n) ** 0.88
}

function timing(value: number | null | undefined, fallback: number): number {
  const v = value === null || value === undefined ? fallback : finite(value, fallback)
  return clamp(finite(v, 0), 0, PIP_MAX_TIMING_MS)
}

/** Common full-photo hold choices, independent of the transition's pose cadence. */
export const PIP_HOLD_PRESETS = [
  { ms: 200, label: '0.2s · quick' },
  { ms: 500, label: '0.5s' },
  { ms: 1000, label: '1s' },
  { ms: 1500, label: '1.5s' },
  { ms: 2000, label: '2s' },
  { ms: 3000, label: '3s' },
  { ms: 5000, label: '5s' },
  { ms: 10000, label: '10s' },
] as const

/** Set or reset individual photo holds in one edit, without touching placement or transitions. */
export function applyPhotoHolds(doc: PipDoc, ids: readonly string[], ms: number | null): PipDoc {
  const selected = new Set(ids)
  const holdMs = ms === null ? null : timing(ms, doc.holdMs)
  return { ...doc, items: doc.items.map((item) => selected.has(item.id) ? { ...item, holdMs } : item) }
}

export function itemHoldMs(doc: PipDoc, index: number): number {
  return timing(doc.items[index]?.holdMs, doc.holdMs)
}

export function itemTransitionMs(doc: PipDoc, index: number): number {
  return timing(doc.items[index]?.transitionMs, doc.transitionMs)
}

/** Whether photo `index` hands on to another: every photo when looping, all but the last otherwise. */
export function hasOutgoing(doc: PipDoc, index: number): boolean {
  const n = doc.items.length
  return n >= 2 && index >= 0 && index < n && (doc.loop || index < n - 1)
}

export type PipSegment =
  | { kind: 'hold'; index: number; startMs: number; endMs: number }
  | { kind: 'transition'; from: number; to: number; startMs: number; endMs: number }

/** The whole sequence, hold and transition by turn. Zero-length parts are kept, so indexes line up. */
export function pipTimeline(doc: PipDoc): PipSegment[] {
  const segments: PipSegment[] = []
  let t = 0
  const stepped = isFrameStutter(doc)
  // Accumulate integer output frames for stop motion, not rounded millisecond deltas.
  const units = (ms: number) => stepped ? msToFrames(ms, doc.fps) : ms
  const time = (value: number) => stepped ? framesToMs(value, doc.fps) : value
  doc.items.forEach((_, i) => {
    const hold = units(itemHoldMs(doc, i))
    segments.push({ kind: 'hold', index: i, startMs: time(t), endMs: time(t + hold) })
    t += hold
    if (hasOutgoing(doc, i)) {
      const length = units(itemTransitionMs(doc, i))
      segments.push({ kind: 'transition', from: i, to: (i + 1) % doc.items.length, startMs: time(t), endMs: time(t + length) })
      t += length
    }
  })
  return segments
}

export function pipDurationMs(doc: PipDoc): number {
  const segments = pipTimeline(doc)
  return segments.length ? segments[segments.length - 1]!.endMs : 0
}

/** When photo `index` first sits in full: the start of its hold. */
export function itemStartMs(doc: PipDoc, index: number): number {
  const hold = pipTimeline(doc).find((s) => s.kind === 'hold' && s.index === index)
  return hold?.startMs ?? 0
}

export type PipPhase =
  | { kind: 'empty' }
  | { kind: 'hold'; index: number }
  /** `progress` is linear, 0–1; easing is applied when the camera is placed. */
  | { kind: 'transition'; from: number; to: number; progress: number }

/**
 * What's happening at `timeMs`. A loop wraps (its end is its start); otherwise time is clamped,
 * so anything past the end shows the last photo's hold.
 */
export function pipPhaseAt(doc: PipDoc, timeMs: number): PipPhase {
  const segments = pipTimeline(doc)
  if (!segments.length) return { kind: 'empty' }
  const duration = segments[segments.length - 1]!.endMs
  let t = finite(timeMs, 0)
  if (doc.loop && duration > 0) t = ((t % duration) + duration) % duration
  else t = clamp(t, 0, duration)
  // Preview, scrubbing, and export evaluate identical output-frame timestamps.
  if (isFrameStutter(doc)) t = framesToMs(Math.floor(t * doc.fps / 1000 + 1e-9), doc.fps)
  const segment = segments.find((s) => t < s.endMs && s.endMs > s.startMs)
  if (!segment) {
    // At or past the end of a sequence that doesn't loop (or one with no length at all).
    const last = [...segments].reverse().find((s) => s.kind === 'hold')!
    return { kind: 'hold', index: (last as Extract<PipSegment, { kind: 'hold' }>).index }
  }
  if (segment.kind === 'hold') return { kind: 'hold', index: segment.index }
  return { kind: 'transition', from: segment.from, to: segment.to, progress: (t - segment.startMs) / (segment.endMs - segment.startMs) }
}

/** The photo on screen, or arriving, at `timeMs`: the one the toolbar and the chip talk about. */
export function itemIndexAt(doc: PipDoc, timeMs: number): number {
  const phase = pipPhaseAt(doc, timeMs)
  if (phase.kind === 'empty') return 0
  if (phase.kind === 'hold') return phase.index
  return phase.to
}

export function ease(easing: PipEasing, p: number): number {
  const x = clamp(finite(p, 0), 0, 1)
  if (easing === 'ease-out') return 1 - (1 - x) ** 3
  if (easing === 'ease-in-out') return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2
  return x
}

/**
 * How far through its zoom (0–1) the camera is at linear `progress`. A smooth zoom just eases;
 * a stuttering one splits the transition into equal beats, and in each it moves a beat's share of
 * the way (eased, so the easing still shapes every burst), then sits still until the next one.
 */
export function zoomProgress(doc: Pick<PipDoc, 'easing' | 'stutter'>, progress: number): number {
  const p = clamp(finite(progress, 0), 0, 1)
  if (doc.stutter === false) return ease(doc.easing, p)
  if (p >= 1) return 1
  const beats = p * PIP_STUTTER_STEPS
  const beat = Math.floor(beats)
  return (beat + ease(doc.easing, (beats - beat) / PIP_STUTTER_MOVE)) / PIP_STUTTER_STEPS
}

// ---------- which window is where ----------

/**
 * Whose window shows inside photo `scene`'s frame, or null when nothing does. Zooming in, it's the
 * photo's own window, onto the next; zooming out, it's the window the previous photo sits in.
 */
export function windowOwner(doc: PipDoc, scene: number): number | null {
  const n = doc.items.length
  if (scene < 0 || scene >= n) return null
  if (doc.direction === 'in') return hasOutgoing(doc, scene) ? scene : null
  const previous = (scene - 1 + n) % n
  return hasOutgoing(doc, previous) ? previous : null
}

/** The photo seen through photo `scene`'s window, or null. */
export function windowContent(doc: PipDoc, scene: number): number | null {
  const owner = windowOwner(doc, scene)
  if (owner === null) return null
  const n = doc.items.length
  return doc.direction === 'in' ? (owner + 1) % n : owner
}

/** The photo whose frame holds item `index`'s window: itself zooming in, the next one zooming out. */
export function windowHost(doc: PipDoc, index: number): number | null {
  if (!hasOutgoing(doc, index)) return null
  return doc.direction === 'in' ? index : (index + 1) % doc.items.length
}

/**
 * What the camera sees: photo `scene`'s frame (with everything nested in it), looking at the part
 * of it from (`x`, `y`) that is `m` of the frame wide and tall, all as fractions of the frame.
 */
export type PipView = { scene: number; x: number; y: number; m: number }

/**
 * Where the camera is at `timeMs`. A transition zooms around the one point the window and the
 * frame share (the fixed point of the move from one to the other), with the zoom changing at an
 * even rate on a log scale, so it doesn't seem to speed up as it gets closer (in bursts, when it
 * stutters: see `zoomProgress`). It starts on the outgoing photo's frame exactly and ends with the
 * window filling the frame exactly.
 */
export function pipViewAt(doc: PipDoc, timeMs: number): PipView | null {
  const phase = pipPhaseAt(doc, timeMs)
  if (phase.kind === 'empty') return null
  if (phase.kind === 'hold') return { scene: phase.index, x: 0, y: 0, m: 1 }
  const inset = clampInset(doc.items[phase.from]!.inset)
  const s = inset.scale
  const ox = inset.x - s / 2
  const oy = inset.y - s / 2
  const px = ox / (1 - s)
  const py = oy / (1 - s)
  // Aim for a visible first reveal (about 64% of the frame), rather than a tiny nudge.
  const first = Math.min(0.65, Math.log(0.64) / Math.log(s))
  const e = isFrameStutter(doc) ? frameStutterProgress(phase.progress, stutterStepCount(doc), first) : zoomProgress(doc, phase.progress)
  const zoomIn = doc.direction === 'in'
  const m = s ** (zoomIn ? e : 1 - e)
  return { scene: zoomIn ? phase.from : phase.to, x: px * (1 - m), y: py * (1 - m), m }
}

// ---------- edits ----------

export function patchItem(doc: PipDoc, id: string, patch: Partial<PipItem>): PipDoc {
  return { ...doc, items: doc.items.map((item) => (item.id === id ? { ...item, ...patch } : item)) }
}

export function removeItem(doc: PipDoc, id: string): PipDoc {
  return { ...doc, items: doc.items.filter((item) => item.id !== id) }
}

export function moveItem(doc: PipDoc, from: number, to: number): PipDoc {
  if (from === to || from < 0 || to < 0 || from >= doc.items.length || to >= doc.items.length) return doc
  const items = [...doc.items]
  const [moved] = items.splice(from, 1)
  items.splice(to, 0, moved!)
  return { ...doc, items }
}

/** Every photo's window set to `inset`; nothing else about them changes. */
export function applyInsetToAll(doc: PipDoc, inset: PipInset): PipDoc {
  const next = clampInset(inset)
  return { ...doc, items: doc.items.map((item) => ({ ...item, inset: { ...next } })) }
}

/** A new size; the windows are normalized, so they stay put (and are clamped, in case). */
export function resizeDoc(doc: PipDoc, width: number, height: number): PipDoc {
  return {
    ...doc,
    width: evenSide(width),
    height: evenSide(height),
    items: doc.items.map((item) => ({ ...item, inset: clampInset(item.inset) })),
  }
}

/** Why the doc can't be exported now, or null when it can. */
export function exportBlocker(doc: PipDoc, hasAsset: (imageId: string) => boolean): string | null {
  if (doc.items.length < 2) return 'Add at least two photos to make a transition'
  const missing = doc.items.find((i) => !hasAsset(i.imageId))
  if (missing) return `${missing.name} isn't loaded any more. Remove it and add it again`
  return dimensionError(doc.width, doc.height)
}

// ---------- presets ----------

type Pace = Pick<PipDoc, 'holdMs' | 'transitionMs'>

/** Reference-style cadence: four-frame poses and six-frame full-photo holds at 30 fps. */
export const PIP_PACES: { id: 'reference' | 'snappy' | 'steady' | 'slow'; label: string; hint: string; pace: Pace }[] = [
  { id: 'reference', label: 'Reference', hint: '1.0 s a photo', pace: { holdMs: 200, transitionMs: 800 } },
  { id: 'snappy', label: 'Snappy', hint: '1.1 s a photo', pace: { holdMs: 400, transitionMs: 700 } },
  { id: 'steady', label: 'Steady', hint: '1.8 s a photo', pace: { holdMs: 700, transitionMs: 1100 } },
  { id: 'slow', label: 'Slow', hint: '2.9 s a photo', pace: { holdMs: 1200, transitionMs: 1700 } },
]

export type PipPaceId = (typeof PIP_PACES)[number]['id']

/** The pace the doc's timing matches, or null once it's been tuned (per-photo overrides don't count). */
export function pipPaceFor(doc: PipDoc): PipPaceId | null {
  return PIP_PACES.find((p) => p.pace.holdMs === doc.holdMs && p.pace.transitionMs === doc.transitionMs)?.id ?? null
}

export const PIP_EASINGS: { id: PipEasing; label: string }[] = [
  { id: 'ease-in-out', label: 'Smooth' },
  { id: 'ease-out', label: 'Fast start' },
  { id: 'linear', label: 'Even' },
]

/** Quick's window placements, a few that suit most photos. */
export const INSET_PRESETS: { id: string; label: string; inset: PipInset }[] = [
  { id: 'center', label: 'Center', inset: { x: 0.5, y: 0.5, scale: 0.4 } },
  { id: 'small', label: 'Small', inset: { x: 0.5, y: 0.5, scale: 0.22 } },
  { id: 'tiny', label: 'Tiny', inset: { x: 0.5, y: 0.5, scale: 0.14 } },
  { id: 'large', label: 'Large', inset: { x: 0.5, y: 0.5, scale: 0.6 } },
]

// ---------- drawing ----------

// ---------- export frames (mobile addition) ----------

/**
 * How many frames an export of `durationMs` at `fps` renders. Matches the web encoder
 * (`encodeTimelineVideo`): always at least one, and never a frame at or after the end.
 */
export function exportFrameCount(durationMs: number, fps: number): number {
  return Math.max(1, Math.ceil((Math.max(0, durationMs) / 1000) * fps - 1e-9));
}

/** The timestamp (ms) of every frame the exporter draws, frame `i` at `i / fps` seconds. */
export function pipFrameTimes(doc: PipDoc): number[] {
  const count = exportFrameCount(pipDurationMs(doc), doc.fps);
  return Array.from({ length: count }, (_, i) => framesToMs(i, doc.fps));
}
