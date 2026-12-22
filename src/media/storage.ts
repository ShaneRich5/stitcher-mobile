/**
 * The only file that touches the phone's file system. It does what `src/core/files.ts` decides
 * (paths, which folder to delete when) and nothing else, so the rules stay unit-tested.
 *
 * expo-file-system (SDK 58) has an object API: `new File(uri)` / `new Directory(uri)`. Creating
 * one doesn't touch the disk; methods like `copy`, `delete` and `create` do.
 * Docs: https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/
 */
import { Directory, File, FileMode, Paths } from 'expo-file-system';

/** The app's cache folder. iOS may clear it when space is low, which suits temp work. */
export function cacheDir(): string {
  return Paths.cache.uri;
}

/** Free space on the phone, in bytes (NaN if iOS won't say). */
export function freeBytes(): number {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return NaN;
  }
}

export function ensureDir(uri: string): void {
  new Directory(uri).create({ intermediates: true, idempotent: true });
}

/** Copy a file to `destUri`, replacing anything there. */
export async function copyFile(srcUri: string, destUri: string): Promise<void> {
  const dest = new File(destUri);
  ensureDir(dest.parentDirectory.uri);
  if (dest.exists) dest.delete();
  await new File(srcUri).copy(dest);
}

/** Move a file to `destUri`, replacing anything there. */
export async function moveFile(srcUri: string, destUri: string): Promise<void> {
  const dest = new File(destUri);
  ensureDir(dest.parentDirectory.uri);
  if (dest.exists) dest.delete();
  await new File(srcUri).move(dest);
}

/** The first `length` bytes of a file: enough for `sniffImage` to read its header. */
export async function readHead(uri: string, length = 256 * 1024): Promise<Uint8Array> {
  const file = new File(uri);
  const handle = file.open(FileMode.ReadOnly);
  try {
    return await handle.readBytes(Math.min(length, file.size ?? length));
  } finally {
    handle.close(); // an open handle stops the file being moved or deleted later
  }
}

/** Delete a folder and everything in it. Missing folders are fine. */
export function deleteDir(uri: string | null): void {
  if (!uri) return;
  try {
    const dir = new Directory(uri);
    if (dir.exists) dir.delete();
  } catch {
    // Cleanup is best effort: iOS clears the cache folder eventually anyway.
  }
}

/** Remove an app-owned temporary file, even if a native move already consumed it. */
export function deleteFile(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Cleanup is best effort, like deleteDir for export jobs.
  }
}
