# Stitcher Mobile

An iOS-first Expo prototype: import one photo, compose a continuous 2–5 slide panorama, choose portrait or square, swipe preview, and export sequential 1080px JPEGs to Photos. No account or backend. Imported photos stay on device; Unsplash demo photos require internet.

## Run

`npm ci` then `npm start` (or `npm run web`). Native photo saving requires photo-library permission. Browser preview intentionally does not export. Use an Expo SDK 58 compatible client/development build.

## Scope and validation

This is a functional prototype, not a released iPhone app. No real-iPhone validation has been performed. Native permissions, image processing, and Photos saving need device testing. Export is sequential and may leave partial results if interrupted. Demo image dimensions are illustrative; imported photos use their actual dimensions. No layers, crop positioning, reordering, persistent drafts, or multi-photo composition yet. The reference web application was left untouched.

Sample imagery: Unsplash. No external deployment configured.
