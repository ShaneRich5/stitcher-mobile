/**
 * Subject cutouts on iPhone: a small interface over the local native module
 * (modules/stitcher-cutout, Apple Vision, iOS 17+), so the screen and the queue never touch
 * native code directly and the queue can be unit-tested with a fake cutter.
 *
 * Files: a cutout is an app-owned file (like an import copy, see src/core/files.ts), written to
 * `cutoutPath(cache, itemId, attempt)`, and deleted with its photo. A retry is a new attempt and
 * a new file name, so it never overwrites a file the preview might still be showing.
 */
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { cutoutPath } from '@/core/collage';
import type { Focus, Size } from '@/core/geometry';

import StitcherCutout from '../../modules/stitcher-cutout';
import { cacheDir } from './storage';

/**
 * Cutouts are made at most this big on their long edge: bigger than a 1080 × 1920 video's long
 * edge, so they stay sharp, while a 48 MP photo doesn't need ~190 MB of memory per copy. The
 * cutout keeps the photo's aspect ratio, so it lines up with the photo whatever its size.
 */
export const CUTOUT_MAX_LONG_EDGE = 2560;

export type CutoutResult =
  | { ok: true; uri: string; anchor: Focus; size: Size }
  /** `retryable: false` when trying again can't help (no subject, unsupported phone). */
  | { ok: false; reason: string; retryable: boolean };

export type CutoutJob = {
  /** The collage item, so results find their photo even after it's been moved. */
  itemId: string;
  /** The photo's readable app copy (file://). */
  sourceUri: string;
  /** 1 for the first try; each retry adds one, giving the file a new name. */
  attempt: number;
};

/** Anything that can cut a subject out of a photo. The app uses `visionCutter`; tests use fakes. */
export type SubjectCutter = (job: CutoutJob) => Promise<CutoutResult>;

export type CutoutSupport = { ok: true } | { ok: false; reason: string };

/** Whether this phone and this build can make cutouts, and if not, what to tell the user. */
export function cutoutSupport(): CutoutSupport {
  if (Platform.OS !== 'ios') return { ok: false, reason: 'Subject cutouts need an iPhone.' };
  if (!StitcherCutout) {
    return { ok: false, reason: 'Subject cutouts need a new development build of the app (the cutout module isn’t in this one).' };
  }
  if (!StitcherCutout.isSupported()) return { ok: false, reason: 'Subject cutouts need iOS 17 or later.' };
  return { ok: true };
}

/** Cut out with Apple Vision, through the local native module. Never throws for expected outcomes. */
export const visionCutter: SubjectCutter = async ({ itemId, sourceUri, attempt }) => {
  const support = cutoutSupport();
  if (!support.ok || !StitcherCutout) return { ok: false, reason: support.ok ? 'Cutouts are unavailable' : support.reason, retryable: false };

  const destination = cutoutPath(cacheDir(), itemId, attempt);
  // A rejected promise (unreadable photo, disk full) is left to throw: the queue retries those.
  const result = await StitcherCutout.cutOutSubject(sourceUri, destination, { maxLongEdge: CUTOUT_MAX_LONG_EDGE });
  if (result.status === 'no-subject') {
    return { ok: false, reason: 'No subject found. Photos of a person, pet or object against a background work best.', retryable: false };
  }
  if (result.status === 'unsupported' || !result.uri) {
    return { ok: false, reason: 'Subject cutouts need iOS 17 or later.', retryable: false };
  }
  return {
    ok: true,
    uri: result.uri,
    anchor: { x: result.anchorX, y: result.anchorY },
    size: { width: result.width, height: result.height },
  };
};

/**
 * Delete app-owned files (cutouts, import copies). Best effort: iOS clears the cache folder
 * eventually anyway. Never pass a Photos asset (`ph://`): those are the user's.
 */
export function deleteFiles(uris: (string | null | undefined)[]): void {
  for (const uri of uris) {
    if (!uri || !uri.startsWith('file://')) continue;
    try {
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // Already gone, or still open: the cache folder gets cleared by iOS later.
    }
  }
}
