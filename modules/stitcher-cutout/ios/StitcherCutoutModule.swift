// UNVERIFIED: NOT COMPILED. Written without an iOS toolchain (ticket #2). The first development
// build compiles it; run the Collage steps of docs/testing/iphone-smoke-checklist.md on a
// physical iPhone before calling it working. Vision's foreground masks don't run in the Simulator.
//
// Cuts the subject out of a photo with Apple's Vision framework, on the phone, with no download
// and no upload: `VNGenerateForegroundInstanceMaskRequest` (iOS 17+) is the same "lift subject"
// model Photos uses. The web app does this with an in-browser model (src/lib/remove-background.ts).
//
// Output: a PNG with a transparent background and the SAME FRAMING as the photo (same aspect
// ratio, and the same size unless the photo is bigger than `maxLongEdge`), so the collage can draw
// the cutout into the photo's own rect and the subject sits exactly where it was. Plus the subject's
// center (alpha centroid), which the collage's parallax zooms around.
//
// Expo Modules API (SDK 58, the `Module` / `definition()` DSL): https://docs.expo.dev/modules/module-api/
// JS side: modules/stitcher-cutout/index.ts, used through src/media/cutout.ts.

import CoreImage
import ExpoModulesCore
import Vision

/// Options from JS. A `Record` is a struct Expo builds from a plain JS object.
internal struct CutoutOptions: Record {
  /// Scale the photo down to at most this many pixels on its long edge first (0 = full size).
  /// Bounds memory: a 48 MP photo would need ~190 MB for one RGBA copy.
  @Field var maxLongEdge: Int = 0
}

/// The result JS receives as a plain object.
internal struct CutoutResult: Record {
  /// "ok", "no-subject" (Vision found nothing to lift) or "unsupported" (older than iOS 17).
  @Field var status: String = "ok"
  /// The PNG written, as a file:// URL string. Only for "ok".
  @Field var uri: String? = nil
  @Field var width: Int = 0
  @Field var height: Int = 0
  /// The subject's center as fractions (0–1) of the cutout, from the top left.
  @Field var anchorX: Double = 0.5
  @Field var anchorY: Double = 0.5
}

internal final class CutoutSourceUnreadableException: GenericException<String> {
  override var reason: String {
    "Couldn't read the photo at \(param)"
  }
}

internal final class CutoutWriteFailedException: GenericException<String> {
  override var reason: String {
    "Couldn't write the cutout: \(param)"
  }
}

public class StitcherCutoutModule: Module {
  /// Core Image contexts are expensive to make, so one is shared. It's thread-safe.
  private let context = CIContext()

  public func definition() -> ModuleDefinition {
    // JS: requireOptionalNativeModule('StitcherCutout')
    Name("StitcherCutout")

    // Synchronous: just an OS version check.
    Function("isSupported") { () -> Bool in
      if #available(iOS 17.0, *) {
        return true
      }
      return false
    }

    // An AsyncFunction returns a Promise in JS and runs off the JS thread, so the UI keeps
    // moving while Vision works (a second or two per photo).
    AsyncFunction("cutOutSubject") { (source: URL, destination: URL, options: CutoutOptions) throws -> CutoutResult in
      guard #available(iOS 17.0, *) else {
        var result = CutoutResult()
        result.status = "unsupported"
        return result
      }
      return try self.cutOut(source: source, destination: destination, maxLongEdge: options.maxLongEdge)
    }
  }

  @available(iOS 17.0, *)
  private func cutOut(source: URL, destination: URL, maxLongEdge: Int) throws -> CutoutResult {
    // `applyOrientationProperty` turns the pixels upright (EXIF orientation), as the app's
    // import does, so the cutout lines up with the photo as it's displayed.
    guard var image = CIImage(contentsOf: source, options: [.applyOrientationProperty: true]) else {
      throw CutoutSourceUnreadableException(source.absoluteString)
    }
    let extent = image.extent.integral
    let longEdge = max(extent.width, extent.height)
    if maxLongEdge > 0 && longEdge > CGFloat(maxLongEdge) {
      // Scale each axis to a whole number of pixels, keeping the aspect ratio as close as it gets.
      let scale = CGFloat(maxLongEdge) / longEdge
      let width = max(1, (extent.width * scale).rounded())
      let height = max(1, (extent.height * scale).rounded())
      image = image
        .transformed(by: CGAffineTransform(translationX: -extent.minX, y: -extent.minY))
        .transformed(by: CGAffineTransform(scaleX: width / extent.width, y: height / extent.height))
    }

    let handler = VNImageRequestHandler(ciImage: image, options: [:])
    let request = VNGenerateForegroundInstanceMaskRequest()
    try handler.perform([request])

    guard let observation = request.results?.first, !observation.allInstances.isEmpty else {
      return noSubject()
    }
    // Every instance Vision found (a person and their dog, say), on a transparent background, at
    // the input's full size (not cropped to the subject), so it stays aligned with the photo.
    let buffer = try observation.generateMaskedImage(
      ofInstances: observation.allInstances,
      from: handler,
      croppedToInstancesExtent: false
    )
    let cutout = CIImage(cvPixelBuffer: buffer)
    guard let anchor = alphaCentroid(of: cutout) else {
      return noSubject()
    }

    do {
      try FileManager.default.createDirectory(
        at: destination.deletingLastPathComponent(),
        withIntermediateDirectories: true
      )
      guard let sRGB = CGColorSpace(name: CGColorSpace.sRGB) else {
        throw CutoutWriteFailedException("no sRGB color space")
      }
      try context.writePNGRepresentation(of: cutout, to: destination, format: .RGBA8, colorSpace: sRGB, options: [:])
    } catch let error as CutoutWriteFailedException {
      throw error
    } catch {
      throw CutoutWriteFailedException(error.localizedDescription)
    }

    var result = CutoutResult()
    result.status = "ok"
    result.uri = destination.absoluteString
    result.width = Int(cutout.extent.width)
    result.height = Int(cutout.extent.height)
    result.anchorX = Double(anchor.x)
    result.anchorY = Double(anchor.y)
    return result
  }

  private func noSubject() -> CutoutResult {
    var result = CutoutResult()
    result.status = "no-subject"
    return result
  }

  /// The center of the cutout's opaque pixels, as fractions of its size from the top left, read at
  /// most 128 px on the long edge: the web's `subjectAnchor`, which the parallax zooms around.
  /// Nil when nothing is opaque.
  private func alphaCentroid(of image: CIImage) -> CGPoint? {
    let extent = image.extent
    let scale = min(1, 128 / max(extent.width, extent.height, 1))
    let width = max(1, Int((extent.width * scale).rounded()))
    let height = max(1, Int((extent.height * scale).rounded()))
    let small = image
      .transformed(by: CGAffineTransform(translationX: -extent.minX, y: -extent.minY))
      .transformed(by: CGAffineTransform(scaleX: CGFloat(width) / extent.width, y: CGFloat(height) / extent.height))
    guard let cgImage = context.createCGImage(small, from: CGRect(x: 0, y: 0, width: width, height: height)) else {
      return nil
    }

    // Draw into a plain RGBA bitmap. A bitmap context's memory starts at the image's top row, so
    // row `y` here is `y` pixels from the top, as on the web's canvas.
    var pixels = [UInt8](repeating: 0, count: width * height * 4)
    let drawn: Bool = pixels.withUnsafeMutableBytes { raw in
      guard let bitmap = CGContext(
        data: raw.baseAddress,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: width * 4,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
      ) else {
        return false
      }
      bitmap.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
      return true
    }
    guard drawn else { return nil }

    var sum = 0.0
    var sx = 0.0
    var sy = 0.0
    for i in 0..<(width * height) {
      let alpha = Double(pixels[i * 4 + 3])
      sum += alpha
      sx += alpha * Double(i % width)
      sy += alpha * Double(i / width)
    }
    guard sum > 0 else { return nil }
    return CGPoint(x: (sx / sum + 0.5) / Double(width), y: (sy / sum + 0.5) / Double(height))
  }
}
