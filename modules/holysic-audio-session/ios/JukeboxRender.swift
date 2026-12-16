// R39: render one explicit pair into a temporary file. No AVAudioSession
// mutation, secondary deck, remote command registration or streaming source.
import AVFoundation
import Foundation

final class JukeboxRender {
  let queue = DispatchQueue(label: "HolySic.Jukebox.render", qos: .userInitiated)
  private let lock = NSLock()
  private var owner: String?
  private let folder = FileManager.default.temporaryDirectory
    .appendingPathComponent("HolySic-pairs", isDirectory: true)
  private enum Failure: Error { case unsupported, stale, missing, space }
  private let block = 8192

  private func file(_ id: String) -> URL {
    folder.appendingPathComponent(id).appendingPathExtension("caf")
  }

  func begin() -> String {
    let ticket = UUID().uuidString
    lock.lock()
    owner = ticket
    lock.unlock()
    return ticket
  }

  func release(_ id: String) {
    guard UUID(uuidString: id)?.uuidString == id else { return }
    lock.lock()
    if owner == id { owner = nil }
    lock.unlock()
    queue.async { [weak self] in
      guard let self else { return }
      try? FileManager.default.removeItem(at: self.file(id))
    }
  }

  private func check(_ id: String) throws {
    lock.lock()
    defer { lock.unlock() }
    guard owner == id else { throw Failure.stale }
  }

  private func local(_ path: String) throws -> URL {
    guard let value = URL(string: path), value.isFileURL,
      let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
    else { throw Failure.unsupported }
    let url = value.standardizedFileURL.resolvingSymlinksInPath()
    guard url.path.hasPrefix(docs.standardizedFileURL.resolvingSymlinksInPath().path + "/")
    else { throw Failure.unsupported }
    return url
  }

  private func stamp(_ url: URL) throws -> String {
    let facts = try FileManager.default.attributesOfItem(atPath: url.path)
    guard let date = facts[.modificationDate] as? Date, let size = facts[.size] as? NSNumber,
      let inode = facts[.systemFileNumber] as? NSNumber, size.int64Value > 0
    else { throw Failure.missing }
    return "\(inode)-\(size)-\(date.timeIntervalSince1970)"
  }

  private func open(_ url: URL) throws -> AVAudioFile {
    let f = try AVAudioFile(forReading: url)
    let rate = f.processingFormat.sampleRate
    guard (8000...96000).contains(rate), rate.rounded() == rate,
      (1...2).contains(f.processingFormat.channelCount),
      (12...600).contains(Double(f.length) / rate) else { throw Failure.unsupported }
    return f
  }

  func edge(_ path: String, tail: Bool) throws -> [String: Any] {
    let url = try local(path)
    let identity = try stamp(url)
    let f = try open(url), format = f.processingFormat
    let rate = Int(format.sampleRate)
    f.framePosition = tail ? f.length - Int64(12 * rate) : 0
    guard let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(12 * rate))
    else { throw Failure.unsupported }
    try f.read(into: buf, frameCount: buf.frameCapacity)
    guard buf.frameLength == buf.frameCapacity, let pcm = buf.floatChannelData,
      try stamp(url) == identity else { throw Failure.stale }
    let left = pcm[0], right = pcm[Int(format.channelCount) - 1]
    var peak = [Double](), rms = [Double]()
    for n in 0..<1200 {
      var high = 0.0, sum = 0.0
      let start = (n * rate + 50) / 100, end = ((n + 1) * rate + 50) / 100
      for i in start..<end {
        let a = Double(left[i]), b = Double(right[i])
        high = max(high, abs(a), abs(b))
        sum += a * a + b * b
      }
      peak.append(high)
      rms.append(sqrt(sum / Double(2 * (end - start))))
    }
    // A bounded 2 s mono probe for the shared narrow-band veto. The JS
    // analyser immediately discards the probe, retaining only a pitch class.
    var silence = 0
    while silence <= 300 && peak[tail ? peak.count - silence - 1 : silence] <= 0.0001 { silence += 1 }
    let pad = (115...300).contains(silence) ? ((silence - 4) * rate + 50) / 100 : 0
    let base = tail ? 10 * rate - pad : pad
    var pilot = [Double]()
    for j in 0..<4096 {
      let start = base + j * rate / 2048, end = base + (j + 1) * rate / 2048
      var sum = 0.0
      for i in start..<end { sum += Double(left[i]) + Double(right[i]) }
      pilot.append(sum / Double(2 * (end - start)))
    }
    return ["pilot": pilot, "frames": Int(f.length), "rate": rate, "stamp": identity, "rms": rms, "peak": peak]
  }

  private struct Segment {
    let begin: Int
    let input: Int
    let limit: Int
    var end: Int { begin + limit - input }
  }

  func render(_ id: String, paths: [String], stamps: [String],
              out: [Double], into: [Double], trim: [Int], full: Bool) throws -> String {
    guard paths.count == 2 else { throw Failure.unsupported }
    return try renderTimeline(id, paths: paths, stamps: stamps, trim: [trim],
                              out: [out], into: [into], full: full)
  }

  // One bounded, verified local CAF. A nested overlap or mismatched rate is
  // rejected before any output exists; sequential samples never depend on JS.
  func renderTimeline(_ id: String, paths: [String], stamps: [String],
                      trim: [[Int]], out: [[Double]], into: [[Double]], full: Bool = true) throws -> String {
    try check(id)
    let n = paths.count
    guard (2...3).contains(n), stamps.count == n, trim.count == n - 1,
      out.count == n - 1, into.count == n - 1, n == 2 || full else { throw Failure.unsupported }
    let urls = try paths.map { try local($0) }
    guard try urls.map({ try stamp($0) }) == stamps else { throw Failure.stale }
    let files = try urls.map { try open($0) }
    let rate = Int(files[0].processingFormat.sampleRate)
    guard files.allSatisfy({ Int($0.processingFormat.sampleRate) == rate }),
      files.reduce(Int64(0), { $0 + $1.length }) <= Int64(600 * rate) else { throw Failure.unsupported }
    var lengths = [Int]()
    for i in 0..<(n - 1) {
      guard trim[i].count == 2, trim[i].allSatisfy({ (0...(3 * rate)).contains($0) }),
        out[i].count == into[i].count, out[i].isEmpty || (46...591).contains(out[i].count),
        (out[i] + into[i]).allSatisfy({ $0.isFinite && $0 >= 0 && $0 <= 1.00001 }),
        !out[i].isEmpty || (n == 2 && trim[i] == [0, 0]) else { throw Failure.unsupported }
      lengths.append(max(0, ((out[i].count - 1) * rate + 50) / 100))
    }
    var rows = [Segment]()
    for i in 0..<n {
      let input = i > 0 ? trim[i - 1][1] : 0
      let outgoing = i < n - 1 ? trim[i][0] : 0
      let before = i > 0 ? lengths[i - 1] : 0
      let after = i < n - 1 ? lengths[i] : 0
      let limit = Int(files[i].length) - outgoing
      guard limit - input >= before + after + (4 * rate + 9) / 10 else { throw Failure.unsupported }
      rows.append(Segment(begin: (rows.last?.end ?? 0) - before, input: input, limit: limit))
    }
    let total = rows[n - 1].end
    let start = full ? 0 : max(0, rows[1].begin - 4 * rate)
    let end = full ? total : min(total, rows[0].end + 4 * rate)
    let fm = FileManager.default
    try fm.createDirectory(at: folder, withIntermediateDirectories: true)
    // Only this renderer owns this private directory. A replaced active item
    // keeps its open file; released/force-quit items never become downloads.
    for old in try fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
    where old.pathExtension == "caf" && UUID(uuidString: old.deletingPathExtension().lastPathComponent) != nil {
      try? fm.removeItem(at: old)
    }
    let attributes = try fm.attributesOfFileSystem(forPath: folder.path)
    guard let bytes = attributes[.systemFreeSize] as? NSNumber,
      bytes.int64Value > Int64((end - start) * 4 + 64 * 1024 * 1024)
    else { throw Failure.space }
    let target = file(id)
    var finished = false
    defer { if !finished { try? fm.removeItem(at: target) } }
    let settings: [String: Any] = [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: Double(rate), AVNumberOfChannelsKey: 2,
      AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false,
      AVLinearPCMIsNonInterleaved: false
    ]
    @inline(__always) func at(_ coeff: [Double], _ current: Int, _ length: Int) -> Double {
      let u = Double(current) / Double(length) * Double(coeff.count - 1)
      let t = min(coeff.count - 2, Int(u)), f = u - Double(t)
      return coeff[t] + (coeff[t + 1] - coeff[t]) * f
    }
    @inline(__always) func level(_ slot: Int, _ clock: Int) -> Float {
      let ramp = 0.2 * Double(rate)
      if slot > 0 && lengths[slot - 1] > 0 {
        let k = clock - rows[slot].begin, duration = lengths[slot - 1], curve = into[slot - 1]
        if k < duration { return Float(at(curve, k, duration)) }
        if Double(k - duration) < ramp { return Float(1 - (1 - (curve.last ?? 1)) * (1 - Double(k - duration) / ramp)) }
      }
      if slot < n - 1 && lengths[slot] > 0 {
        let k = clock - rows[slot + 1].begin, curve = out[slot]
        if k >= 0 { return Float(at(curve, k, lengths[slot])) }
        if Double(k) >= -ramp { return Float(1 - (1 - curve[0]) * (1 + Double(k) / ramp)) }
      }
      return 1
    }

    try autoreleasepool {
      let output = try AVAudioFile(forWriting: target, settings: settings)
      let decoded = try files.map { file -> AVAudioPCMBuffer in
        guard let buf = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: UInt32(block))
        else { throw Failure.unsupported }
        return buf
      }
      guard let mixed = AVAudioPCMBuffer(pcmFormat: output.processingFormat, frameCapacity: UInt32(block)),
        let dest = mixed.floatChannelData else { throw Failure.unsupported }
      for base in stride(from: start, to: end, by: block) {
        try check(id)
        let count = min(block, end - base)
        mixed.frameLength = UInt32(count)
        for j in 0..<count { dest[0][j] = 0; dest[1][j] = 0 }
        for i in 0..<n {
          let part = rows[i], lo = max(base, part.begin), hi = min(base + count, part.end)
          if hi <= lo { continue }
          let file = files[i], data = decoded[i], steps = UInt32(hi - lo)
          let atFrame = Int64(part.input + lo - part.begin)
          if file.framePosition != atFrame { file.framePosition = atFrame }
          try file.read(into: data, frameCount: steps)
          guard data.frameLength == steps, let channels = data.floatChannelData else { throw Failure.missing }
          let l = channels[0], r = channels[Int(file.processingFormat.channelCount) - 1]
          for j in 0..<(hi - lo) {
            let k = lo + j - base
            let gain = level(i, lo + j)
            dest[0][k] += l[j] * gain
            dest[1][k] += r[j] * gain
          }
        }
        for j in 0..<count {
          dest[0][j] = max(-1, min(dest[0][j], 1))
          dest[1][j] = max(-1, min(dest[1][j], 1))
        }
        try output.write(from: mixed)
      }
    }
    try check(id)
    guard try urls.map({ try stamp($0) }) == stamps,
      try AVAudioFile(forReading: target).length == Int64(end - start) else { throw Failure.stale }
    finished = true
    return target.absoluteString
  }
}
