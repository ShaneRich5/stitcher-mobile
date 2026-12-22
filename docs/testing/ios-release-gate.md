# First iOS release gate

Record the exact candidate commit, build identifiers, test date, device model and iOS
version. Android remains outside the first release.

## 1. Candidate and native compilation

From a clean checkout using the Node version in `.nvmrc`:

```sh
npm ci
npm run check
npx expo-doctor
npx expo-modules-autolinking resolve --platform apple --json
npx expo export --platform ios
```

Confirm Apple autolinking lists `StitcherVideo` and `StitcherCutout`. Metro export
checks JavaScript packaging, and an Xcode build checks Swift and framework integration.

On a Mac with Xcode and CocoaPods, in a disposable checkout of that same commit, generate
the native project and compile a simulator build without signing:

```sh
npx expo prebuild --platform ios
xcodebuild -list -workspace ios/Stitcher.xcworkspace
xcodebuild -workspace ios/Stitcher.xcworkspace -scheme Stitcher \
  -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

Use the workspace and scheme names printed by the generated project if they differ.
Compilation alone leaves Photos, AVAssetWriter on iPhone, and Vision runtime checks open.

## 2. Physical iPhone preview

After the owner authorizes EAS setup and signing, link the project if needed
(`npx eas-cli@latest init`), register the test iPhone (`npx eas-cli@latest device:create`),
and build the exact candidate with `npx eas-cli@latest build --platform ios --profile preview`.
Install it and attach a filled-in [iPhone smoke checklist](./iphone-smoke-checklist.md) to
the release candidate. The preview profile must include the same native modules and app
configuration intended for release.

- Home and deep links agree on which tools are available. If Collage is gated, confirm
  that both the home card and direct Collage route are unavailable in the preview.
- Carousel and GIF save complete results in Photos. Check actual GIF looping, order, frame
  holds and transparency; also test denial, retry, cancellation, storage and cleanup.
- Photo in Photo saves a playable MP4 on-device. Check media with `scripts/check-video.mjs`
  using the values in the smoke checklist, and compare orientation and timing in Photos.
- Verify add-only Photos access, fresh denial and recovery, low storage, cancellation,
  returning from background, importing from iCloud, and cleanup after repeat exports.
- Use a physical iPhone development build separately for Vision cutout testing while
  Collage stays gated in release builds. Test iOS 17 or later, oriented HEIC/JPEG, transparent
  output, no subject, retry and deletion of the abandoned cutout after removing a photo.

## 3. Dependency review

Re-run `npm audit --omit=dev` for the release candidate and review the
[weekly security report](https://github.com/ShaneRich5/stitcher-mobile/issues/26).
On December 22, 2026, npm reported 12 high and two moderate findings in the production
dependency graph. The high findings trace to
[the plist advisory](https://github.com/advisories/GHSA-rwwr-mcmf-whxp)
through Expo's native-project tooling (`xcode → simple-plist → plist`).
`simple-plist` currently requires plist 3, and the patched line reported by the advisory
is outside that range. npm's suggested Expo downgrade falls outside SDK 58.
Before release, check for an Expo-compatible fix or record the owner’s assessment
of the tooling exposure. Keep the SDK-compatible dependency set intact.

## 4. Release scope

Record an explicit decision on the open feature acceptance criteria: share-sheet support,
Carousel JPEG transparency behavior, and Collage export. The current Save to Photos flows
need verified permission recovery. Keep gated or deferred functionality out of App Store
claims. Review permission text and privacy disclosures against the signed build before
requesting approval for submission.
