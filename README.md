# Stitcher Mobile

An iOS-first Expo prototype: import one photo, compose a continuous 2–5 slide panorama, choose portrait or square, swipe preview, and export sequential 1080px JPEGs to Photos. No account or backend. Imported photos stay on device; Unsplash demo photos require internet.

## Run

`npm ci` then `npm start` (or `npm run web`). Native photo saving requires photo-library permission. Browser preview intentionally does not export. Use an Expo SDK 58 compatible client/development build.

## Scope and validation

This is a functional prototype, not a released iPhone app. No real-iPhone validation has been performed. Native permissions, image processing, and Photos saving need device testing. Export is sequential and may leave partial results if interrupted. Demo image dimensions are illustrative; imported photos use their actual dimensions. No layers, crop positioning, reordering, persistent drafts, or multi-photo composition yet. The reference web application was left untouched.

Sample imagery: Unsplash. No external deployment configured.

## Photo in Photo

The second tool is a nested-photo zoom Reel preview, reached from Carousel. Select 2–8 photos (replaces demo), tap the preview to position each outgoing window, select a small/medium/large window, step through thumbnails, and play/pause a steady zoom-out sequence. Earlier photos remain nested inside later ones. Windows use normalized frame coordinates with a fixed 9:16 shape. Size presets recenter the window. Pause returns to the current photo hold.

This mobile prototype has no video encoder, so MP4/WebM export is unavailable and labeled as such. Zoom-in direction, timing controls, stutter, reorder, crop adjustment, and persistent drafts are not implemented. Imported photos remain local; demo photos load from Unsplash. On-device photo selection, memory use, and animation smoothness still require iPhone testing. Carousel remains the main entry; GIF and Collage are outside this branch.

### MP4 implementation handoff

Candidate native dependency: `expo-video-encoder` (https://github.com/ajibadedapo/expo-video-encoder), which encodes rendered JPEG frame sequences to H.264 MP4. It is NOT installed or validated for this SDK 58 project. This needs a custom development build, not Expo Go: install with `npx expo install expo-video-encoder expo-dev-client expo-file-system`, follow the dependency's current native configuration, then build with `npx eas-cli@latest build --profile development --platform ios` after configuring EAS. A frame compositor must still render the same recursive scene at fixed 30fps; the preview animation itself is not an encoder.

Required file contract before enabling export: resolve picker URIs into a unique app-cache job directory; normalize HEIC/orientation through decoding; use file URIs internally and convert to native paths only at the encoder boundary per its API. Generate numbered frame files in order, use a unique output.mp4 inside that job, verify nonempty output and duration before saving to Photos, and retain the output until Photos/share completes. Clean only that job's frames/output in finally after consumers finish; support cancellation, disk-space checks, and partial failure without deleting imported originals. No output path or success state is currently fabricated.

Remaining acceptance: compile/link encoder on SDK 58, encode/decode a short real-iPhone fixture, verify dimensions/duration/30fps and nested-window continuity, permission denial, HEIC and limited-library inputs, filenames with spaces, cancellation, low storage, background interruption, Photos save/share, and cleanup. Windows cannot validate the iOS native build here.
