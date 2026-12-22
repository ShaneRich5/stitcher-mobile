/**
 * Import one photo: system picker → readable copy in the app's cache → header check →
 * accept, downscale or refuse. Editing only ever reads the copy; the original in Photos is
 * never touched (see src/core/files.ts for why each kind of file is kept apart).
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { Size } from '@/core/geometry';
import { importCopyPath, newJobId, type MediaRef } from '@/core/files';
import { importDecision, sniffImage } from '@/core/image-header';

import { cacheDir, copyFile, deleteFile, moveFile, readHead } from './storage';

export type ImportedPhoto = {
  ref: Extract<MediaRef, { kind: 'app-copy' }>;
  name: string;
  /** Displayed size (EXIF orientation applied). The split plan works in these pixels. */
  size: Size;
  /** True when the photo was too big and was shrunk on import. */
  downscaled: boolean;
};

export type ImportResult = { ok: true; photo: ImportedPhoto } | { ok: false; reason: string } | { ok: false; cancelled: true };

const randomId = () => Math.random().toString(36).slice(2, 10);

/** Open the system photo picker. iOS needs no permission prompt for this. */
export async function pickPhoto(): Promise<ImportResult> {
  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      quality: 1,
      // 'current' keeps the original (HEIC stays HEIC) instead of transcoding it.
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
    });
    if (result.canceled || !result.assets[0]) return { ok: false, cancelled: true };
    const asset = result.assets[0];
    return importFile(asset.uri, asset.fileName ?? 'photo.jpg', asset.assetId ?? undefined);
  } catch {
    return { ok: false, reason: "Couldn't open the photo picker. Try again." };
  }
}

/** Import any readable file (the picker's result, or a bundled fixture in development). */
export async function importFile(uri: string, name: string, sourceAssetId?: string): Promise<ImportResult> {
  const temporary = new Set<string>();
  try {
    const id = newJobId(new Date(), randomId);
    const root = cacheDir();
    const copyUri = importCopyPath(root, id, name);
    temporary.add(copyUri);
    await copyFile(uri, copyUri);

    const header = sniffImage(await readHead(copyUri));
    const decision = importDecision(header);
    if (decision.action === 'reject') return { ok: false, reason: decision.reason };

    let finalUri = copyUri;
    let size = decision.action === 'accept' ? decision.size : decision.to;
    if (decision.action === 'downscale') {
      // maxWidth/maxHeight downsample *while decoding*, so the giant is never in memory at full size.
      const image = await ImageManipulator.manipulate(copyUri, { maxWidth: decision.to.width, maxHeight: decision.to.height }).renderAsync();
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
      temporary.add(saved.uri);
      finalUri = importCopyPath(root, `${id}-small`, 'photo.jpg');
      temporary.add(finalUri);
      await moveFile(saved.uri, finalUri);
      size = { width: saved.width, height: saved.height };
    }

    temporary.delete(finalUri);
    return {
      ok: true,
      photo: {
        ref: { kind: 'app-copy', id, uri: finalUri, sourceAssetId },
        name,
        size,
        downscaled: decision.action === 'downscale',
      },
    };
  } catch (e) {
    return { ok: false, reason: `This photo couldn't be opened (${e instanceof Error ? e.message : 'unknown error'})` };
  } finally {
    for (const tempUri of temporary) deleteFile(tempUri);
  }
}
