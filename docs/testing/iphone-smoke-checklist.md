# iPhone smoke checklist

Run on a **physical iPhone** with a **`preview` build** (not a development build, not the
simulator) before calling a feature done, and before any TestFlight upload. About 20 minutes.

Copy the results log at the bottom into the PR, fill it in, and keep it with the PR. Mark a step
`n/a (not built)` rather than skipping it, so the gaps stay visible.

## 0. Setup (once per build)

- [ ] **S1** Note the build: EAS build link or number, git commit, iOS version, iPhone model.
- [ ] **S2** Fixtures in Photos: album "Stitcher fixtures" with the five valid images from
      `fixtures/media/` (see [testing/README.md](./README.md#media-fixtures)).
- [ ] **S3** A Mac with `ffmpeg` installed (`brew install ffmpeg`) for checking exported videos.
- [ ] **S4** Fresh install: delete the app first, so the first-run permission prompts appear.

## 1. Launch

- [ ] **L1** App opens to the home screen with no red error screen, in light and dark mode.
- [ ] **L2** Force-quit and reopen: still opens.

## 2. Permissions (manual: system UI can't be automated reliably)

- [ ] **P1** First import shows the system photo picker. If the app asks for library access,
      the prompt text is ours and explains why.
- [ ] **P2** Choose "Limited access" (select only the fixtures album): import works with just those.
- [ ] **P3** Deny access, then try to import: the app explains how to allow it (link to
      Settings), and doesn't crash or loop.
- [ ] **P4** First "Save to Photos": the add-only prompt appears; denying it shows a clear message
      and leaves the exported file shareable.

## 3. Import (every feature)

- [ ] **I1** `landscape-600x400.jpg` imports and previews with panels 1, 2, 3 left to right.
- [ ] **I2** `portrait-exif6-400x300.jpg` previews **upright, portrait**, arrow pointing up.
- [ ] **I3** `landscape-640x480.heic` imports (HEIC, panels 1–4).
- [ ] **I4** `square-alpha-256.png` imports; its transparent corner shows the app's background, not black garbage.
- [ ] **I5** `oversized-8000x8000.png` imports without freezing for more than ~2 s or crashing (it's downscaled).
- [ ] **I6** A real 48 MP iPhone photo (yours; don't commit it) imports at full quality.
- [ ] **I7** An iCloud-only photo (not downloaded yet) shows progress or a clear message, not a hang.
- [ ] **I8** Broken files via the dev fixture loader: `truncated.jpg` and `not-an-image.jpg` are
      refused with a readable message. *(Needs the dev fixture loader.)*

## 4. Carousel (JPEG export)

Use `landscape-600x400.jpg`, 3 slides, 4:5 format.

- [ ] **C1** Compose: the preview shows the photo split across 3 slides with no seam or gap.
- [ ] **C2** Export JPEG: progress shows; the result is 3 files.
- [ ] **C3** In Photos, each slide is **1080 × 1350** (swipe up on the photo, or tap ⓘ, to see the size).
- [ ] **C4** Orientation: all slides upright; with `portrait-exif6`, still upright.
- [ ] **C5** Order: slides appear in Photos as 1, 2, 3 (newest-first sorting can reverse them; note which).
- [ ] **C6** Seams: put slides side by side (or post to a private Instagram draft): panel edges line up.
- [ ] **C7** Grid cut (3 × 1 per slide) gives 9 files named `slide-01_r1_c1.jpg` … in the share sheet.
- [ ] **C8** `square-alpha-256.png` exported as JPEG: transparent area is filled with the chosen background.
- [ ] **C9** Share sheet: "Save Images", AirDrop and Instagram all receive the files.

## 5. Photo in Photo (MP4 export)

Use 3 fixtures, default settings (1080 × 1920, 30 fps, hold 0.2 s, zoom 0.8 s, no loop).
Expected length: 3 holds + 2 zooms = 2.2 s = **66 frames**. (`pipFrameTimes` in
`src/core/pip.ts` gives the exact count for other settings.)

- [ ] **V1** Preview plays the zoom-out with the stutter, matching the web app with the same photos.
- [ ] **V2** Export MP4: progress shows and can be cancelled (see section 6).
- [ ] **V3** Saved video plays in Photos; first frame is photo 1 in full; last frame is photo 3 in full.
- [ ] **V4** AirDrop the video to the Mac and run:
      `node scripts/check-video.mjs photo-in-photo.mp4 --width 1080 --height 1920 --fps 30 --frames 66 --codec h264`
      → all checks pass (size, frame rate, frame count, duration, no rotation flag).
- [ ] **V5** Compare side by side with the web export of the same photos and settings: same
      timing, same window positions.

## 6. Failure paths (every export)

- [ ] **F1** Cancel mid-export: export stops within ~1 s; nothing is added to Photos; a new
      export works right away.
- [ ] **F2** Background the app mid-export (home swipe) and come back: it either finished,
      or says it stopped and offers retry. No half-written file in Photos.
- [ ] **F3** Low storage (fill the phone until Settings shows < 1 GB, e.g. with a large
      video download): export fails with a "not enough space" message, then **Retry** works
      after freeing space.
- [ ] **F4** Retry after a failure creates a complete, correct file (not appended to the old one).
- [ ] **F5** Airplane mode: everything above still works (all editing is on-device).

## 7. Files and cleanup

- [ ] **D1** After exporting and closing the share sheet, Settings → General → iPhone Storage →
      Stitcher's "Documents & Data" doesn't grow by the export size each time (temp files are
      cleaned up). Export 5 times to see the trend.
- [ ] **D2** The exported photo/video is still in Photos after the app cleans up, and after
      deleting and reinstalling the app.
- [ ] **D3** Exporting twice quickly gives two complete sets, neither overwriting the other.

## Results log (copy into the PR)

```
Build:        preview #___  commit ______  (EAS link)
Device:       iPhone ___  iOS ___
Tester/date:  ________

S1-S4  ok / notes:
L1-L2  ok / notes:
P1 __ P2 __ P3 __ P4 __
I1 __ I2 __ I3 __ I4 __ I5 __ I6 __ I7 __ I8 __
C1 __ C2 __ C3 __ C4 __ C5 __ C6 __ C7 __ C8 __ C9 __
V1 __ V2 __ V3 __ V4 __ V5 __
F1 __ F2 __ F3 __ F4 __ F5 __
D1 __ D2 __ D3 __

Legend: ok | FAIL (issue #) | n/a (not built) | skipped (why)
```

## Later features

GIF Maker (#1) and Collage Maker (#2) reuse sections 3, 6 and 7 as they are, and section 5's
video checks (V2–V4) with their own expected sizes and frame counts.

## Automating this (later)

Steps L1–L2, I1–I5, C1–C7 and V1–V3 can be automated with Maestro flows on the simulator once
the screens have `testID`s. Permissions (P*), storage (F3) and the share sheet stay manual.
