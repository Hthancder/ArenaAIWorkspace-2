import CoreVideo
import CryptoKit
import ExpoModulesCore
import ImageIO
import UIKit
import Vision

// The artwork stays in its original Image. Only the transparent lighting layer
// crosses the bridge. No network requests, file output, audio hooks or frame loop.
public final class HolySicCoverDepthModule: Module {
  private let work = DispatchQueue(label: "holysic.sleeve.depth", qos: .utility)
  private let lock = NSLock()
  private var generation = 0
  private var request: VNRequest?
  private let accents: NSCache<NSData, NSData> = {
    let cache = NSCache<NSData, NSData>()
    cache.countLimit = 6
    cache.totalCostLimit = 1024 * 1024
    return cache
  }()

  public func definition() -> ModuleDefinition {
    Name("HolySicCoverDepth")

    Function("begin") { () -> Int in self.advance() }
    Function("cancel") { (job: Int) in _ = self.advance(ifCurrent: job) }

    AsyncFunction("accent") { (job: Int, uri: String) -> String in
      guard #available(iOS 17.0, *), self.accepts(job) else { return "" }
      return autoreleasepool {
        guard let data = self.artwork(uri), self.accepts(job) else { return "" }
        // A replaced download can have the same path. Reuse only identical bytes.
        let key = Data(SHA256.hash(data: data)) as NSData
        if let hit = self.accents.object(forKey: key) { return (hit as Data).base64EncodedString() }
        do {
          let result = try self.compose(data, job) ?? Data()
          guard self.accepts(job), result.count <= 300_000 else { return "" }
          self.accents.setObject(result as NSData, forKey: key, cost: result.count)
          return result.base64EncodedString()
        } catch {
          // System pressure and cancellation are transient, never negative-cache them.
          return ""
        }
      }
    }.runOnQueue(work)
    OnDestroy { _ = self.advance() }
  }

  // Cancel the in-flight Vision request and invalidate work still waiting in the
  // serial queue. A late cleanup must never cancel the *next* cover.
  private func advance(ifCurrent job: Int? = nil) -> Int {
    lock.lock()
    guard job == nil || job == generation else { lock.unlock(); return -1 }
    generation &+= 1
    let token = generation
    let old = request
    request = nil
    lock.unlock()
    old?.cancel()
    return token
  }

  private func accepts(_ job: Int, starting next: VNRequest? = nil) -> Bool {
    let info = ProcessInfo.processInfo
    guard !info.isLowPowerModeEnabled, info.thermalState.rawValue < ProcessInfo.ThermalState.serious.rawValue else { return false }
    lock.lock()
    defer { lock.unlock() }
    guard job == generation else { return false }
    if let next { request = next }
    return true
  }

  private func artwork(_ uri: String) -> Data? {
    let limit = 6 * 1024 * 1024
    if uri.hasPrefix("data:image/"), let comma = uri.firstIndex(of: ",") {
      guard uri[..<comma].hasSuffix(";base64"), uri.utf8.count < 8 * 1024 * 1024 else { return nil }
      return Data(base64Encoded: String(uri[uri.index(after: comma)...]))
    }
    guard uri.utf8.count <= 8192, let url = URL(string: uri) else { return nil }
    if url.isFileURL {
      let local = url.resolvingSymlinksInPath().standardizedFileURL
      let root = URL(fileURLWithPath: NSHomeDirectory()).resolvingSymlinksInPath().path
      guard local.path.hasPrefix(root + "/"),
            let properties = try? local.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
            properties.isRegularFile == true, let count = properties.fileSize, count <= limit,
            let data = try? Data(contentsOf: local, options: .mappedIfSafe), data.count <= limit else { return nil }
      return data
    }
    guard url.scheme == "https",
          let cached = URLCache.shared.cachedResponse(for: URLRequest(url: url)),
          cached.data.count <= limit else { return nil }
    return cached.data
  }

  private func thumbnail(_ data: Data) -> (CGImage, [UInt8])? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: 512,
      kCGImageSourceShouldCacheImmediately: true
    ]
    guard let src = CGImageSourceCreateWithData(data as CFData, nil),
          CGImageSourceGetCount(src) == 1,
          let meta = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
          let w = meta[kCGImagePropertyPixelWidth] as? Int,
          let h = meta[kCGImagePropertyPixelHeight] as? Int,
          min(w,h) >= 192, max(w,h) <= 8192, w * h <= 24_000_000,
          abs(w - h) <= max(w,h) / 80,
          let small = CGImageSourceCreateThumbnailAtIndex(src, 0, options as CFDictionary) else { return nil }
    let n = min(small.width, small.height)
    let crop = CGRect(x: CGFloat((small.width - n) / 2), y: CGFloat((small.height - n) / 2),
                      width: CGFloat(n), height: CGFloat(n))
    guard let image = small.cropping(to: crop), image.width == image.height,
          let rgba = CGContext(data: nil, width: 32, height: 32, bitsPerComponent: 8,
            bytesPerRow: 128, space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
          let pixels = rgba.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
    let rect = CGRect(x: 0, y: 0, width: 32, height: 32)
    rgba.clear(rect)
    rgba.draw(image, in: rect)
    var values = [UInt8]()
    var transparent = 0
    for i in 0..<1024 {
      let j = 4*i
      if pixels[j+3] < 246 { transparent += 1 }
      let red: Int = Int(pixels[j])
      let green: Int = Int(pixels[j + 1])
      let blue: Int = Int(pixels[j + 2])
      let weightedRed: Int = 54 * red
      let weightedGreen: Int = 183 * green
      let weightedBlue: Int = 19 * blue
      let luminance: Int = (weightedRed + weightedGreen + weightedBlue) / 256
      values.append(UInt8(luminance))
    }
    let sorted = values.sorted()
    guard transparent < 5, Int(sorted[992]) - Int(sorted[31]) > 40 else { return nil }
    return (image, values)
  }

  @available(iOS 17.0, *)
  private func compose(_ data: Data, _ job: Int) throws -> Data? {
    guard let (image, luma) = thumbnail(data) else { return nil }
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    defer {
      lock.lock()
      if job == generation { request = nil }
      lock.unlock()
    }
    // Protect titles and credits without running OCR or keeping any text.
    let textBoxes = VNDetectTextRectanglesRequest()
    textBoxes.preferBackgroundProcessing = true
    guard accepts(job, starting: textBoxes) else { return nil }
    try handler.perform([textBoxes])
    guard let words = textBoxes.results, words.count <= 2,
          words.allSatisfy({ $0.boundingBox.width <= 0.18 && $0.boundingBox.height <= 0.065 }) else { return nil }
    // Vision's rectangles have a bottom-left origin. The scaled matte and
    // pixels from ImageIO begin at the top. Check the exact inset in C later.
    let captions = words.map {
      let box = $0.boundingBox
      return HSCoverCaption(x0: Float(box.minX), y0: Float(1 - box.maxY),
                           x1: Float(box.maxX), y1: Float(1 - box.minY))
    }

    let lift = VNGenerateForegroundInstanceMaskRequest()
    lift.preferBackgroundProcessing = true
    guard accepts(job, starting: lift) else { return nil }
    try handler.perform([lift])
    guard accepts(job), let subject = lift.results?.first, subject.allInstances.count == 1 else { return nil }
    let mask = try subject.generateScaledMaskForImage(forInstances: subject.allInstances, from: handler)
    let n = image.width
    guard accepts(job), CVPixelBufferGetWidth(mask) == n, CVPixelBufferGetHeight(mask) == n,
          CVPixelBufferGetPixelFormatType(mask) == kCVPixelFormatType_OneComponent32Float,
          CVPixelBufferLockBaseAddress(mask, .readOnly) == kCVReturnSuccess else { return nil }
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    guard let source = CVPixelBufferGetBaseAddress(mask) else { return nil }
    var buffer = Data(count: 4 * n * n)
    let floatMask = source.assumingMemoryBound(to: Float.self)
    let stride = CVPixelBufferGetBytesPerRow(mask)
    let ok = buffer.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) -> Bool in
      luma.withUnsafeBufferPointer { brightness in
        captions.withUnsafeBufferPointer { lettering in
          HSDrawDepthAccent(floatMask, stride, n, brightness.baseAddress, lettering.baseAddress,
                            lettering.count, raw.bindMemory(to: UInt8.self).baseAddress)
        }
      }
    }
    guard ok, accepts(job), let provider = CGDataProvider(data: buffer as CFData),
          let output = CGImage(width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: n * 4,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
            provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return nil }
    return UIImage(cgImage: output).pngData()
  }
}
