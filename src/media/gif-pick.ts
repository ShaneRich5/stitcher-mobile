/**
 * Pick several photos for the GIF, in the order they were tapped, and import each one through
 * `importFile` (copy → header check → downscale giants), exactly as the Carousel imports one.
 *
 * Kept separate from import-photo.ts (which picks one photo) so the GIF ticket adds a file instead
 * of editing a shared one; Photo in Photo and Collage will want the same multi-pick later.
 */
import * as ImagePicker from 'expo-image-picker';

import { importFile, type ImportedPhoto } from './import-photo';

export type PickFramesResult = {
  photos: ImportedPhoto[];
  /** One message per photo that couldn't be imported (the rest still come through). */
  failures: string[];
  cancelled: boolean;
};

/**
 * Open the system photo picker for up to `limit` photos. iOS's picker runs in its own process,
 * so it needs no photo-library permission prompt. `orderedSelection` shows numbered badges and
 * returns the photos in tap order, which becomes the frame order.
 */
export async function pickFrames(limit: number, onProgress: (done: number, total: number) => void): Promise<PickFramesResult> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images',
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: Math.max(1, limit),
    quality: 1,
    // 'current' keeps the original (HEIC stays HEIC) instead of transcoding it.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (result.canceled || result.assets.length === 0) return { photos: [], failures: [], cancelled: true };

  const assets = result.assets.slice(0, limit);
  const photos: ImportedPhoto[] = [];
  const failures: string[] = [];
  // One at a time, not Promise.all: each import copies and may decode a big photo, and doing
  // ten at once is how a phone runs out of memory.
  for (const [i, asset] of assets.entries()) {
    onProgress(i, assets.length);
    const name = asset.fileName ?? `photo-${i + 1}.jpg`;
    const imported = await importFile(asset.uri, name, asset.assetId ?? undefined);
    if (imported.ok) photos.push(imported.photo);
    else if (!('cancelled' in imported)) failures.push(`${name}: ${imported.reason}`);
  }
  onProgress(assets.length, assets.length);
  return { photos, failures, cancelled: false };
}
