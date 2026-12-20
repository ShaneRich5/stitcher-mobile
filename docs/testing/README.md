# Testing

Four levels, fastest first. Each level's results are recorded separately: a green CI run says
nothing about the phone, and the phone checks say nothing about the web build.

| Level | What | How | Where results go |
| --- | --- | --- | --- |
| 1. Fast checks | Typecheck, lint, unit tests, media fixtures | `npm run check` (also CI on every push) | GitHub Actions |
| 2. Fixtures | Real JPEG/PNG/HEIC files, plus an oversized and two broken ones | Part of `npm test` (`fixtures/media/fixtures.test.ts`) | GitHub Actions |
| 3. Simulator | Screens render, navigation works | `development-simulator` build + `npx expo start` | PR description |
| 4. Physical iPhone | Import, export, Photos, share sheet, permissions, storage | `preview` build + [iphone-smoke-checklist.md](./iphone-smoke-checklist.md) | The checklist's results log |

The simulator can't stand in for level 4: it has no real Photos permission prompts as users
see them, no iCloud photos, no low-storage behavior, and different video encoders.

## Writing tests

- Logic goes in `src/core/` and gets a `*.test.ts` next to it. These run in plain Jest in about
  a second; aim for every export path's math to be covered here.
- When a file is ported from the web app, port its test too and keep the names, so the two can
  be compared.
- A test that needs real files uses `fixtures/media/` and its `manifest.json`. Add new fixtures
  by editing `scripts/generate-fixtures.py`, never by dropping in a real photo.
- Component tests (`@testing-library/react-native`, v14+ for SDK 58) can be added when the
  first real screens land.

## Media fixtures

| File | Why it exists |
| --- | --- |
| `landscape-600x400.jpg` | Baseline; numbered panels make split mistakes visible |
| `portrait-exif6-400x300.jpg` | iPhone-style rotated storage; must display upright, 300 × 400 |
| `square-alpha-256.png` | Transparency; JPEG export must flatten it |
| `landscape-640x480.heic` | The iPhone camera's format |
| `oversized-8000x8000.png` | 64 MP in 23 KB: import must downscale, not decode in full |
| `truncated.jpg` | Interrupted download: must be refused politely |
| `not-an-image.jpg` | Wrong content, right extension: must be refused by content |

To use them on the phone: AirDrop the five valid images to the iPhone and save them to Photos
(put them in an album called "Stitcher fixtures" so they're easy to find and delete). Photos
won't accept the two broken files, so those are tested through a development-only "Load
fixture" menu that reads them from the app bundle (planned; see [HANDOFF.md](../HANDOFF.md)).
