// UNVERIFIED: NOT COMPILED YET. Written without an iOS toolchain; the first dev build is its
// first compile. See the PR for #8.
//
// Paints one frame's draw ops into a pixel buffer with CoreGraphics. This is the native twin of
// src/components/pip-preview.tsx: both paint the same op list, in order, so export == preview.

import CoreGraphics
import CoreVideo
import Foundation
import ImageIO

final class FrameRenderer {
  let width: Int
  let height: Int
  private let images: [CGImage]
  private let colorSpace: CGColorSpace

  /// Decodes every photo once, up front (downsampled, EXIF rotation applied).
  init(spec: VideoSpec) throws {
    width = spec.width
    height = spec.height
    guard let srgb = CGColorSpace(name: CGColorSpace.sRGB) else {
      throw StitcherVideoError.renderFailed("no sRGB color space")
    }
    colorSpace = srgb
    var decoded: [CGImage] = []
    for (index, image) in spec.images.enumerated() {
      guard let cgImage = FrameRenderer.decode(image) else {
        throw StitcherVideoError.renderFailed("photo \(index + 1) couldn't be opened")
      }
      decoded.append(cgImage)
    }
    images = decoded
  }

  /// ImageIO's thumbnail API decodes straight to the size asked for, so a 48 MP photo never sits
  /// in memory at full size. `WithTransform` applies EXIF orientation, matching the displayed size
  /// the app measured on import (and what expo-image shows in the preview).
  private static func decode(_ image: VideoSpecImage) -> CGImage? {
    guard let url = stitcherFileURL(image.uri), let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
      return nil
    }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: max(1, image.maxPixelSize),
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  /// Draw `ops` into `buffer` (32BGRA, `width` × `height`).
  func render(_ ops: [VideoSpecOp], into buffer: CVPixelBuffer) throws {
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    // BGRA in memory = 32-bit little-endian words with alpha first, premultiplied.
    let bitmapInfo = CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    guard let base = CVPixelBufferGetBaseAddress(buffer),
          let context = CGContext(
            data: base,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
            space: colorSpace,
            bitmapInfo: bitmapInfo
          )
    else {
      throw StitcherVideoError.renderFailed("couldn't draw into the video frame")
    }
    context.interpolationQuality = .high // the web sets imageSmoothingQuality = 'high'

    // Pool buffers are reused and hold old pixels: start from opaque black.
    context.setFillColor(CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))

    for op in ops {
      context.saveGState()
      context.clip(to: flipped(op.clip))
      if op.kind == "fill", let c = op.color {
        context.setFillColor(CGColor(srgbRed: c[0] / 255, green: c[1] / 255, blue: c[2] / 255, alpha: c[3]))
        context.fill(flipped(op.rect))
      } else if op.kind == "image", let index = op.image {
        context.setAlpha(CGFloat(op.opacity ?? 1))
        // In CoreGraphics' own (y-up) coordinates, `draw` puts a CGImage the right way up.
        context.draw(images[index], in: flipped(op.rect))
      }
      context.restoreGState()
    }
  }

  /// The spec's rects have their origin at the top-left (y down); a bitmap CGContext's origin is
  /// the bottom-left (y up). Converting each rect (instead of flipping the whole context) keeps
  /// images upright without a second flip per image.
  private func flipped(_ r: [Double]) -> CGRect {
    return CGRect(x: r[0], y: Double(height) - r[1] - r[3], width: r[2], height: r[3])
  }
}

/// A URL for a file:// URI (as expo-file-system gives them) or a plain path.
func stitcherFileURL(_ uri: String) -> URL? {
  if uri.hasPrefix("file://") {
    return URL(string: uri)
  }
  return URL(fileURLWithPath: uri)
}
