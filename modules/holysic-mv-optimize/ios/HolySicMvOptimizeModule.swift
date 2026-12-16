import AVFoundation
import CoreGraphics
import ExpoModulesCore
import Foundation
import UIKit

// Local-only, one copy. React never sees frames or sends them anywhere.
// This worker cannot approve a replacement or remove the original.
public final class HolySicMvOptimizeModule: Module {
  private let work = DispatchQueue(label: "HolySic.MvOptimize", qos: .utility)
  private let lock = NSLock()
  private var owner: String?
  private var exporter: AVAssetExportSession?
  private var cancelled = false
  private var observers = [NSObjectProtocol]()

  public func definition() -> ModuleDefinition {
    Name("HolySicMvOptimize")
    Function("available") { () -> Bool in true }
    OnCreate {
      let c = NotificationCenter.default
      self.observers.append(c.addObserver(forName: UIApplication.willResignActiveNotification,
        object: nil, queue: nil) { [weak self] _ in self?.cancel(nil) })
      for n in [Notification.Name.NSProcessInfoPowerStateDidChange, ProcessInfo.thermalStateDidChangeNotification] {
        self.observers.append(c.addObserver(forName: n, object: nil, queue: nil) { [weak self] _ in
          if Self.stressed { self?.cancel(nil) }
        })
      }
    }
    OnDestroy {
      self.cancel(nil)
      for o in self.observers { NotificationCenter.default.removeObserver(o) }
      self.observers.removeAll()
    }
    Function("cancel") { (id: String) in self.cancel(id) }
    AsyncFunction("verify") { (path: String, original: String, review: String, proof: String) -> Bool in
      guard let file = self.prepareURL(path), let u = URL(string:review), u.isFileURL else { return false }
      let candidate = u.standardizedFileURL.resolvingSymlinksInPath()
      return candidate.deletingLastPathComponent() == file.deletingLastPathComponent() &&
        candidate.lastPathComponent.hasPrefix("mv-lite-") &&
        self.stamp(file)?.revision == original && self.stamp(candidate)?.revision == proof
    }.runOnQueue(work)
    AsyncFunction("prepare") { (id: String, path: String, bytes: Double, promise: Promise) in
      self.start(id, path, bytes, promise)
    }.runOnQueue(work)
  }

  private static var stressed: Bool {
    ProcessInfo.processInfo.isLowPowerModeEnabled || ProcessInfo.processInfo.thermalState.rawValue >= 2
  }
  private var foreground: Bool {
    if Thread.isMainThread { return UIApplication.shared.applicationState == .active }
    return DispatchQueue.main.sync { UIApplication.shared.applicationState == .active }
  }
  private func cancel(_ id: String?) {
    lock.lock()
    guard owner != nil, id == nil || id == owner else { lock.unlock(); return }
    cancelled = true
    let x = exporter
    lock.unlock()
    x?.cancelExport()
  }
  private func alive(_ id: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return owner == id && !cancelled
  }
  private func reserve(_ id: String) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard owner == nil else { return false }
    owner = id; cancelled = false
    return true
  }
  private func finish(_ id: String) {
    lock.lock()
    if owner == id { owner = nil; exporter = nil; cancelled = false }
    lock.unlock()
  }

  private func prepareURL(_ path: String) -> URL? {
    guard let url = URL(string:path), url.isFileURL,
      let docs = FileManager.default.urls(for:.documentDirectory,in:.userDomainMask).first else { return nil }
    let normalized = url.standardizedFileURL.resolvingSymlinksInPath()
    let root = docs.appendingPathComponent(".holysic-mv", isDirectory:true).standardizedFileURL.resolvingSymlinksInPath()
    guard normalized.deletingLastPathComponent().path == root.path,
      ["mp4", "m4v"].contains(normalized.pathExtension.lowercased()),
      !normalized.lastPathComponent.hasPrefix("mv-lite-") else { return nil }
    return normalized
  }
  private func stamp(_ url: URL) -> (bytes: Int64, revision: String)? {
    guard let a = try? FileManager.default.attributesOfItem(atPath: url.path),
      let n = a[.size] as? NSNumber, let i = a[.systemFileNumber] as? NSNumber,
      let t = a[.modificationDate] as? Date else { return nil }
    return (n.int64Value, "\(i)-\(n)-\(t.timeIntervalSince1970)")
  }

  private struct Facts {
    let duration: Double, width: Int, height: Int, fps: Double
    let sound: String, audioStart: Double, audioDuration: Double
    let codec: FourCharCode
  }
  private func facts(_ x: AVAsset) -> Facts? {
    let vs = x.tracks(withMediaType: .video), aud = x.tracks(withMediaType: .audio)
    guard vs.count == 1, aud.count <= 1, x.tracks.count == vs.count + aud.count else { return nil }
    let v = vs[0]
    guard let videoFormats = v.formatDescriptions as? [CMFormatDescription], videoFormats.count == 1 else { return nil }
    let input = videoFormats[0], codec = CMFormatDescriptionGetMediaSubType(input)
    // SDR only. BT.2020, PQ, HLG and Dolby Vision are never coerced to SDR.
    for key in [kCMFormatDescriptionExtension_ColorPrimaries,kCMFormatDescriptionExtension_TransferFunction,
                kCMFormatDescriptionExtension_YCbCrMatrix] {
      if let value = CMFormatDescriptionGetExtension(input, extensionKey:key) as? String,
         !["ITU_R_709_2", "SMPTE_C", "ITU_R_601_4", "EBU_3213"].contains(value) { return nil }
    }
    let rect = CGRect(origin: .zero, size: v.naturalSize).applying(v.preferredTransform)
    let w = abs(rect.width), h = abs(rect.height)
    let secs = x.duration.seconds, fps = Double(v.nominalFrameRate)
    guard w.isFinite, h.isFinite, min(w,h) >= 360, max(w,h) <= 1920,
      secs.isFinite, (10...480).contains(secs), fps.isFinite, (15...31).contains(fps) else { return nil }
    var sound = "", audioStart = 0.0, audioDuration = 0.0
    if let a = aud.first {
      guard let formats = a.formatDescriptions as? [CMFormatDescription], formats.count == 1,
        let fmt = CMAudioFormatDescriptionGetStreamBasicDescription(formats[0])?.pointee,
        fmt.mSampleRate.isFinite && fmt.mSampleRate >= 22050 && fmt.mSampleRate <= 48000 &&
        (1...2).contains(fmt.mChannelsPerFrame) else { return nil }
      audioStart = a.timeRange.start.seconds
      audioDuration = a.timeRange.duration.seconds
      guard audioStart.isFinite && audioDuration.isFinite else { return nil }
      sound = "\(fmt.mFormatID)/\(fmt.mSampleRate)/\(fmt.mChannelsPerFrame)"
    }
    return Facts(duration:secs,width:Int(w.rounded()),height:Int(h.rounded()),fps:fps,
      sound:sound,audioStart:audioStart,audioDuration:audioDuration,codec:codec)
  }

  private func pixels(_ asset: AVAsset, _ at: Double) -> [UInt8]? {
    let g = AVAssetImageGenerator(asset:asset)
    g.appliesPreferredTrackTransform = true
    g.maximumSize = CGSize(width:144,height:144)
    g.requestedTimeToleranceBefore = CMTime(value:1,timescale:30)
    g.requestedTimeToleranceAfter = CMTime(value:1,timescale:30)
    guard let frame = try? g.copyCGImage(at: CMTime(seconds:at,preferredTimescale:1000), actualTime:nil) else { return nil }
    let n = 96
    guard let context = CGContext(data:nil, width:n,height:n,bitsPerComponent:8,
      bytesPerRow:n*4,space:CGColorSpaceCreateDeviceRGB(),
      bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
      let data = context.data else { return nil }
    context.interpolationQuality = .medium
    context.draw(frame, in:CGRect(x:0,y:0,width:n,height:n))
    return Array(UnsafeBufferPointer(start:data.assumingMemoryBound(to:UInt8.self),count:n*n*4))
  }

  private func pictureMatches(_ x: AVAsset, _ y: AVAsset, _ seconds: Double, _ id: String) -> Bool {
    for at in [0.18,0.49,0.82] {
      guard alive(id), let a = pixels(x, seconds * at), let b = pixels(y, seconds * at) else { return false }
      var sum = 0.0, bad = 0
      for i in stride(from:0,to:a.count,by:4) {
        let d = abs(Int(a[i])-Int(b[i])) + abs(Int(a[i+1])-Int(b[i+1])) + abs(Int(a[i+2])-Int(b[i+2]))
        sum += Double(d)
        if d > 90 { bad += 1 }
      }
      if sum / Double(a.count / 4 * 3) > 8.0 || bad * 14 > a.count / 4 { return false }
    }
    return true
  }

  private func start(_ id: String,_ source: String,_ expected: Double,_ promise: Promise) {
    func reply(_ s: String) { promise.resolve(["status":s]) }
    guard !Self.stressed else { reply("power"); return }
    guard foreground, UUID(uuidString:id)?.uuidString == id else { reply("cancelled"); return }
    guard let file = prepareURL(source), let origin = stamp(file),
      Double(origin.bytes) == expected else { reply("changed"); return }
    guard (8_000_000...160_000_000).contains(origin.bytes) else { reply("unsupported"); return }
    let values = try? file.resourceValues(forKeys:[.volumeAvailableCapacityForImportantUsageKey])
    guard let free = values?.volumeAvailableCapacityForImportantUsage, free > origin.bytes * 2 + 64_000_000 else { reply("space"); return }
    guard reserve(id) else { reply("busy"); return }
    let input = AVURLAsset(url:file)
    guard let original = facts(input), original.codec == kCMVideoCodecType_H264,
          let encode = AVAssetExportSession(asset:input,presetName:AVAssetExportPresetHEVCHighestQuality),
          let fileType = [AVFileType.mp4, AVFileType.mov].first(where: { encode.supportedFileTypes.contains($0) }) else {
      finish(id);reply("unsupported");return
    }
    let target = file.deletingLastPathComponent().appendingPathComponent("mv-lite-" + id).appendingPathExtension(fileType == .mp4 ? "mp4" : "mov")
    guard !FileManager.default.fileExists(atPath:target.path), alive(id), foreground else {
      finish(id);reply("cancelled");return
    }
    encode.outputURL = target
    encode.outputFileType = fileType
    encode.shouldOptimizeForNetworkUse = false
    lock.lock()
    guard owner == id && !cancelled else { lock.unlock();finish(id);reply("cancelled");return }
    exporter = encode
    lock.unlock()
    encode.exportAsynchronously { [self] in
      work.async { [self] in
        var kept = false
        defer {
          if !kept { try? FileManager.default.removeItem(at:target) }
          finish(id)
        }
        guard alive(id), foreground, !Self.stressed else { reply("cancelled");return }
        guard encode.status == .completed, let result = stamp(target) else { reply("failed");return }
        guard stamp(file)?.revision == origin.revision else { reply("changed");return }
        guard result.bytes >= 100_000, result.bytes < (origin.bytes * 82 / 100), origin.bytes - result.bytes >= 1_000_000
        else { reply("no-gain");return }
        let compact = AVURLAsset(url:target)
        guard let after = facts(compact), after.codec == kCMVideoCodecType_HEVC,
          original.width == after.width, original.height == after.height,
          abs(original.fps - after.fps) < 0.15, abs(original.duration - after.duration) < 0.12,
          original.sound == after.sound, abs(original.audioStart - after.audioStart) < 0.07,
          abs(original.audioDuration - after.audioDuration) < 0.12,
          pictureMatches(input, compact, original.duration, id), stamp(file)?.revision == origin.revision,
          alive(id), foreground else { reply("no-gain");return }
        kept = true
        promise.resolve(["status":"ready","candidate":[
          "file":target.absoluteString,"bytes":Double(result.bytes),"width":after.width,
          "height":after.height,"seconds":after.duration,"fps":after.fps,
          "originalProof":origin.revision,"proof":result.revision
        ]])
      }
    }
    if !alive(id) { encode.cancelExport() }
    // No AppState/JS timer needed to stop an encoder that got stuck.
    work.asyncAfter(deadline:.now() + 160) { [weak self] in self?.cancel(id) }
  }
}
