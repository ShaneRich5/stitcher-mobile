// UNVERIFIED: NOT COMPILED YET. Written without an iOS toolchain; the first dev build is its
// first compile. See the PR for #8.
//
// Renders a VideoSpec frame by frame and encodes it as H.264 in an MP4 with AVAssetWriter.
// Runs synchronously on the calling (background) queue; StitcherVideoModule calls it off the
// JS thread.

import AVFoundation
import CoreMedia
import CoreVideo
import Foundation

enum StitcherVideoError: Error, CustomStringConvertible {
  case invalidSpec(String)
  case renderFailed(String)
  case encodeFailed(String)
  case cancelled

  var description: String {
    switch self {
    case .invalidSpec(let why): return "The video plan is invalid: \(why)"
    case .renderFailed(let why): return "A frame couldn't be drawn: \(why)"
    case .encodeFailed(let why): return "The video couldn't be encoded: \(why)"
    case .cancelled: return "The export was cancelled"
    }
  }
}

enum VideoEncoder {
  /// Encode the spec at `specURL` to `outputURL`. Calls `onProgress(framesDone, frameCount)`
  /// as it goes and checks `isCancelled` between frames. On any failure or cancel the partial
  /// file is deleted, so nothing half-written is ever left behind (smoke F1, F4).
  static func encode(
    specURL: URL,
    outputURL: URL,
    isCancelled: () -> Bool,
    onProgress: (Int, Int) -> Void
  ) throws -> Int {
    let spec = try VideoSpec.load(from: specURL)
    let renderer = try FrameRenderer(spec: spec)

    // A retry writes to a fresh job folder anyway; this just guarantees we never append.
    try? FileManager.default.removeItem(at: outputURL)
    let writer = try AVAssetWriter(outputURL: outputURL, fileType: .mp4)

    let settings: [String: Any] = [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: spec.width,
      AVVideoHeightKey: spec.height,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: spec.bitRate,
        AVVideoExpectedSourceFrameRateKey: spec.fps,
        AVVideoMaxKeyFrameIntervalKey: spec.fps * 2, // a keyframe every 2 s, like the web export
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
      ],
      // Tag the file as standard HD color so players don't shift the photos' colors.
      AVVideoColorPropertiesKey: [
        AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
      ],
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = false // we're not a camera: wait for the encoder instead of dropping frames
    // No `input.transform`: the file has no rotation flag (checked by scripts/check-video.mjs).

    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: input,
      sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: spec.width,
        kCVPixelBufferHeightKey as String: spec.height,
        kCVPixelBufferCGImageCompatibilityKey as String: true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
      ]
    )
    guard writer.canAdd(input) else {
      throw StitcherVideoError.encodeFailed("H.264 at \(spec.width) × \(spec.height) isn't supported on this iPhone")
    }
    writer.add(input)
    guard writer.startWriting() else {
      throw StitcherVideoError.encodeFailed(writer.error?.localizedDescription ?? "the writer didn't start")
    }
    writer.startSession(atSourceTime: .zero)

    var frame = 0
    do {
      for run in spec.runs {
        if isCancelled() { throw StitcherVideoError.cancelled }
        // The pool only exists after startWriting().
        guard let pool = adaptor.pixelBufferPool else {
          throw StitcherVideoError.encodeFailed("no pixel buffer pool")
        }
        var made: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
        guard let pixels = made else {
          throw StitcherVideoError.encodeFailed("couldn't get a frame buffer (out of memory?)")
        }
        try renderer.render(run.ops, into: pixels)

        // A run is one picture shown for `count` frames: append the same buffer each time, at
        // frame i's own timestamp (i / fps), so the file has exactly frameCount frames.
        for _ in 0..<run.count {
          try waitUntilReady(input, writer, isCancelled)
          let time = CMTime(value: CMTimeValue(frame), timescale: CMTimeScale(spec.fps))
          guard adaptor.append(pixels, withPresentationTime: time) else {
            throw StitcherVideoError.encodeFailed(writer.error?.localizedDescription ?? "a frame was refused")
          }
          frame += 1
        }
        onProgress(frame, spec.frameCount)
      }
    } catch {
      writer.cancelWriting()
      try? FileManager.default.removeItem(at: outputURL)
      throw error
    }

    input.markAsFinished()
    // End exactly after the last frame's 1/fps, so duration = frameCount / fps.
    writer.endSession(atSourceTime: CMTime(value: CMTimeValue(spec.frameCount), timescale: CMTimeScale(spec.fps)))
    let finished = DispatchSemaphore(value: 0)
    writer.finishWriting { finished.signal() }
    finished.wait()
    guard writer.status == .completed else {
      try? FileManager.default.removeItem(at: outputURL)
      throw StitcherVideoError.encodeFailed(writer.error?.localizedDescription ?? "the file wasn't finished")
    }
    return frame
  }

  /// The encoder works in the background; wait for it to take the next frame. Backgrounding the
  /// app can make the hardware encoder fail: then the writer's status is .failed and we stop
  /// with an error the app turns into "try again" (smoke F2).
  private static func waitUntilReady(_ input: AVAssetWriterInput, _ writer: AVAssetWriter, _ isCancelled: () -> Bool) throws {
    while !input.isReadyForMoreMediaData {
      if isCancelled() { throw StitcherVideoError.cancelled }
      if writer.status == .failed {
        throw StitcherVideoError.encodeFailed(writer.error?.localizedDescription ?? "the encoder stopped")
      }
      Thread.sleep(forTimeInterval: 0.005)
    }
    if isCancelled() { throw StitcherVideoError.cancelled }
  }
}
