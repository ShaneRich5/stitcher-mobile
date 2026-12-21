// UNVERIFIED: NOT COMPILED YET. Written without an iOS toolchain; the first dev build is its
// first compile. See the PR for #8.
//
// The JavaScript face of the video encoder, using the Expo Modules API (SDK 58, the
// `definition()` DSL; the macro-based "Modules API 2.0" needs SDK 59+).
// Docs: https://docs.expo.dev/modules/module-api/
//
// JS calls (see ../index.ts):
//   encodeAsync(specUri, outputUri, jobId) -> Promise<{ uri, frameCount }>
//   cancel(jobId)                          -> stops that job before its next frame
//   event "onProgress" { jobId, done, total }

import ExpoModulesCore
import Foundation

/// Which jobs JS has asked to cancel. Touched from the JS thread (cancel) and the encoding
/// queue (checks), so it's behind a lock.
private final class CancelledJobs {
  private let lock = NSLock()
  private var ids = Set<String>()

  func cancel(_ id: String) {
    lock.lock(); defer { lock.unlock() }
    ids.insert(id)
  }

  func contains(_ id: String) -> Bool {
    lock.lock(); defer { lock.unlock() }
    return ids.contains(id)
  }

  func forget(_ id: String) {
    lock.lock(); defer { lock.unlock() }
    ids.remove(id)
  }
}

public class StitcherVideoModule: Module {
  private let cancelled = CancelledJobs()

  public func definition() -> ModuleDefinition {
    // requireNativeModule('StitcherVideo') in JS.
    Name("StitcherVideo")

    Events("onProgress")

    // A Promise as the last argument: JS gets a promise that settles when we call
    // resolve/reject, which we do from our own queue once the whole file is written.
    AsyncFunction("encodeAsync") { (specUri: String, outputUri: String, jobId: String, promise: Promise) in
      guard let specURL = stitcherFileURL(specUri), let outputURL = stitcherFileURL(outputUri) else {
        promise.reject("ERR_VIDEO_ENCODE", "Bad file path")
        return
      }
      // Encoding takes seconds: keep it off the module's queue and the JS thread.
      DispatchQueue.global(qos: .userInitiated).async {
        defer { self.cancelled.forget(jobId) }
        var lastSent = Date.distantPast
        do {
          let frames = try VideoEncoder.encode(
            specURL: specURL,
            outputURL: outputURL,
            isCancelled: { self.cancelled.contains(jobId) },
            onProgress: { done, total in
              // At most ~10 events a second, plus the last one.
              let now = Date()
              if done == total || now.timeIntervalSince(lastSent) > 0.1 {
                lastSent = now
                self.sendEvent("onProgress", ["jobId": jobId, "done": done, "total": total])
              }
            }
          )
          let result: [String: Any] = ["uri": outputUri, "frameCount": frames]
          promise.resolve(result)
        } catch StitcherVideoError.cancelled {
          promise.reject("ERR_VIDEO_CANCELLED", "The export was cancelled")
        } catch {
          promise.reject("ERR_VIDEO_ENCODE", String(describing: error))
        }
      }
    }

    // Synchronous: just sets a flag the encoding loop checks before each frame.
    Function("cancel") { (jobId: String) in
      self.cancelled.cancel(jobId)
    }
  }
}
