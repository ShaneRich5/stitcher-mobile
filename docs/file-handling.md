# File handling

All the rules live in [`src/core/files.ts`](../src/core/files.ts) (pure, tested). The native
adapter that does the real copying, writing and deleting is the next piece of work; this page
is its contract.

## Four kinds of media

| Kind | Example URI | Who owns it | Can we read it as a file? | Can we delete it? |
| --- | --- | --- | --- | --- |
| `library-asset` | `ph://ABC-123` | The user's Photos library | No: copy it first | **Never** |
| `app-copy` | `file://…/Caches/imports/<id>.heic` | Us | Yes | Yes, when the project closes |
| `temp-output` | `file://…/Caches/exports/<jobId>/slide-01.jpg` | Us | Yes | Yes, on cancel, failure, retry |
| `completed` | same folder, after the job finishes | Us (the file); the user (the Photos copy) | Yes | The file, once saving and sharing are done. The Photos copy, **never** |

## Flows

**Import.** Picker returns a library asset → read its header (`sniffImage`) → `importDecision`
says accept, downscale or reject → write an `app-copy` to `importCopyPath(...)`. Editing only
ever reads `app-copy` files. Original photos are never modified.

**Export.** `newJobId(now, random)` → `startExport` → each file goes to
`outputPath(cache, jobId, name)` and is reported with `file-written` → `rendered` → save to
Photos (`saved-to-photos` with the new asset id) and/or open the share sheet (`share-opened`,
then `share-closed`) → `finished`.

**Cancel or fail.** `cancelled` / `failed` → `cleanupPlan(job).deleteDir` is the job's folder.
Late events (a file finishing after cancel) are ignored.

**Retry.** `retryExport(cache, failedJob, newJobId)` returns a new job (new folder, so no
collision with half-written files) and the old folder to delete.

**Cleanup.** Only `cleanupPlan` decides. It never returns a path while a job is running or
the share sheet is open, and it never returns Photos assets: saving to Photos makes the
library's own copy, which outlives our temp files.

## Native modules (SDK 58)

| Step | Module |
| --- | --- |
| Pick photos | `expo-image-picker` (system picker; limited-library friendly) |
| Read asset info, save to Photos | `expo-media-library` |
| Copy, write, delete, free space | `expo-file-system` (new object API: `File`, `Directory`, `Paths`); wrapped by `src/media/storage.ts` |
| Crop/resize/encode JPEG and PNG | `expo-image-manipulator` |
| Share sheet | `expo-sharing` (one file per call, so not used for multi-slide carousels yet) |
| Encode MP4 | Not in Expo's set. Needs a native module (AVFoundation `AVAssetWriter`) via the Expo Modules API |

Each of these is native: adding them needs a new development build, and photo-library access
needs permission text in `app.json` (through the module's config plugin).

## Device checks this design must pass

See the "Files" section of the [iPhone smoke checklist](./testing/iphone-smoke-checklist.md).
