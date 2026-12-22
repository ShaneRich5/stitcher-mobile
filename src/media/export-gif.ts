/**
 * GIF export, with no native code of our own: expo-image-manipulator resizes each photo natively
 * and saves it as PNG, the PNG is decoded to pixels in JS (src/core/png-decode.ts), letterboxed
 * onto the background (src/core/gif-frame.ts), and encoded with gifenc (src/core/gif-encode.ts).
 * The GIF is streamed into a file in the job folder, checked, then saved to Photos, where it
 * stays animated.
 *
 * Follows the export job lifecycle in src/core/files.ts, like export-carousel.ts: free-space
 * check, permission first, one job folder, cancel between frames, nothing saved on cancel or
 * failure, and the folder deleted whatever happens.
 *
 * Why it yields (`breathe`) between steps: React Native runs all JavaScript on one thread. While
 * a frame is being decoded or encoded (about a second each on a phone), JS can't re-render the
 * progress text or handle the Cancel tap. Native views keep going (the spinner still spins), and
 * awaiting a timer between steps lets the queued taps and renders through.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { FileMode, File } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

import { cleanupPlan, exportReducer, newJobId, outputPath, spaceProblem, startExport, type ExportJob } from '@/core/files';
import type { GifDoc } from '@/core/gif-doc';
import { createGifWriter, inspectGif } from '@/core/gif-encode';
import { estimateGifBytes, letterboxFrame, planGifExport } from '@/core/gif-frame';
import { decodePng } from '@/core/png-decode';

import { cacheDir, deleteDir, freeBytes } from './storage';

export type GifExportProgress = { done: number; total: number; phase: 'rendering' | 'saving' };

export type GifExportOutcome =
  | { status: 'saved'; assetId: string; frames: number; bytes: number }
  | { status: 'cancelled' }
  | { status: 'failed'; reason: string; retryable: boolean }
  | { status: 'no-permission' };

/** Set `cancelled = true` from the UI; the export stops before its next frame. */
export type CancelToken = { cancelled: boolean };

const randomId = () => Math.random().toString(36).slice(2, 10);
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The file name in the job folder (Photos keeps its own name for the saved copy). */
export const GIF_FILE_NAME = 'stitcher.gif';

/**
 * Render, encode and save `doc` as a GIF. `uris` maps each frame's `imageId` to its app-copy file.
 */
export async function exportGif(
  doc: GifDoc,
  uris: Record<string, string>,
  onProgress: (p: GifExportProgress) => void,
  cancel: CancelToken,
): Promise<GifExportOutcome> {
  const plan = planGifExport(doc);
  const total = plan.frames.length;
  if (total === 0) return { status: 'failed', reason: 'Add at least one photo first', retryable: false };
  const missing = plan.frames.find((f) => !uris[f.frame.imageId]);
  if (missing) return { status: 'failed', reason: `${missing.frame.name} is no longer available. Remove it and try again`, retryable: false };

  let job: ExportJob | undefined;
  let handle: ReturnType<File['open']> | null = null;
  try {
    const space = spaceProblem(freeBytes(), estimateGifBytes(plan));
    if (space) return { status: 'failed', reason: space, retryable: true };
    if (cancel.cancelled) return { status: 'cancelled' };
    const permission = await requestPermissionsAsync(true);
    if (cancel.cancelled) return { status: 'cancelled' };
    if (!permission.granted) return { status: 'no-permission' };

    const root = cacheDir();
    job = startExport(root, newJobId(new Date(), randomId));
    const dest = outputPath(root, job.jobId, GIF_FILE_NAME);
    const file = new File(dest);
    file.create({ intermediates: true, overwrite: true });
    // Stream each frame into the job file instead of holding the entire GIF in memory.
    handle = file.open(FileMode.WriteOnly);
    const writer = createGifWriter({ width: plan.width, height: plan.height, repeat: plan.repeat });
    for (const [i, step] of plan.frames.entries()) {
      if (cancel.cancelled) {
        job = exportReducer(job, { type: 'cancelled' });
        return { status: 'cancelled' };
      }
      onProgress({ done: i, total, phase: 'rendering' });
      await breathe();

      const photo = await renderFramePixels(uris[step.frame.imageId]!, step.fit.width, step.fit.height);
      await breathe();
      const pixels = letterboxFrame(photo, plan.width, plan.height, step.fit.x, step.fit.y, plan.background);
      await handle.writeBytes(writer.addFrame(pixels, step.delayMs));
    }
    await handle.writeBytes(writer.finish());
    handle.close();
    handle = null;
    job = exportReducer(job, { type: 'file-written', uri: dest });

    // Read the file back before it goes to Photos: a short or garbled GIF is a failure, not a save.
    const bytes = await new File(dest).bytes();
    const info = inspectGif(bytes);
    if (!info.complete || info.frameCount !== total || info.width !== plan.width || info.height !== plan.height) {
      throw new Error(`the GIF came out wrong (${info.frameCount} of ${total} frames)`);
    }
    if (cancel.cancelled) {
      job = exportReducer(job, { type: 'cancelled' });
      return { status: 'cancelled' };
    }
    job = exportReducer(job, { type: 'rendered' });

    onProgress({ done: total, total, phase: 'saving' });
    const asset = await Asset.create(dest);
    job = exportReducer(job, { type: 'saved-to-photos', assetId: asset.id });
    job = exportReducer(job, { type: 'finished' });
    return { status: 'saved', assetId: asset.id, frames: total, bytes: bytes.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const saving = job?.status === 'saving';
    if (job) job = exportReducer(job, { type: 'failed', error });
    return { status: 'failed', reason: `The export stopped: ${error}. ${saving ? 'Check Photos before retrying' : 'Try again'}`, retryable: true };
  } finally {
    try {
      handle?.close(); // an open handle would stop the folder being deleted
    } catch {
      // already closed
    }
    // Whatever happened, the job's temp folder goes. Photos keeps its own copy.
    if (job) deleteDir(cleanupPlan(job).deleteDir ?? job.dir);
  }
}

/**
 * One photo at exactly `width` × `height`, as RGBA pixels. Resizing is native (fast, good
 * quality); PNG keeps it lossless on the way to JS. `maxWidth`/`maxHeight` make iOS decode a big
 * photo straight at about the target size, so a 48 MP original is never in memory at full size.
 */
async function renderFramePixels(uri: string, width: number, height: number) {
  const context = ImageManipulator.manipulate(uri, { maxWidth: width, maxHeight: height });
  const image = await context.resize({ width, height }).renderAsync();
  try {
    const saved = await image.saveAsync({ format: SaveFormat.PNG });
    const png = new File(saved.uri);
    try {
      return decodePng(await png.bytes());
    } finally {
      if (png.exists) png.delete(); // saveAsync writes to the cache root, outside our job folder
    }
  } finally {
    // Native images aren't garbage-collected promptly; release them now (SharedObject.release).
    image.release();
    context.release();
  }
}
