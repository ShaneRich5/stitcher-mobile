// Expo's ambient types (CSS modules, process.env.EXPO_PUBLIC_*, etc.).
// `npx expo start` also writes these into expo-env.d.ts, but that file is gitignored, so a
// fresh checkout (and CI) would fail `npm run typecheck` without this committed copy.
/// <reference types="expo/types" />
