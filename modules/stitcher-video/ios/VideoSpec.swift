// UNVERIFIED: NOT COMPILED YET. Written without an iOS toolchain; the first dev build is its
// first compile. See the PR for #8.
//
// The JSON the app writes for each export (built and unit-tested in src/core/video-spec.ts).
// Keep the two in step: field names and meanings must match exactly.

import Foundation

struct VideoSpec: Decodable {
  let version: Int
  /// Output size in pixels (even, 16–3840).
  let width: Int
  let height: Int
  /// Whole frames per second. Frame `i` is shown at `i / fps` seconds.
  let fps: Int
  /// The sum of every run's `count`: exactly the number of frames in the file.
  let frameCount: Int
  let bitRate: Int
  let images: [VideoSpecImage]
  /// Consecutive identical frames, sent once: draw `ops`, then append that picture `count` times.
  let runs: [VideoSpecRun]

  static let supportedVersion = 1

  static func load(from url: URL) throws -> VideoSpec {
    let data = try Data(contentsOf: url)
    let spec = try JSONDecoder().decode(VideoSpec.self, from: data)
    try spec.validate()
    return spec
  }

  /// Fail early with a readable message instead of producing a broken file.
  func validate() throws {
    guard version == VideoSpec.supportedVersion else {
      throw StitcherVideoError.invalidSpec("version \(version) isn't supported (expected \(VideoSpec.supportedVersion))")
    }
    guard width >= 16, height >= 16, width <= 3840, height <= 3840, width % 2 == 0, height % 2 == 0 else {
      throw StitcherVideoError.invalidSpec("size \(width) × \(height) must be even and 16–3840 pixels")
    }
    guard fps >= 1, fps <= 60 else {
      throw StitcherVideoError.invalidSpec("frame rate \(fps) must be 1–60")
    }
    guard runs.allSatisfy({ $0.count >= 1 }), runs.reduce(0, { $0 + $1.count }) == frameCount, frameCount >= 1 else {
      throw StitcherVideoError.invalidSpec("the runs don't add up to \(frameCount) frames")
    }
    for run in runs {
      for op in run.ops {
        guard op.rect.count == 4, op.clip.count == 4 else {
          throw StitcherVideoError.invalidSpec("every rect needs 4 numbers")
        }
        switch op.kind {
        case "fill":
          guard let color = op.color, color.count == 4 else { throw StitcherVideoError.invalidSpec("a fill needs a color") }
        case "image":
          guard let index = op.image, images.indices.contains(index) else {
            throw StitcherVideoError.invalidSpec("an image op points at a missing image")
          }
        default:
          throw StitcherVideoError.invalidSpec("unknown op kind \(op.kind)")
        }
      }
    }
  }
}

struct VideoSpecImage: Decodable {
  /// A file:// URI in the app's cache (an imported copy, never a Photos ph:// id).
  let uri: String
  /// Decode no larger than this on the long edge, to keep memory in check.
  let maxPixelSize: Int
}

struct VideoSpecRun: Decodable {
  let count: Int
  let ops: [VideoSpecOp]
}

/// One draw operation. Rects are [x, y, width, height] in output pixels with the origin at the
/// TOP-left (like the canvas and React Native); FrameRenderer flips them for CoreGraphics.
struct VideoSpecOp: Decodable {
  /// "fill" or "image".
  let kind: String
  let rect: [Double]
  /// Only the part of `rect` inside this is painted.
  let clip: [Double]
  /// fill: [r, g, b, a] with r, g, b 0–255 and a 0–1.
  let color: [Double]?
  /// image: index into `VideoSpec.images`.
  let image: Int?
  /// image: 0–1.
  let opacity: Double?
}
