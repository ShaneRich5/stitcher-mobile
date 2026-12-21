/**
 * GIF Maker: the doc and its timing, size and frame-order rules.
 *
 * PORTED FROM THE WEB APP (ShaneRich5/stitcher, src/lib/gif-doc.ts) so the phone and the website
 * make the same loop from the same settings. When you change behavior here, change it on the web
 * too (or the other way round) and port the matching test.
 *
 * Mobile differences from the web copy:
 * - `GifFrame` lives here (on the web it's in src/types.ts). `imageId` is a MediaRef id
 *   (see src/core/files.ts), not a web image-registry id.
 * - `format` is always 'gif': MP4 export is evaluated after the GIF loop works (ticket #1), so
 *   `ANIMATION_FORMATS` isn't ported.
 * - `duplicateFrame` takes the new frame's id instead of calling `crypto.randomUUID()`, which
 *   Hermes doesn't provide (and an injected id keeps the tests deterministic).
 * - `OUTPUT_SIZE_PRESETS` and `GIF_BACKGROUNDS` come from the web's src/lib/platform-presets.ts.
 * - Code style (no semicolons) is kept as on the web so the two files are easy to diff.
 */

/** One photo in the loop. */
export type GifFrame = {
  id: string
  name: string
  /** The photo: a MediaRef id on mobile. */
  imageId: string
  naturalWidth: number
  naturalHeight: number
  /** Overrides the doc's shared `delayMs` for this frame alone. */
  holdMs?: number
}

/** iOS saves GIFs to Photos; MP4 comes later. */
export type GifExportFormat = 'gif'

/** Everything the GIF tool needs to render and export a loop. Plain data. */
export type GifDoc = {
  frames: GifFrame[]
  /** Milliseconds each frame is shown. */
  delayMs: number
  /** Extra time the last frame holds before the loop repeats. */
  holdLastMs: number
  /** Longest edge of the output, in pixels. */
  maxSize: number
  background: string
  reverse: boolean
  /** GIF only: play through once instead of looping forever. */
  loopOnce: boolean
  format: GifExportFormat
}

export const MIN_DELAY_MS = 40
export const MAX_DELAY_MS = 2000

/**
 * Frame rates offered in the control bar; the slider underneath covers everything between.
 * 2.5 is here so the default delay (400ms) lands on a preset rather than lighting none of them.
 */
export const FPS_PRESETS = [1, 2.5, 5, 10, 15, 24]

/** Long-edge sizes offered for the output (web: platform-presets.ts). */
export const OUTPUT_SIZE_PRESETS = [1080, 720, 480] as const

/** The GIF tool always needs an opaque background, so it has no transparent option (web: platform-presets.ts). */
export const GIF_BACKGROUNDS: { label: string; value: string }[] = [
  { label: 'Black', value: '#000000' },
  { label: 'White', value: '#ffffff' },
  { label: 'Linen', value: '#f7efe3' },
  { label: 'Ink', value: '#1d1b18' },
  { label: 'Teal', value: '#2f6f73' },
]

export function createGifDoc(): GifDoc {
  return {
    frames: [],
    delayMs: 400,
    holdLastMs: 0,
    maxSize: 720,
    background: '#000000',
    reverse: false,
    loopOnce: false,
    format: 'gif',
  }
}

export function clampDelay(ms: number): number {
  return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, Math.round(ms)))
}

export function fpsFromDelay(delayMs: number): number {
  return 1000 / Math.max(1, delayMs)
}

export function delayFromFps(fps: number): number {
  return clampDelay(1000 / Math.max(0.1, fps))
}

/** Label for the current speed, e.g. "2.5 fps". Whole numbers lose the decimal. */
export function fpsLabel(delayMs: number): string {
  const fps = fpsFromDelay(delayMs)
  return `${fps >= 10 ? Math.round(fps) : Math.round(fps * 10) / 10} fps`
}

/** How long each frame is held, before the extra hold on the last one. */
export function frameDuration(doc: GifDoc, frame: GifFrame): number {
  return clampDelay(frame.holdMs ?? doc.delayMs)
}

/** Per-frame holds in strip order, without the last-frame hold. This is what export sends. */
export function frameDurations(doc: GifDoc): number[] {
  return doc.frames.map((f) => frameDuration(doc, f))
}

/** Which frame plays last, which is where `holdLastMs` lands. */
export function lastPlayedIndex(doc: GifDoc): number {
  return doc.reverse ? 0 : doc.frames.length - 1
}

/**
 * Per-frame holds in strip order *including* the last-frame hold, so the timeline and the
 * preview show the same timing the export produces.
 */
export function playbackDurations(doc: GifDoc): number[] {
  const last = lastPlayedIndex(doc)
  return frameDurations(doc).map((ms, i) => (i === last ? ms + doc.holdLastMs : ms))
}

/** Where each frame starts within one loop, in milliseconds. */
export function frameStarts(doc: GifDoc): number[] {
  const starts: number[] = []
  let at = 0
  for (const ms of playbackDurations(doc)) {
    starts.push(at)
    at += ms
  }
  return starts
}

/** How long one loop runs, including the extra hold on the last frame. */
export function loopDurationMs(doc: GifDoc): number {
  return playbackDurations(doc).reduce((total, ms) => total + ms, 0)
}

/** True once any frame carries its own hold, so the shared speed no longer tells the whole story. */
export function hasCustomTiming(doc: GifDoc): boolean {
  return doc.frames.some((f) => f.holdMs !== undefined)
}

export function setFrameDuration(doc: GifDoc, id: string, ms: number): GifDoc {
  const holdMs = clampDelay(ms)
  return {
    ...doc,
    frames: doc.frames.map((f) => (f.id === id ? { ...f, holdMs } : f)),
  }
}

/** A copy of the frame with no hold of its own, so it follows the doc's shared speed. */
function withoutHold(frame: GifFrame): GifFrame {
  if (frame.holdMs === undefined) return frame
  const next = { ...frame }
  delete next.holdMs
  return next
}

/** Drop a frame's own hold so it follows the shared speed again. */
export function clearFrameDuration(doc: GifDoc, id: string): GifDoc {
  return {
    ...doc,
    frames: doc.frames.map((f) => (f.id === id ? withoutHold(f) : f)),
  }
}

/** Make `ms` the shared speed and clear every per-frame hold. */
export function applyDurationToAll(doc: GifDoc, ms: number): GifDoc {
  return {
    ...doc,
    delayMs: clampDelay(ms),
    frames: doc.frames.map(withoutHold),
  }
}

export function moveFrame(doc: GifDoc, id: string, dir: -1 | 1): GifDoc {
  const i = doc.frames.findIndex((f) => f.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= doc.frames.length) return doc
  return { ...doc, frames: reorder(doc.frames, i, j) }
}

/** Move the frame at `from` so it sits at index `to`, for drag-and-drop in the strip. */
export function reorderFrames(doc: GifDoc, from: number, to: number): GifDoc {
  if (from === to || from < 0 || to < 0 || from >= doc.frames.length || to >= doc.frames.length) {
    return doc
  }
  return { ...doc, frames: reorder(doc.frames, from, to) }
}

function reorder<T>(items: T[], from: number, to: number): T[] {
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item!)
  return next
}

export function removeFrame(doc: GifDoc, id: string): GifDoc {
  const frames = doc.frames.filter((f) => f.id !== id)
  return frames.length === doc.frames.length ? doc : { ...doc, frames }
}

/** Mobile: the copy's id is passed in (the web calls crypto.randomUUID()). */
export function duplicateFrame(doc: GifDoc, id: string, newId: string): GifDoc {
  const i = doc.frames.findIndex((f) => f.id === id)
  if (i < 0) return doc
  const copy = { ...doc.frames[i]!, id: newId }
  const frames = [...doc.frames]
  frames.splice(i + 1, 0, copy)
  return { ...doc, frames }
}

/** Quick's speeds: a name for the frame rates people reach for most. Studio has every rate. */
export const SPEED_PRESETS = [
  { id: 'slow', label: 'Slow', hint: '1 fps, a slideshow', fps: 1 },
  { id: 'steady', label: 'Steady', hint: '2.5 fps, the default', fps: 2.5 },
  { id: 'lively', label: 'Lively', hint: '5 fps, a quick flick', fps: 5 },
  { id: 'fast', label: 'Fast', hint: '10 fps, near video', fps: 10 },
] as const

export type SpeedPresetId = (typeof SPEED_PRESETS)[number]['id']

/** The Quick speed the shared delay matches, or null for a rate picked in Studio. */
export function speedPresetFor(delayMs: number): SpeedPresetId | null {
  return SPEED_PRESETS.find((p) => delayFromFps(p.fps) === clampDelay(delayMs))?.id ?? null
}

type Size = { naturalWidth: number; naturalHeight: number }

/**
 * The export's size: a box big enough for the largest frame each way, scaled down so its long
 * edge is at most `maxSize`. Every encoder letterboxes the frames into this.
 */
export function outputSize(frames: Size[], maxSize: number): { width: number; height: number } {
  let w = 0
  let h = 0
  for (const f of frames) {
    w = Math.max(w, f.naturalWidth)
    h = Math.max(h, f.naturalHeight)
  }
  const scale = Math.min(1, maxSize / Math.max(w, h, 1))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

/** Frames whose shape differs from the output's by more than 1%, so they show bars of background. */
export function letterboxedFrames(doc: GifDoc): GifFrame[] {
  const out = outputSize(doc.frames, doc.maxSize)
  const ratio = out.width / out.height
  return doc.frames.filter((f) => Math.abs(f.naturalWidth / Math.max(1, f.naturalHeight) / ratio - 1) > 0.01)
}

/** Above this, a frame is stretched enough to look soft. */
const SOFT_UPSCALE = 1.25

/** Frames drawn bigger than their own pixels by more than a quarter: smaller photos among larger ones. */
export function softFrames(doc: GifDoc): GifFrame[] {
  const out = outputSize(doc.frames, doc.maxSize)
  return doc.frames.filter(
    (f) => Math.min(out.width / Math.max(1, f.naturalWidth), out.height / Math.max(1, f.naturalHeight)) > SOFT_UPSCALE,
  )
}
