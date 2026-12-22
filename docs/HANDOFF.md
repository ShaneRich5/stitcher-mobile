# Handoff

Keep this file current at the end of every working session (yours or an agent's). Newest
status first; trim what's no longer true.

## Where things are

| | |
| --- | --- |
| Repo | `ShaneRich5/stitcher-mobile` |
| Branch | `harness/issue-3-expo-practices` ([PR #4](https://github.com/ShaneRich5/stitcher-mobile/pull/4), closes #3); CI green |
| Open tickets | #7 Carousel, #8 Photo in Photo, #9 commit and PR conventions, #5 Dependabot, #12 weekly security scan, #1 GIF Maker, #2 Collage Maker |
| Web app (parity reference) | `ShaneRich5/stitcher`, `main` |
| Carousel visual references | branch `design/mobile-visual-references`, folder `design/mobile-references` (concepts only, not implemented behavior) |
| EAS project | **Not linked yet.** Run `npx eas-cli@latest init` (adds `extra.eas.projectId` to `app.json`) |
| Builds | **None yet.** No development, preview or production build has been made |
| Bundle id | `com.devcorestudios.stitcher` |

## Run it

```bash
nvm use                 # Node 22 (.nvmrc)
npm ci                  # exact versions from package-lock.json
npm run check           # typecheck + lint + 136 unit/fixture tests + 9 script tests, ~15 s
npx expo start          # dev server (needs a development build on the phone: see expo-practices.md)
```

## Done (issue #3, session 1, 2026-12-20)

- Fast checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run check`, and a GitHub
  Actions workflow running them plus `expo-doctor` with `npm ci`. First CI run: all green, expo-doctor 20/20.
- Typecheck now passes on a fresh checkout (`types/expo.d.ts`; it used to need `expo start` first).
- `src/core/` (pure TypeScript, ESLint keeps React Native out):
  - `pip.ts`: Photo in Photo timeline, windows and camera, **ported from the web with its
    tests** (parity), plus `pipFrameTimes` for export.
  - `carousel-split.ts`: one photo split across 1–20 slides and 1–4 × 1–4 grids: integer
    source crops that share edges, output sizes, web-identical file names, low-res warning.
  - `geometry.ts`: EXIF orientation, cover crop, edge splitting.
  - `image-header.ts`: type, size, orientation and truncation from file bytes; the import
    policy (accept / downscale above 50 MP / reject).
  - `files.ts`: the four media kinds, path generation, export job lifecycle, cleanup and retry.
- Media fixtures (7 synthetic files, 113 KB total) with a manifest, a generator script and a
  test that checks each file with the app's own header reader.
- Commit message rules (#9, separate PR): `type(scope): summary #<issue>`, no AI attribution,
  enforced by a `commit-msg` git hook (installed on `npm install`) and a CI step that also checks the PR title.
- Dependabot (#5, PR stacked on #9's): weekly npm and GitHub Actions updates that stay
  inside Expo SDK 58. What to merge: [expo-practices.md](./expo-practices.md#dependabot).
- Weekly security scan (#12, PR stacked on Dependabot's): npm audit, package signatures,
  gitleaks, Semgrep and Expo health every Monday, reported on the "Weekly security report"
  issue. How to read it: [security.md](./security.md).
- `scripts/check-video.mjs`: verifies an exported MP4 (size, fps, frame count, duration,
  rotation) with ffprobe.
- `expo-dev-client` installed; `eas.json` with development, development-simulator, preview and
  production profiles; app name "Stitcher"; bundle id set.
- Docs: [expo-practices.md](./expo-practices.md), [react-native-for-web-devs.md](./react-native-for-web-devs.md),
  [file-handling.md](./file-handling.md), [testing/](./testing/README.md) and the
  [iPhone smoke checklist](./testing/iphone-smoke-checklist.md).

## What works where

| Export path | Logic (`src/core`) | Native implementation | Verified on iPhone |
| --- | --- | --- | --- |
| Import (picker → app copy) | Header checks + policy ✅ | ✅ `src/media/import-photo.ts` (#7) | ❌ |
| Carousel → JPEG/PNG slides | Split plan + space check ✅ | ✅ `src/media/export-carousel.ts` + screen (#7) | ❌ |
| Photo in Photo → MP4 | Timeline, camera, frame plan (draw ops) ✅ (web parity) | ⚠️ screen + `modules/stitcher-video` (Swift, **not compiled**) (#8) | ❌ |
| Save to Photos / share sheet | Job lifecycle + cleanup ✅ | Save ✅ (#7); share sheet ❌ | ❌ |
| GIF Maker → GIF | gif-doc (web parity), PNG decode, GIF encode ✅ | ✅ screen + pure-JS export, no native code (#1) | ❌ |
| Collage Maker → MP4 | collage timeline (web parity), frame plan ✅ | ⚠️ screen + cutouts via `modules/stitcher-cutout` (Swift, **not compiled**); export not wired yet (#2) | ❌ |

## Carousel (#7) status

Built on `feat/issue-7-carousel` (draft PR), **not yet run on any phone or simulator**:
- `src/app/index.tsx`: home screen listing the four tools; `pip.tsx`, `gif.tsx`, `collage.tsx`
  are placeholders that tickets #8, #1 and #2 replace.
- `src/app/carousel.tsx`: the Carousel screen (pick, slides 2–10, 7 formats, grid cut off / 3
  across / 3 × 3, JPEG or PNG, canvas and swipe preview, save to Photos with progress and cancel).
- `src/media/`: `storage.ts` (expo-file-system), `import-photo.ts` (picker → copy → header
  check → downscale above 50 MP), `export-carousel.ts` (plan → crop/resize/encode each tile →
  save all to Photos in order → clean up; free-space check first; nothing saved on cancel).
- Development-only "Load fixture" menu (`src/components/dev-fixtures.tsx`), including the two
  broken files.
- **Needs a new dev build**: adds expo-image-picker, expo-media-library, expo-image-manipulator,
  expo-file-system, expo-asset and photo permission text in `app.json`.

Import now removes rejected copies and superseded downscaling inputs. Export handles permission
errors, stops before saving if the final tile was cancelled, and cleans failed temporary files.
Physical-iPhone verification remains open.

Not done yet (in the PR description too): share sheet (expo-sharing takes one file at a time),
choosing which part of a too-wide photo shows (focus is centered), filling transparent PNG
areas with a background for JPEG export (smoke C8).

## Photo in Photo (#8) status

Merged from PR #23, **not yet run on any phone or simulator**:
- `src/core/frame-ops.ts`, `pip-frame.ts`, `video-spec.ts`, `pip-items.ts`: the web's
  `drawPipFrame` as a list of draw steps per frame (tests ported from the web). The preview and
  the export both follow it.
- `src/app/pip.tsx` + `src/components/pip-preview.tsx`: pick 2–8 photos in order, reorder,
  direction, pace, window size and placement, loop, shadow, format; preview with play/pause and
  a scrubber.
- `src/media/encode-video.ts` + `modules/stitcher-video/` (Expo Modules API, Swift: CoreGraphics
  drawing, AVAssetWriter H.264, progress, cancel). **Never compiled**: expect small fixes on the
  first dev build. Shared with Collage Maker (#2).
- Gaps: share sheet; exports fail (with "Try again") if the app is backgrounded.

## GIF Maker (#1) status

Merged from PR #22, **not yet run on any phone or simulator**:
- `src/core/gif-doc.ts` (ported from the web with its tests), `gif-frame.ts` (contain-fit
  letterbox onto the background), `png-decode.ts` (a small pure-TS PNG decoder; `fast-png` may
  crash on Hermes), `gif-encode.ts` (gifenc). Tests encode small GIFs and check header, size,
  frame count, delays and looping.
- `src/app/gif.tsx`: multi-pick in tap order (`src/media/gif-pick.ts`, with import progress),
  reorderable frame strip, speed and per-frame holds, reverse, loop, size, background; the
  preview uses the export's exact timing.
- Export: expo-image-manipulator → PNG → decode → gifenc → file → Photos, following the export
  job lifecycle (cancel, cleanup). **No native code**, so no new dev build for GIF itself.
- Permission errors and GIF file setup failures return a retryable result; any partial job
  folder is cleaned up. Physical-iPhone save verification remains open.
- Estimated about 0.8–0.9 s per frame at 720 px (measured off-device): roughly 20 s for 20
  frames. Measure on the iPhone with 30–60 frames.

## Collage Maker (#2) status

Merged from PR #21, **not yet run on any phone or simulator**:
- `src/core/collage.ts`: the web's collage timeline ported with its tests; drawing became a
  frame plan (`collageFramePlan`: layers with rects and opacity), plus `collageFrameTimes` and
  `collageDraws`, the per-frame draw list in the shape the shared video encoder takes.
- `modules/stitcher-cutout/` (Expo Modules API, Swift, Apple Vision
  `VNGenerateForegroundInstanceMaskRequest`, iOS 17+): writes a same-size transparent PNG
  cutout. **Never compiled**, and Vision cutouts don't run in the Simulator: physical iPhone only.
- `src/media/cutout.ts` + `cutout-queue.ts`: one photo at a time, one automatic retry, manual
  Retry, cleanup if a photo is removed mid-cutout.
- `src/app/collage.tsx`: multi-pick in tap order, per-photo cutout status, move up/down,
  remove, style and pace presets, looping preview.
- **Next:** wire MP4 export through Photo in Photo's `src/media/encode-video.ts` (now on
  `main`) by feeding it `collageDraws`; the export button is disabled until then. Output size
  is fixed at 9:16, and the smoke checklist has no Collage steps yet.

## Known gaps

- No EAS build has been made, so nothing has run on a phone or simulator yet.
- HEIC rotation (`irot`) isn't read by `image-header.ts`; iPhone HEICs store pixels upright,
  so this only matters for unusual files. Covered by smoke step I2/I3 on device.
- The broken-file fixtures can't go through Photos; they need the dev fixture loader (below).

## Acceptance criteria per feature

**Carousel (first, #7).** From Photos, pick one photo; choose format (7 presets), slide count
(1–20) and optional grid; preview shows the split; export JPEG (or PNG) files sized exactly per
the plan; save to Photos and share. Smoke steps S1–S4, L1–L2, P1–P4, I1–I8, C1–C9, F1–F5,
D1–D3 pass on a physical iPhone.

**Photo in Photo (second, #8).** Pick 2+ photos; set direction, pace, windows; preview matches the
web for the same inputs; export MP4 at the doc's size and fps with `pipFrameTimes(doc).length`
frames. Smoke steps V1–V5, F1–F5 and D1–D3 pass on a physical iPhone, including
`scripts/check-video.mjs`.

## Next runnable milestone

**"Carousel export on a real iPhone"** (#7), in this order:

1. `npx eas-cli init`, register your iPhone, make a `development` build, run it (proves the toolchain).
2. Add `expo-image-picker`, `expo-media-library`, `expo-file-system`, `expo-image-manipulator`,
   `expo-sharing` with `npx expo install`, plus their permission text in `app.json`. **Needs a new dev build.**
3. `src/media/`: the file adapter that follows `files.ts`, and import using `importDecision`.
4. A development-only "Load fixture" menu that copies `fixtures/media/*` from the app bundle,
   so I8 and the broken files can be tested.
5. Carousel screen: pick → preview split → export via `planCarouselSplit` → save/share.
6. `preview` build → run the smoke checklist → paste the log in the PR.

## Session log

- 2026-12-20: issue #3 harness (this file's first version). PR #4; CI green. No builds. #3 narrowed to
  the harness: running the device checks moved to #7 and #8, and the commit/PR conventions to #9.
- 2026-12-20: #2 Collage Maker merged (PR #21): screen, cutout queue, Vision module written but not compiled; export not wired.
- 2026-12-20: #1 GIF Maker merged (PR #22): screen and pure-JS GIF export.
- 2026-12-20: #8 Photo in Photo merged (PR #23): screen, frame plan, native encoder written but not compiled.
- 2026-12-20: #7 Carousel started: screen, import and export built, bundles for iOS; needs a dev build
  and the smoke checklist on a physical iPhone.
- 2026-12-20: #9 commit and PR conventions: commit-msg hook and CI check. Existing commits rewritten
  to the message format and authored by the owner.
