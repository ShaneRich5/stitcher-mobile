# Expo practices for Stitcher Mobile

How this project uses Expo, and the rules that keep it buildable. If you only read one section,
read [When do I need a new native build?](#when-do-i-need-a-new-native-build).

## Versions (as of December 2026)

| Package | Version | Notes |
| --- | --- | --- |
| Expo SDK | 58 (`expo ~58.1.4`) | Docs for this exact SDK: https://docs.expo.dev/versions/v58.0.0/ |
| React Native | 0.88.2 | Chosen by the SDK; never upgrade it on its own |
| React | 19.3.0 | Chosen by the SDK |
| TypeScript | ~6.0 | `strict` is on |
| Node | 22 (`.nvmrc`) | Expo 58 needs `^22.13`, `^24.3` or `>=26` |
| Jest / jest-expo | 30 / ~58.0 | SDK 58 requires Jest 30 |

Expo SDK, React Native, React and every `expo-*` package move **together**. The SDK decides
which versions are compatible; you don't pick them yourself.

### Adding a package

```bash
npx expo install expo-image-picker        # NOT npm install / yarn add
npx expo install --fix                    # repair versions that drifted
npx expo-doctor                           # check config and versions (needs internet)
```

`expo install` looks up the version that matches SDK 58. `npm install` would grab the latest,
which is often built for a newer SDK and breaks at runtime, not at install time.

Before adding any library:

1. Prefer an `expo-*` module (they're tested with each SDK).
2. Check whether it has **native code** (most media, camera, file and sharing libraries do).
   If it does, it needs a new development build (below), and it may need a config plugin in
   `app.json`.
3. Read the SDK 58 page for it, not a blog post. Expo renames and moves APIs between SDKs
   (for example `expo-file-system` has a new object-based API; the old one is `expo-file-system/legacy`).

### Upgrading the SDK

Once a year or so, on its own branch, never mixed with features:

```bash
npx expo install expo@^59.0.0 --fix
npx expo-doctor
npm run check
```

Then rebuild every native build (development and preview) and run the iPhone smoke checklist.

### Dependabot

`.github/dependabot.yml` opens update PRs every Monday morning (npm and GitHub Actions),
titled `chore(deps): …`, `chore(deps-dev): …` or `ci(deps): …`. It's set up around the rule
above:

| PR | What to do |
| --- | --- |
| **expo-sdk** group (patch releases of `expo`, `expo-*`, `react-native-*`, `jest-expo`…) | Merge if CI is green: `expo-doctor` has checked them against SDK 58. If any of them is native, the next dev build picks it up; JS-only behavior changes show up after a reload |
| **dev-tools** group (Jest, ESLint, types, minor and patch) | Merge if CI is green. Nothing ships to the phone |
| A single other package | Read its changelog, then merge if CI is green. If it has native code, the PR **needs a new dev build** before you rely on it |
| **github-actions** group | Merge if CI is green |
| A security update (if alerts are on) | Same as above, but sooner |

Dependabot never proposes `react`, `react-dom`, `react-native`, `react-native-reanimated` or
`react-native-worklets` (the SDK pins these to an exact version, so even a patch fails
`expo-doctor`), or a minor/major bump of an SDK-controlled package. After an SDK upgrade,
`npm run test:scripts` lists any newly pinned package to add to that list: those only move in an SDK upgrade. If one shows up anyway (for example
a transitive security fix), close it and run `npx expo install --fix` instead.

Dependabot can't link an issue, so the commit check lets its PRs through without `#<issue>`.

## Expo Go vs. a development build

| | Expo Go | Development build (what we use) |
| --- | --- | --- |
| What it is | Expo's app from the App Store, with a fixed set of native modules | **Our** app, compiled with `expo-dev-client`, plus every native module we add |
| Works with any native library | No | Yes |
| Uses our bundle id, icon, permissions text | No | Yes |
| Good for | Trying the template | Everything in this project |

Expo's docs recommend development builds for any app headed to the App Store. Stitcher needs
native media modules (photo library, file system, video encoding), so **use a development
build**. `expo-dev-client` is already installed.

## When do I need a new native build?

The native app (the `.ipa` on your phone) contains compiled native code plus the config from
`app.json`. Your JavaScript/TypeScript is loaded separately from the dev server, so most
changes don't need a rebuild.

| You changed… | Rebuild? |
| --- | --- |
| Any `.ts`/`.tsx` under `src/`, styles, screens, logic | **No.** Save, and the app reloads (Fast Refresh) |
| Images/fonts imported from JS | No |
| Added or updated a package with native code (`expo-*`, `react-native-*`, anything with an `ios/` folder or a config plugin) | **Yes** |
| `app.json`: plugins, permissions text, bundle id, icon, splash, `ios.*` / `android.*` | **Yes** |
| Upgraded the Expo SDK | **Yes** (and run `npx expo prebuild --clean` if building locally) |
| `eas.json` | Only affects the next build you start |

Not sure if a package is native? If `npx expo install` printed a config plugin, or the package
has `ios/` or `*.podspec` in it (`ls node_modules/<pkg>`), treat it as native.

When a PR needs a rebuild, say so in its description ("**Needs new dev build**: adds expo-media-library").

## Never edit `ios/` or `android/`

They're generated from `app.json` (Expo's "Continuous Native Generation") and are gitignored.
Anything native is configured in `app.json` or a config plugin, so a fresh `npx expo prebuild`
always produces the same project.

## Builds with EAS

Profiles live in [`eas.json`](../eas.json):

| Profile | For | Installs on |
| --- | --- | --- |
| `development` | Daily work: your phone runs your code from `npx expo start` | Registered iPhones |
| `development-simulator` | Same, in the iOS Simulator (Mac only) | Simulator |
| `preview` | A standalone app to test like a user would (no dev server). Use it for the iPhone smoke checklist | Registered iPhones |
| `production` | App Store / TestFlight. Build numbers increment automatically | Via TestFlight |

```bash
npx eas-cli@latest login
npx eas-cli@latest init                                   # once: links the project, adds projectId to app.json
npx eas-cli@latest device:create                          # once per iPhone: register its UDID
npx eas-cli@latest build -p ios --profile development     # then install from the link/QR code
npx expo start                                            # and open the app on the phone
npx eas-cli@latest build -p ios --profile preview         # for smoke testing
npx eas-cli@latest build -p ios --profile production      # for TestFlight
npx eas-cli@latest submit -p ios                          # upload to App Store Connect
```

Apple requirements:

- **Cloud builds for a physical iPhone need a paid Apple Developer account** (the DevCore
  Studios account). Without one, the only way to get a dev build onto a phone is building
  locally with Xcode (`npx expo run:ios --device`).
- Internal (ad hoc) builds only install on devices registered with `device:create`, at most
  100 iPhones per year. A newly registered device can take 24–72 hours to become installable
  on a new membership.
- On iOS 16+, a development build needs **Developer Mode** turned on (Settings → Privacy &
  Security → Developer Mode). iOS tells you when it's needed; turning it on restarts the phone.

Bundle identifier: `com.devcorestudios.stitcher` (set in `app.json`; changing it later means a
new app in App Store Connect).

## Over-the-air updates (later)

`eas update` can ship JS-only fixes without a new App Store review, but only to builds whose
native code matches. Not set up yet; add it after the first TestFlight build.

## Project rules (summary)

- Routes in `src/app/` (Expo Router). Everything else outside it.
- Pure logic in `src/core/`: no React Native or Expo imports (ESLint enforces this). Port from
  the web app where it exists, with its tests.
- Native code paths (photo library, files, encoding) go in `src/media/` behind a small
  interface, so `src/core` stays testable.
- `npm run check` must pass before a PR is ready.
- Real-device results go in the smoke checklist log, never mixed with CI results.
