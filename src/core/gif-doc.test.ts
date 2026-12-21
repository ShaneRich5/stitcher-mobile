/**
 * The first four `describe` blocks are PORTED FROM THE WEB APP (ShaneRich5/stitcher,
 * src/lib/gif-doc.test.ts), Vitest → Jest (same API, globals instead of imports). They're the
 * parity tests: if one fails, the phone and the website would size the same GIF differently.
 * The rest cover timing and frame-order helpers the web tests don't reach.
 */
import {
  applyDurationToAll,
  clampDelay,
  clearFrameDuration,
  createGifDoc,
  delayFromFps,
  duplicateFrame,
  fpsLabel,
  frameDurations,
  frameStarts,
  hasCustomTiming,
  lastPlayedIndex,
  letterboxedFrames,
  loopDurationMs,
  MAX_DELAY_MS,
  MIN_DELAY_MS,
  moveFrame,
  outputSize,
  playbackDurations,
  removeFrame,
  reorderFrames,
  setFrameDuration,
  softFrames,
  speedPresetFor,
  SPEED_PRESETS,
  type GifDoc,
  type GifFrame,
} from './gif-doc'

const frame = (id: string, naturalWidth: number, naturalHeight: number): GifFrame => ({
  id,
  name: `${id}.jpg`,
  imageId: id,
  naturalWidth,
  naturalHeight,
})

const withFrames = (...frames: GifFrame[]): GifDoc => ({ ...createGifDoc(), frames })

describe('speedPresetFor', () => {
  it('names the default speed Steady', () => {
    expect(speedPresetFor(createGifDoc().delayMs)).toBe('steady')
  })

  it('matches every preset it offers', () => {
    for (const p of SPEED_PRESETS) expect(speedPresetFor(delayFromFps(p.fps))).toBe(p.id)
  })

  it('is null for a rate only Studio offers', () => {
    expect(speedPresetFor(delayFromFps(24))).toBeNull()
  })
})

describe('outputSize', () => {
  it('fits the largest frame each way inside the long edge', () => {
    // The box is 1600 x 1350, scaled so 1600 becomes 720.
    expect(outputSize([frame('a', 1080, 1350), frame('b', 1600, 900)], 720)).toEqual({ width: 720, height: 608 })
  })

  it('never scales up past the frames themselves', () => {
    expect(outputSize([frame('a', 400, 500)], 1080)).toEqual({ width: 400, height: 500 })
  })
})

describe('letterboxedFrames', () => {
  it('finds frames of another shape than the output', () => {
    const doc = withFrames(frame('a', 1080, 1350), frame('b', 1080, 1350), frame('wide', 1600, 400))
    // The box is 1600 x 1350, so every frame gets bars.
    expect(letterboxedFrames(doc).map((f) => f.id)).toEqual(['a', 'b', 'wide'])
  })

  it('is empty when every frame shares one shape', () => {
    expect(letterboxedFrames(withFrames(frame('a', 1080, 1350), frame('b', 2160, 2700)))).toEqual([])
  })
})

describe('softFrames', () => {
  it('finds a small photo among bigger ones', () => {
    const doc = { ...withFrames(frame('big', 2160, 2700), frame('small', 432, 540)), maxSize: 1080 }
    expect(softFrames(doc).map((f) => f.id)).toEqual(['small'])
  })

  it('is empty when the frames are big enough', () => {
    expect(softFrames(withFrames(frame('a', 1080, 1350)))).toEqual([])
  })
})

// ---------- mobile additions ----------

describe('createGifDoc', () => {
  it('exports GIF on mobile', () => {
    expect(createGifDoc().format).toBe('gif')
  })
})

describe('speed', () => {
  it('keeps delays between the limits, in whole milliseconds', () => {
    expect(clampDelay(1)).toBe(MIN_DELAY_MS)
    expect(clampDelay(99999)).toBe(MAX_DELAY_MS)
    expect(clampDelay(123.6)).toBe(124)
  })

  it('labels fast rates as whole numbers and slow ones with a decimal', () => {
    expect(fpsLabel(400)).toBe('2.5 fps')
    expect(fpsLabel(delayFromFps(24))).toBe('24 fps')
  })
})

describe('timing', () => {
  const doc: GifDoc = { ...withFrames(frame('a', 10, 10), frame('b', 10, 10), frame('c', 10, 10)), delayMs: 100, holdLastMs: 500 }

  it('adds the last-frame hold to the frame that plays last', () => {
    expect(frameDurations(doc)).toEqual([100, 100, 100])
    expect(playbackDurations(doc)).toEqual([100, 100, 600])
    expect(loopDurationMs(doc)).toBe(800)
    expect(frameStarts(doc)).toEqual([0, 100, 200])
  })

  it('moves the hold to the first frame when the loop plays in reverse', () => {
    const reversed = { ...doc, reverse: true }
    expect(lastPlayedIndex(reversed)).toBe(0)
    expect(playbackDurations(reversed)).toEqual([600, 100, 100])
  })

  it('lets one frame hold longer, and follow the shared speed again', () => {
    const held = setFrameDuration(doc, 'b', 1234)
    expect(hasCustomTiming(held)).toBe(true)
    expect(frameDurations(held)).toEqual([100, 1234, 100])
    const back = clearFrameDuration(held, 'b')
    expect(hasCustomTiming(back)).toBe(false)
    expect('holdMs' in back.frames[1]!).toBe(false)
  })

  it('applies one speed to every frame', () => {
    const all = applyDurationToAll(setFrameDuration(doc, 'a', 900), 250)
    expect(all.delayMs).toBe(250)
    expect(frameDurations(all)).toEqual([250, 250, 250])
  })
})

describe('frame order', () => {
  const doc = withFrames(frame('a', 10, 10), frame('b', 10, 10), frame('c', 10, 10))
  const ids = (d: GifDoc) => d.frames.map((f) => f.id)

  it('moves a frame one step either way, stopping at the ends', () => {
    expect(ids(moveFrame(doc, 'a', 1))).toEqual(['b', 'a', 'c'])
    expect(ids(moveFrame(doc, 'c', -1))).toEqual(['a', 'c', 'b'])
    expect(moveFrame(doc, 'a', -1)).toBe(doc)
    expect(moveFrame(doc, 'missing', 1)).toBe(doc)
  })

  it('reorders by index and ignores out-of-range moves', () => {
    expect(ids(reorderFrames(doc, 0, 2))).toEqual(['b', 'c', 'a'])
    expect(reorderFrames(doc, 0, 3)).toBe(doc)
  })

  it('removes and duplicates frames', () => {
    expect(ids(removeFrame(doc, 'b'))).toEqual(['a', 'c'])
    expect(removeFrame(doc, 'missing')).toBe(doc)
    const dup = duplicateFrame(doc, 'b', 'b2')
    expect(ids(dup)).toEqual(['a', 'b', 'b2', 'c'])
    expect(dup.frames[2]!.imageId).toBe('b')
  })
})
