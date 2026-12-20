/**
 * File handling, in one place.
 *
 * On iOS a "photo" can be several different things, and mixing them up causes the classic bugs:
 * reading a `ph://` URI that isn't a file, deleting a file the share sheet still needs, or
 * cleaning up a temp folder and expecting the photo saved from it to vanish too. So every piece
 * of media the app touches is a `MediaRef` with an explicit kind:
 *
 *   library-asset  A photo/video in the user's Photos library (PHAsset). Photos owns it. We may
 *                  not be able to read its bytes directly (iCloud, HEIC, limited access), so we
 *                  never edit it; we make an app-copy first.
 *   app-copy       A readable copy in the app's cache (file://), made on import. Ours to delete.
 *   temp-output    An export in progress, in a per-job folder. Deleted on cancel, failure or
 *                  retry; never shown to the user.
 *   completed      A finished export file. Kept until it has been saved to Photos and/or the
 *                  share sheet is done with it, then cleaned up. Saving to Photos gives it a
 *                  `savedAssetId`: that asset is a separate copy that outlives our cleanup.
 *
 * Everything here is pure (no expo-file-system calls), so it's unit-tested. The thin native
 * adapter that actually copies, writes and deletes lives outside src/core (see docs/file-handling.md).
 */

export type MediaRef =
  | { kind: 'library-asset'; id: string; assetId: string; uri: string }
  | { kind: 'app-copy'; id: string; uri: string; sourceAssetId?: string }
  | { kind: 'temp-output'; id: string; uri: string; jobId: string }
  | { kind: 'completed'; id: string; uri: string; jobId: string; savedAssetId?: string };

export type MediaKind = MediaRef['kind'];

/** Whether we can read this ref's bytes as a file. A library asset must be copied first. */
export function isReadableFile(ref: MediaRef): boolean {
  return ref.kind !== 'library-asset';
}

/** Whether the app owns this file and may delete it. Never true for the user's library. */
export function isAppOwned(ref: MediaRef): boolean {
  return ref.kind !== 'library-asset';
}

// ---------- paths ----------

/** Join path parts with single slashes, keeping a `file://` prefix intact. */
export function joinPath(...parts: string[]): string {
  const [first = '', ...rest] = parts;
  const head = first.replace(/\/+$/, '');
  const tail = rest.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean);
  return [head, ...tail].join('/');
}

const KNOWN_EXTENSIONS = ['jpg', 'jpeg', 'png', 'heic', 'heif', 'gif', 'webp', 'mp4', 'mov'] as const;

/** A lowercase, known extension from a file name, or 'bin'. `IMG_0001.HEIC` → 'heic'. */
export function extensionOf(name: string): string {
  const match = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  const ext = match?.[1]?.toLowerCase() ?? '';
  if (ext === 'jpeg') return 'jpg';
  return (KNOWN_EXTENSIONS as readonly string[]).includes(ext) ? ext : 'bin';
}

/** A file-name-safe version of any string: letters, digits, `-` and `_` only, never empty. */
export function safeName(name: string, fallback = 'file'): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned || fallback;
}

/**
 * A job id that's unique per export attempt and sorts by time: `20261220-101403-k3f9`.
 * `random` is injected so tests are deterministic; the app passes a real random source.
 */
export function newJobId(now: Date, random: () => string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${stamp}-${safeName(random(), 'x').slice(0, 8)}`;
}

/** Where an imported photo's readable copy goes: `<cache>/imports/<id>.<ext>`. */
export function importCopyPath(cacheDir: string, id: string, originalName: string): string {
  return joinPath(cacheDir, 'imports', `${safeName(id)}.${extensionOf(originalName)}`);
}

/** Each export attempt gets its own folder, so retries never collide or overwrite. */
export function jobDir(cacheDir: string, jobId: string): string {
  return joinPath(cacheDir, 'exports', safeName(jobId));
}

export function outputPath(cacheDir: string, jobId: string, fileName: string): string {
  const ext = extensionOf(fileName);
  const base = fileName.replace(/\.[^.]+$/, '');
  return joinPath(jobDir(cacheDir, jobId), `${safeName(base)}.${ext}`);
}

/** The Photo in Photo export's file name. */
export function pipFileName(): string {
  return 'photo-in-photo.mp4';
}

// ---------- free space ----------

/** Always leave this much free, so the phone itself never runs out because of us. */
export const RESERVE_BYTES = 200 * 1024 * 1024;

/**
 * Why there isn't room to write `neededBytes` (twice that, to cover temp copies), or null when
 * there is. `availableBytes` comes from expo-file-system's `Paths.availableDiskSpace`.
 */
export function spaceProblem(availableBytes: number, neededBytes: number): string | null {
  if (!Number.isFinite(availableBytes)) return null; // unknown: don't block, the write will tell us
  const needed = neededBytes * 2 + RESERVE_BYTES;
  if (availableBytes >= needed) return null;
  const mb = (n: number) => Math.ceil(n / (1024 * 1024));
  return `Not enough free space: this export needs about ${mb(needed)} MB and the iPhone has ${mb(availableBytes)} MB free. Free up some space and try again`;
}

// ---------- export job lifecycle ----------

export type ExportStatus = 'running' | 'saving' | 'done' | 'failed' | 'cancelled';

export type ExportJob = {
  jobId: string;
  dir: string;
  status: ExportStatus;
  /** Files written so far (temp until the job finishes). */
  files: string[];
  /** Photos asset ids created by saving. Not files: cleanup never touches them. */
  savedAssetIds: string[];
  /** True while the share sheet may still be reading the files. */
  sharing: boolean;
  error?: string;
};

export type ExportEvent =
  | { type: 'file-written'; uri: string }
  | { type: 'rendered' }
  | { type: 'saved-to-photos'; assetId: string }
  | { type: 'share-opened' }
  | { type: 'share-closed' }
  | { type: 'finished' }
  | { type: 'failed'; error: string }
  | { type: 'cancelled' };

export function startExport(cacheDir: string, jobId: string): ExportJob {
  return { jobId, dir: jobDir(cacheDir, jobId), status: 'running', files: [], savedAssetIds: [], sharing: false };
}

const FINAL: readonly ExportStatus[] = ['done', 'failed', 'cancelled'];

/** The next state of an export. Events after the job has ended are ignored. */
export function exportReducer(job: ExportJob, event: ExportEvent): ExportJob {
  if (FINAL.includes(job.status) && event.type !== 'share-closed') return job;
  switch (event.type) {
    case 'file-written':
      if (!event.uri.startsWith(job.dir + '/')) throw new Error(`Export wrote outside its folder: ${event.uri}`);
      return job.files.includes(event.uri) ? job : { ...job, files: [...job.files, event.uri] };
    case 'rendered':
      return { ...job, status: 'saving' };
    case 'saved-to-photos':
      return { ...job, savedAssetIds: [...job.savedAssetIds, event.assetId] };
    case 'share-opened':
      return { ...job, sharing: true };
    case 'share-closed':
      return { ...job, sharing: false };
    case 'finished':
      return { ...job, status: 'done' };
    case 'failed':
      return { ...job, status: 'failed', error: event.error };
    case 'cancelled':
      return { ...job, status: 'cancelled' };
  }
}

/**
 * What may be deleted now. Nothing while the job runs or the share sheet is open; afterwards the
 * whole job folder (its files go with it). Photos assets are never listed: they're the user's.
 */
export function cleanupPlan(job: ExportJob): { deleteDir: string | null; keepAssetIds: string[] } {
  const ended = FINAL.includes(job.status);
  return { deleteDir: ended && !job.sharing ? job.dir : null, keepAssetIds: [...job.savedAssetIds] };
}

/**
 * Retry after a failure or cancel: a fresh job with a new id (so new, unique paths), plus the old
 * job's folder to delete. Retrying a job that's still running or sharing is a bug.
 */
export function retryExport(
  cacheDir: string,
  previous: ExportJob,
  newId: string,
): { job: ExportJob; deleteDir: string } {
  if (previous.status !== 'failed' && previous.status !== 'cancelled') {
    throw new Error(`Can't retry an export that is ${previous.status}`);
  }
  if (newId === previous.jobId) throw new Error('A retry needs a new job id');
  return { job: startExport(cacheDir, newId), deleteDir: previous.dir };
}
