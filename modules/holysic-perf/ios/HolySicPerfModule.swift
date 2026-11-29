// HolySic — real performance numbers for Settings › Performance (and the on-screen meter).
//
//  • device(): the model identifier (iPhone14,2…), RAM, CPU cores, the screen's top refresh
//    rate, iOS version, Low Power Mode, thermal state.
//  • sample(): this app's CPU use (sum over its threads, % of one core — 150 = one and a half
//    cores busy), its memory footprint (what iOS counts against the app, phys_footprint), the
//    memory still available to it before iOS would close it, and the screen frame rate measured
//    on the main thread (only while startFrames() has been called).
//  • startFrames()/stopFrames(): a CADisplayLink counting the frames the main thread actually
//    delivered — missed frames (a stutter) show as a lower rate and in `dropped`.
//  • events: onThermal (thermal state changed), onPower (Low Power Mode changed).
//
// All of it is read on demand; nothing runs unless Settings › Performance or the meter asks.

import ExpoModulesCore
import QuartzCore
import UIKit
import os

private func thermalName(_ s: ProcessInfo.ThermalState) -> String {
  switch s {
  case .nominal: return "nominal"
  case .fair: return "fair"
  case .serious: return "serious"
  case .critical: return "critical"
  @unknown default: return "nominal"
  }
}

/// counts the frames the main thread delivers (CADisplayLink at the screen's default rate)
final class HolySicFrameCounter: NSObject {
  static let shared = HolySicFrameCounter()
  private var link: CADisplayLink?
  private var users = 0
  private var frames = 0
  private var dropped = 0
  private var windowStart: CFTimeInterval = 0
  private var lastStamp: CFTimeInterval = 0
  private let lock = NSLock()
  private var lastFps: Double = -1
  /// frames missed since the last read()
  private var droppedSinceRead: Int = 0

  func start() {
    DispatchQueue.main.async {
      self.users += 1
      if self.link != nil { return }
      let l = CADisplayLink(target: self, selector: #selector(self.tick(_:)))
      l.add(to: .main, forMode: .common)
      self.link = l
      self.frames = 0
      self.dropped = 0
      self.windowStart = 0
      self.lastStamp = 0
    }
  }

  func stop() {
    DispatchQueue.main.async {
      self.users = max(0, self.users - 1)
      if self.users > 0 { return }
      self.link?.invalidate()
      self.link = nil
      self.lock.lock()
      self.lastFps = -1
      self.droppedSinceRead = 0
      self.lock.unlock()
    }
  }

  @objc private func tick(_ l: CADisplayLink) {
    let now = l.timestamp
    if windowStart == 0 {
      windowStart = now
      lastStamp = now
      return
    }
    let frameDur = max(1.0 / 240.0, l.duration)
    let gap = now - lastStamp
    if gap > frameDur * 1.5 {
      let missed = max(0, Int((gap / frameDur).rounded()) - 1)
      dropped += missed
      lock.lock()
      droppedSinceRead += missed
      lock.unlock()
    }
    lastStamp = now
    frames += 1
    let span = now - windowStart
    if span >= 0.5 {
      lock.lock()
      lastFps = Double(frames) / span
      lock.unlock()
      frames = 0
      dropped = 0
      windowStart = now
    }
  }

  /// the last rate and the frames missed since the previous read
  func read() -> (Double, Int) {
    lock.lock()
    defer { lock.unlock() }
    let d = droppedSinceRead
    droppedSinceRead = 0
    return (lastFps, d)
  }
}

public class HolySicPerfModule: Module {
  private var observers: [NSObjectProtocol] = []

  /// CPU use of this process: % of one core, summed over its threads
  private static func appCpu() -> Double {
    var threads: thread_act_array_t?
    var count: mach_msg_type_number_t = 0
    guard task_threads(mach_task_self_, &threads, &count) == KERN_SUCCESS, let list = threads
    else { return -1 }
    var total: Double = 0
    for i in 0..<Int(count) {
      var info = thread_basic_info()
      var infoCount = mach_msg_type_number_t(
        MemoryLayout<thread_basic_info_data_t>.size / MemoryLayout<integer_t>.size)
      let kr = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: integer_t.self, capacity: Int(infoCount)) {
          thread_info(list[i], thread_flavor_t(THREAD_BASIC_INFO), $0, &infoCount)
        }
      }
      if kr == KERN_SUCCESS && (info.flags & TH_FLAGS_IDLE) == 0 {
        total += Double(info.cpu_usage) / Double(TH_USAGE_SCALE) * 100.0
      }
      mach_port_deallocate(mach_task_self_, list[i])
    }
    let size = vm_size_t(Int(count) * MemoryLayout<thread_t>.stride)
    vm_deallocate(mach_task_self_, vm_address_t(UInt(bitPattern: list)), size)
    return total
  }

  /// memory iOS counts against the app (bytes)
  private static func appMemory() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(
      MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) {
      $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    return kr == KERN_SUCCESS ? Double(info.phys_footprint) : -1
  }

  private static func machine() -> String {
    var sys = utsname()
    uname(&sys)
    let mirror = Mirror(reflecting: sys.machine)
    var s = ""
    for child in mirror.children {
      guard let v = child.value as? Int8, v != 0 else { break }
      s.append(Character(UnicodeScalar(UInt8(bitPattern: v))))
    }
    return s
  }

  public func definition() -> ModuleDefinition {
    Name("HolySicPerf")

    Events("onThermal", "onPower")

    AsyncFunction("device") { () -> [String: Any] in
      let p = ProcessInfo.processInfo
      return [
        "machine": Self.machine(),
        "ram": Double(p.physicalMemory),
        "cores": p.processorCount,
        "activeCores": p.activeProcessorCount,
        "maxFps": UIScreen.main.maximumFramesPerSecond,
        "systemName": UIDevice.current.systemName,
        "systemVersion": UIDevice.current.systemVersion,
        "idiom": UIDevice.current.userInterfaceIdiom == .pad ? "pad" : "phone",
        "lowPower": p.isLowPowerModeEnabled,
        "thermal": thermalName(p.thermalState),
        "screenW": Double(UIScreen.main.nativeBounds.width),
        "screenH": Double(UIScreen.main.nativeBounds.height),
      ]
    }.runOnQueue(.main)

    Function("sample") { () -> [String: Any] in
      let p = ProcessInfo.processInfo
      let (fps, dropped) = HolySicFrameCounter.shared.read()
      return [
        "cpu": Self.appCpu(),
        "mem": Self.appMemory(),
        "avail": Double(os_proc_available_memory()),
        "fps": fps,
        "dropped": dropped,
        "thermal": thermalName(p.thermalState),
        "lowPower": p.isLowPowerModeEnabled,
      ]
    }

    Function("startFrames") {
      HolySicFrameCounter.shared.start()
    }

    Function("stopFrames") {
      HolySicFrameCounter.shared.stop()
    }

    OnStartObserving {
      let nc = NotificationCenter.default
      self.observers.append(
        nc.addObserver(
          forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
          self?.sendEvent(
            "onThermal", ["thermal": thermalName(ProcessInfo.processInfo.thermalState)])
        })
      self.observers.append(
        nc.addObserver(
          forName: Notification.Name.NSProcessInfoPowerStateDidChange, object: nil, queue: .main
        ) { [weak self] _ in
          self?.sendEvent(
            "onPower", ["lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled])
        })
    }

    OnStopObserving {
      self.observers.forEach { NotificationCenter.default.removeObserver($0) }
      self.observers.removeAll()
    }
  }
}
