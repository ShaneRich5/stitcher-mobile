/**
 * Pick several photos at once, in the order they were tapped, and import each one through
 * `importFile` (copy → header check → downscale or refuse), like the Carousel's single pick.
 * Docs (SDK 58): https://docs.expo.dev/versions/v58.0.0/sdk/imagepicker/
 */
import * as ImagePicker from 'expo-image-picker';

import { importFile, type ImportedPhoto } from './import-photo';

export type PickPhotosResult = { cancelled: true } | { cancelled: false; photos: ImportedPhoto[]; problems: string[] };

/** Open the system picker for up to `limit` photos. iOS needs no permission prompt for this. */
export async function pickPhotos(limit: number): Promise<PickPhotosResult> {
  if (limit < 1) return { cancelled: false, photos: [], problems: [] };
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images',
    allowsMultipleSelection: true,
    selectionLimit: limit,
    // Numbered badges, and the photos come back in tap order (iOS 15+): that's the play order.
    orderedSelection: true,
    quality: 1,
    // 'current' keeps the original (HEIC stays HEIC) instead of transcoding it.
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
  });
  if (result.canceled) return { cancelled: true };

  const photos: ImportedPhoto[] = [];
  const problems: string[] = [];
  // One at a time: each import may decode a large photo, and doing 8 at once could run out of memory.
  for (const asset of result.assets.slice(0, limit)) {
    const name = asset.fileName ?? 'photo.jpg';
    const imported = await importFile(asset.uri, name, asset.assetId ?? undefined);
    if (imported.ok) photos.push(imported.photo);
    else if (!('cancelled' in imported)) problems.push(`${name}: ${imported.reason}`);
  }
  return { cancelled: false, photos, problems };
}
