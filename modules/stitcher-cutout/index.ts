/**
 * JS face of the local native module in ./ios (Apple Vision subject cutouts, iOS 17+).
 * The Swift side is UNVERIFIED: NOT COMPILED yet; see the note at the top of the .swift file.
 *
 * `requireOptionalNativeModule` returns null instead of throwing when the native code isn't in the
 * app: in Expo Go, on Android or web, or in a development build made before this module was
 * added (it needs a new dev build). src/media/cutout.ts turns that into a clear message.
 * Docs: https://docs.expo.dev/modules/module-api/
 */
import { requireOptionalNativeModule } from 'expo';

export type NativeCutoutResult = {
  status: 'ok' | 'no-subject' | 'unsupported';
  /** The PNG written (file://), only when status is 'ok'. */
  uri: string | null;
  width: number;
  height: number;
  /** The subject's center as fractions of the cutout, from the top left. */
  anchorX: number;
  anchorY: number;
};

export type StitcherCutoutModule = {
  /** False before iOS 17, where Vision has no foreground masks. */
  isSupported(): boolean;
  /**
   * Cut the subject out of the image file at `source` and write a transparent PNG, framed like
   * the photo, to `destination` (both file:// URIs). Rejects if the file can't be read or written.
   */
  cutOutSubject(source: string, destination: string, options: { maxLongEdge: number }): Promise<NativeCutoutResult>;
};

const StitcherCutout = requireOptionalNativeModule<StitcherCutoutModule>('StitcherCutout');

export default StitcherCutout;
