/**
 * Carousel export: follow a `planCarouselSplit` plan, one tile at a time, into a fresh job
 * folder; then save the files to Photos in order; then clean the folder up.
 *
 * Order matters for cancel and failure: every tile is rendered *before* anything is saved, so
 * cancelling or failing mid-way never leaves half a carousel in Photos (smoke step F1).
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

import type { CarouselSplitPlan, ImageFormat } from '@/core/carousel-split';
import { estimateExportBytes } from '@/core/carousel-split';
import { cleanupPlan, exportReducer, newJobId, outputPath, spaceProblem, startExport, type ExportJob } from '@/core/files';

import { cacheDir, deleteDir, deleteFile, freeBytes, moveFile } from './storage';

export type ExportProgress = { done: number; total: number; phase: 'rendering' | 'saving' };

export type ExportOutcome =
  | { status: 'saved'; count: number; assetIds: string[] }
  | { status: 'cancelled' }
  | { status: 'failed'; reason: string; retryable: boolean }
  | { status: 'no-permission' };

/** Set `cancelled = true` from the UI; the export stops before its next tile. */
export type CancelToken = { cancelled: boolean };

const randomId = () => Math.random().toString(36).slice(2, 10);

export async function exportCarousel(
  sourceUri: string,
  plan: CarouselSplitPlan,
  format: ImageFormat,
  onProgress: (p: ExportProgress) => void,
  cancel: CancelToken,
): Promise<ExportOutcome> {
  let job: ExportJob | undefined;
  const total = plan.tiles.length;
  try {
    const space = spaceProblem(freeBytes(), estimateExportBytes(plan, format));
    if (space) return { status: 'failed', reason: space, retryable: true };
    if (cancel.cancelled) return { status: 'cancelled' };
    const permission = await requestPermissionsAsync(true);
    if (cancel.cancelled) return { status: 'cancelled' };
    if (!permission.granted) return { status: 'no-permission' };

    const root = cacheDir();
    job = startExport(root, newJobId(new Date(), randomId));
    for (const [i, tile] of plan.tiles.entries()) {
      if (cancel.cancelled) {
        job = exportReducer(job, { type: 'cancelled' });
        return { status: 'cancelled' };
      }
      onProgress({ done: i, total, phase: 'rendering' });
      // crop → resize (to the exact slide size) → encode. The crop is in the photo's displayed
      // pixels; iOS decodes photos upright, so EXIF rotation is already applied (smoke step C4).
      const image = await ImageManipulator.manipulate(sourceUri)
        .crop({ originX: tile.crop.x, originY: tile.crop.y, width: tile.crop.width, height: tile.crop.height })
        .resize({ width: tile.output.width, height: tile.output.height })
        .renderAsync();
      const saved = await image.saveAsync(
        format === 'png' ? { format: SaveFormat.PNG } : { format: SaveFormat.JPEG, compress: 0.92 },
      );
      const dest = outputPath(root, job.jobId, tile.fileName);
      try {
        await moveFile(saved.uri, dest);
      } finally {
        deleteFile(saved.uri);
      }
      job = exportReducer(job, { type: 'file-written', uri: dest });
    }
    if (cancel.cancelled) {
      job = exportReducer(job, { type: 'cancelled' });
      return { status: 'cancelled' };
    }
    job = exportReducer(job, { type: 'rendered' });

    // Save in slide order: Photos shows newest first, so slide 1 ends up furthest back (step C5).
    const assetIds: string[] = [];
    for (const [i, uri] of job.files.entries()) {
      onProgress({ done: i, total, phase: 'saving' });
      const asset = await Asset.create(uri);
      job = exportReducer(job, { type: 'saved-to-photos', assetId: asset.id });
      assetIds.push(asset.id);
    }
    job = exportReducer(job, { type: 'finished' });
    onProgress({ done: total, total, phase: 'saving' });
    return { status: 'saved', count: assetIds.length, assetIds };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    const saved = job?.savedAssetIds.length ?? 0;
    const saving = job?.status === 'saving';
    if (job) job = exportReducer(job, { type: 'failed', error });
    return {
      status: 'failed',
      reason: saved > 0
        ? `Saved ${saved} of ${total} slides before an error. Check Photos, then try again`
        : `The export stopped: ${error}. ${saving ? 'Check Photos before retrying' : 'Try again'}`,
      retryable: true,
    };
  } finally {
    // Whatever happened, the job's temp folder goes. Photos keeps its own copies.
    if (job) deleteDir(cleanupPlan(job).deleteDir ?? job.dir);
  }
}
