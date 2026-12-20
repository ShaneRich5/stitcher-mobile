# React Native for a React web developer

You already know React from the web Stitcher. This is what's different, in the order you'll
hit it, with the matching file in this repo to look at.

## The one-paragraph version

Your components and hooks work the same. What changes is everything React renders *into*:
there's no DOM, no CSS and no `<canvas>`. React Native turns `<View>` and `<Text>` into real
iOS views. Your JS runs in a JS engine (Hermes) inside the app, and talks to native code
(Photos, files, video encoders) through modules like `expo-media-library`. Expo is the toolkit
around React Native: the build service, the router, and those native modules.

## Web → React Native cheat sheet

| Web | React Native | In this repo |
| --- | --- | --- |
| `<div>` | `<View>` | `src/components/themed-view.tsx` |
| `<span>`, `<p>`, any text | `<Text>`. **All text must be inside `<Text>`**, or it crashes | `src/components/themed-text.tsx` |
| `<button>` | `<Pressable>` | |
| `<img>` | `<Image>` from `expo-image` | |
| `<input>` | `<TextInput>` | |
| Scrolling page | `<ScrollView>` (short lists) or `<FlatList>` (long lists, virtualized) | |
| CSS files / classes | `StyleSheet.create({...})` objects, passed as `style={styles.x}` | `src/app/index.tsx` |
| `display: flex` | Always on. **Default `flexDirection` is `column`**, not row | |
| Units: `px`, `rem`, `%` | Plain numbers are density-independent points; `%` strings work for sizes | `src/constants/theme.ts` |
| Cascade / inheritance | None (except text styles inside nested `<Text>`). Style each element | |
| `onClick` | `onPress` | |
| `window.innerWidth` | `useWindowDimensions()` | |
| Media queries | `useWindowDimensions()` + logic; `useColorScheme()` for dark mode | `src/hooks/use-color-scheme.ts` |
| Notch / home bar | `SafeAreaView` / `useSafeAreaInsets()` | `src/app/index.tsx` |
| TanStack Router file routes | Expo Router file routes in `src/app/` (`_layout.tsx` = layout) | `src/app/_layout.tsx` |
| `<a href>` / `navigate()` | `<Link href>` / `router.push()` from `expo-router` | |
| `localStorage` / IndexedDB | Files (`expo-file-system`) or a small DB (`expo-sqlite`) | planned |
| `<input type=file>` | `expo-image-picker` (system photo picker) | planned |
| `canvas.toBlob()` | Native encoders: `expo-image-manipulator` for JPEG/PNG; a native module for MP4 | planned |
| `navigator.share` / download | `expo-sharing` (share sheet) and `expo-media-library` (save to Photos) | planned |
| Vite | Metro (the bundler `npx expo start` runs) | |
| Vitest | Jest (`jest-expo` preset). Same `describe/it/expect` | `src/core/*.test.ts` |
| DevTools | Press `j` in the `expo start` terminal for the JS debugger; shake the phone for the dev menu | |

## Platform files

`thing.tsx` is the default; `thing.web.tsx` / `thing.ios.tsx` / `thing.android.tsx` override it
on that platform. Metro picks the right one at build time. See
`src/components/animated-icon.tsx` and `animated-icon.web.tsx`.

## Two runtimes, one codebase

There's the **native app** (compiled once, slow to change) and the **JS bundle** (reloaded on
every save). That split is why [expo-practices.md](./expo-practices.md#when-do-i-need-a-new-native-build)
has a "do I need a rebuild?" table. If something works in the simulator but a new library
"isn't found" on your phone, your phone has an older native build.

## How the web app's code maps over

The web app already keeps its geometry DOM-free in `src/lib/`. Here:

| Web (`ShaneRich5/stitcher`) | Mobile | Status |
| --- | --- | --- |
| `src/lib/pip.ts` timeline, windows, camera | `src/core/pip.ts` | Ported with its tests (all but the drawing ones), plus mobile export-frame tests |
| `src/lib/platform-presets.ts` | `src/core/formats.ts` | Ported |
| `src/lib/export-carousel.ts` file names, grid cuts | `src/core/carousel-split.ts` | Re-implemented for a one-photo split, same names and rounding |
| `src/lib/carousel.ts` layers, zoom, relayout | — | Not yet (multi-layer editing comes after the split MVP) |
| `src/lib/load-image.ts` type checks, HEIC | `src/core/image-header.ts` | Header checks done; HEIC decodes natively on iOS, no conversion |
| Canvas / Konva drawing | Native view + renderer | Not started; choose when building the editor screen |
| WebCodecs MP4 encoder | Native encoder (AVFoundation) | Not started |

Rule of thumb: if it's math on plain objects, it belongs in `src/core` and should match the web.
If it touches pixels, files, or the Photos library, it's native and goes in `src/media`.

## Reading order for this repo

1. `src/app/_layout.tsx` and `src/app/index.tsx`: how a screen is put together.
2. `src/core/carousel-split.ts` and its test: the Carousel export plan.
3. `src/core/files.ts` and its test: how media files are tracked and cleaned up.
4. `src/core/pip.ts`: the same Photo in Photo math as the web.
5. [expo-practices.md](./expo-practices.md), then [testing/iphone-smoke-checklist.md](./testing/iphone-smoke-checklist.md).

Official guides worth the time: Expo's tutorial (https://docs.expo.dev/tutorial/introduction/)
and the React Native "Core Components" page (https://reactnative.dev/docs/intro-react-native-components).
