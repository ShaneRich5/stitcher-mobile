/**
 * JS side of the local native module in ./ios (Expo Modules API). UNVERIFIED: the Swift side has
 * not been compiled yet (no iOS toolchain when it was written).
 *
 * RN note for web devs: native code isn't loaded like a JS import. Autolinking compiles every
 * module in the app's `modules/` folder into the next development build, and at runtime
 * `requireOptionalNativeModule` looks it up by name. It returns null when the running app was
 * built without it (Expo Go, an older dev build, web, Jest), so callers must check.
 */
import { requireOptionalNativeModule, type EventSubscription } from 'expo';

export type StitcherVideoProgress = { jobId: string; done: number; total: number };

export type StitcherVideoNativeModule = {
  /** Render the spec JSON at `specUri` to an H.264 MP4 at `outputUri`. Rejects with code
   * `ERR_VIDEO_CANCELLED` after `cancel(jobId)`, or `ERR_VIDEO_ENCODE` on failure. */
  encodeAsync(specUri: string, outputUri: string, jobId: string): Promise<{ uri: string; frameCount: number }>;
  cancel(jobId: string): void;
  addListener(eventName: 'onProgress', listener: (event: StitcherVideoProgress) => void): EventSubscription;
};

const StitcherVideo = requireOptionalNativeModule<StitcherVideoNativeModule>('StitcherVideo');

export default StitcherVideo;
