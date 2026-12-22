/**
 * MP4 export for any tool that describes its frames as draw ops (Photo in Photo now, Collage
 * Maker later): spec (src/core/video-spec.ts) → native encoder → Photos → cleanup.
 *
 * Follows the export job lifecycle in src/core/files.ts, like export-carousel.ts: free-space
 * check and permission first, a fresh job folder per attempt, the finished file saved to Photos,
 * and the job folder cleaned up on success, failure or cancellation. Nothing reaches Photos unless the whole file was
 * written (smoke F1, F2, F4, D1–D3).
 *
 * The encoder itself is the local native module in modules/stitcher-video (UNVERIFIED: not
 * compiled yet). It sits behind the small `VideoEncoder` interface so the flow doesn't care.
 */
import { File } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

import StitcherVideo, { type StitcherVideoNativeModule } from '../../modules/stitcher-video';

import { cleanupPlan, exportReducer, joinPath, newJobId, outputPath, spaceProblem, startExport, type ExportJob } from '@/core/files';
import { estimateVideoBytes, type VideoSpec } from '@/core/video-spec';

import { cacheDir, deleteDir, ensureDir, freeBytes } from './storage';

export type VideoProgress = { phase: 'encoding' | 'saving'; done: number; total: number };

export type VideoExportOutcome =
  | { status: 'saved'; assetId: string; frameCount: number }
  | { status: 'cancelled' }
  | { status: 'failed'; reason: string; retryable: boolean }
  | { status: 'no-permission' }
  | { status: 'unavailable'; reason: string };

/** Set `cancelled = true` from the UI; the encoder stops before its next frame. */
export type CancelToken = { cancelled: boolean };

/** What the export flow needs from an encoder. */
export interface VideoEncoder {
  /** Write `spec` (already saved as JSON at `specUri`) to an MP4 at `outputUri`. */
  encode(specUri: string, outputUri: string, jobId: string, onFrames: (done: number, total: number) => void): Promise<{ frameCount: number }>;
  cancel(jobId: string): void;
}

/** Wrap the native module (narrowed to non-null) in the `VideoEncoder` interface. */
function wrapNative(native: StitcherVideoNativeModule): VideoEncoder {
  return {
    async encode(specUri, outputUri, jobId, onFrames) {
      // Native events go to every listener; keep only this job's.
      const subscription = native.addListener('onProgress', (e) => {
        if (e.jobId === jobId) onFrames(e.done, e.total);
      });
      try {
        const result = await native.encodeAsync(specUri, outputUri, jobId);
        return { frameCount: result.frameCount };
      } finally {
        subscription.remove();
      }
    },
    cancel: (jobId) => native.cancel(jobId),
  };
}

/** The native encoder, or null when this build doesn't include it. */
export const nativeVideoEncoder: VideoEncoder | null = StitcherVideo ? wrapNative(StitcherVideo) : null;

export const ENCODER_UNAVAILABLE =
  'Video export needs a newer development build of Stitcher (it adds the video encoder). Make a new build, then try again';

const randomId = () => Math.random().toString(36).slice(2, 10);

function errorCode(e: unknown): string | undefined {
  return typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : undefined;
}

export async function exportVideo(
  spec: VideoSpec,
  fileName: string,
  onProgress: (p: VideoProgress) => void,
  cancel: CancelToken,
  encoder: VideoEncoder | null = nativeVideoEncoder,
): Promise<VideoExportOutcome> {
  if (!encoder) return { status: 'unavailable', reason: ENCODER_UNAVAILABLE };

  let job: ExportJob | undefined;
  let watcher: ReturnType<typeof setInterval> | undefined;
  try {
    const space = spaceProblem(freeBytes(), estimateVideoBytes(spec));
    if (space) return { status: 'failed', reason: space, retryable: true };
    if (cancel.cancelled) return { status: 'cancelled' };

    // Ask first, so a "no" costs nothing. `true` requests add-only access.
    const permission = await requestPermissionsAsync(true);
    if (cancel.cancelled) return { status: 'cancelled' };
    if (!permission.granted) return { status: 'no-permission' };

    const root = cacheDir();
    const jobId = newJobId(new Date(), randomId);
    job = startExport(root, jobId);
    ensureDir(job.dir);
    const specUri = joinPath(job.dir, 'spec.json');
    await new File(specUri).write(JSON.stringify(spec));
    if (cancel.cancelled) throw Object.assign(new Error('cancelled'), { code: 'ERR_VIDEO_CANCELLED' });

    onProgress({ phase: 'encoding', done: 0, total: spec.frameCount });
    const dest = outputPath(root, jobId, fileName);
    watcher = setInterval(() => {
      if (!cancel.cancelled) return;
      clearInterval(watcher);
      encoder.cancel(jobId);
    }, 100);
    const { frameCount } = await encoder.encode(specUri, dest, jobId, (done, total) => onProgress({ phase: 'encoding', done, total }));
    clearInterval(watcher);
    if (frameCount !== spec.frameCount) throw new Error(`the encoder wrote ${frameCount} of ${spec.frameCount} frames`);
    job = exportReducer(job, { type: 'file-written', uri: dest });
    // Cancelling after the last frame but before saving still saves nothing.
    if (cancel.cancelled) throw Object.assign(new Error('cancelled'), { code: 'ERR_VIDEO_CANCELLED' });
    job = exportReducer(job, { type: 'rendered' });

    onProgress({ phase: 'saving', done: spec.frameCount, total: spec.frameCount });
    const asset = await Asset.create(dest);
    job = exportReducer(job, { type: 'saved-to-photos', assetId: asset.id });
    job = exportReducer(job, { type: 'finished' });
    return { status: 'saved', assetId: asset.id, frameCount };
  } catch (e) {
    if (job?.status !== 'saving' && (cancel.cancelled || errorCode(e) === 'ERR_VIDEO_CANCELLED')) {
      if (job) job = exportReducer(job, { type: 'cancelled' });
      return { status: 'cancelled' };
    }
    const error = e instanceof Error ? e.message : String(e);
    if (job) job = exportReducer(job, { type: 'failed', error });
    return { status: 'failed', reason: `The export stopped: ${error}. Check Photos before retrying`, retryable: true };
  } finally {
    clearInterval(watcher);
    if (job) deleteDir(cleanupPlan(job).deleteDir ?? job.dir);
  }
}
