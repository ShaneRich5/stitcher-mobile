/**
 * MP4 export for any tool that describes its frames as draw ops (Photo in Photo now, Collage
 * Maker later): spec (src/core/video-spec.ts) → native encoder → Photos → cleanup.
 *
 * Follows the export job lifecycle in src/core/files.ts, like export-carousel.ts: free-space
 * check and permission first, a fresh job folder per attempt, the finished file saved to Photos,
 * and the job folder deleted whatever happens. Nothing reaches Photos unless the whole file was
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

  const space = spaceProblem(freeBytes(), estimateVideoBytes(spec));
  if (space) return { status: 'failed', reason: space, retryable: true };

  // Ask first, so a "no" costs nothing. `true` = add-only access: we never read the library.
  const permission = await requestPermissionsAsync(true);
  if (!permission.granted) return { status: 'no-permission' };

  let job: ExportJob = startExport(cacheDir(), newJobId(new Date(), randomId));
  // The encoder can only be told to stop; poll the UI's token and pass it on.
  const watcher = setInterval(() => {
    if (cancel.cancelled) encoder.cancel(job.jobId);
  }, 100);
  try {
    ensureDir(job.dir);
    const specUri = joinPath(job.dir, 'spec.json');
    await new File(specUri).write(JSON.stringify(spec));
    if (cancel.cancelled) throw Object.assign(new Error('cancelled'), { code: 'ERR_VIDEO_CANCELLED' });

    onProgress({ phase: 'encoding', done: 0, total: spec.frameCount });
    const dest = outputPath(cacheDir(), job.jobId, fileName);
    const { frameCount } = await encoder.encode(specUri, dest, job.jobId, (done, total) => onProgress({ phase: 'encoding', done, total }));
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
    if (cancel.cancelled || errorCode(e) === 'ERR_VIDEO_CANCELLED') {
      job = exportReducer(job, { type: 'cancelled' });
      return { status: 'cancelled' };
    }
    job = exportReducer(job, { type: 'failed', error: e instanceof Error ? e.message : String(e) });
    return { status: 'failed', reason: `The export stopped: ${job.error}. Nothing was saved, so it's safe to try again`, retryable: true };
  } finally {
    clearInterval(watcher);
    // Whatever happened, the job's temp folder goes. Photos keeps its own copy.
    deleteDir(cleanupPlan(job).deleteDir ?? (job.status === 'running' || job.status === 'saving' ? job.dir : null));
  }
}
