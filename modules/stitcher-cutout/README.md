# stitcher-cutout (local Expo module)

Subject cutouts for the Collage Maker (#2) with Apple's Vision framework
(`VNGenerateForegroundInstanceMaskRequest`, iOS 17+), on the phone, with no download or upload.

**Status: unverified, not compiled.** It was written without an iOS toolchain. The first
development build compiles it; then run the Collage steps on a physical iPhone. Vision's
foreground masks don't run in the iOS Simulator.

- `ios/StitcherCutoutModule.swift`: the module (Expo Modules API, `Module` DSL).
- `ios/StitcherCutout.podspec`, `expo-module.config.json`: how autolinking finds it. Expo
  autolinks every folder in `./modules` on `npx expo prebuild` and EAS Build, so nothing in
  `app.json` or `package.json` changes. Adding or changing it **needs a new dev build**.
- `index.ts`: the JS API. It's `null` when the native code isn't in the app (Expo Go, Android,
  web, an older build). Use it through `src/media/cutout.ts`, not directly.

Docs: https://docs.expo.dev/modules/get-started/ and https://docs.expo.dev/modules/module-api/
