// Only the approved timed item or an explicit, foreground-only Jukebox
// pair is ever attached here. The regular
// player, lock screen, audio category, volume and mixing policy are unchanged.
import AVFoundation
import UIKit

final class ScheduledAudioGuard {
  private var observers: [NSObjectProtocol] = []
  private var onLoss: ((String) -> Void)?
  private let lock = NSLock()
  private var generation = 0
  private var interrupted = false
  private var mediaLost = false
  private weak var owner: AVPlayer?
  private var ticket = ""
  private var revoked = false
  private var foregroundPair = false
  private var rateWatch: NSKeyValueObservation?

  func start(_ didLose: @escaping (String) -> Void) {
    onLoss = didLose
    let center = NotificationCenter.default
    func observe(_ name: Notification.Name, _ action: @escaping (ScheduledAudioGuard, Notification) -> Void) {
      observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] notification in
        if let self { action(self, notification) }
      })
    }
    observe(AVAudioSession.interruptionNotification) { gate, note in
      let kind = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber)?.uintValue
      let began = kind != AVAudioSession.InterruptionType.ended.rawValue
      gate.transition(blocked: began, revoke: began)
    }
    observe(AVAudioSession.silenceSecondaryAudioHintNotification) { gate, note in
      let kind = (note.userInfo?[AVAudioSessionSilenceSecondaryAudioHintTypeKey] as? NSNumber)?.uintValue
      if kind == AVAudioSession.SilenceSecondaryAudioHintType.begin.rawValue { gate.transition(revoke: true) }
    }
    observe(AVAudioSession.routeChangeNotification) { gate, note in
      let reason = (note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? NSNumber)?.uintValue
      if reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue ||
         reason == AVAudioSession.RouteChangeReason.noSuitableRouteForCategory.rawValue {
        gate.transition(revoke: true)
      }
    }
    observe(AVAudioSession.mediaServicesWereLostNotification) { gate, _ in
      gate.transition(lost: true, revoke: true)
    }
    observe(AVAudioSession.mediaServicesWereResetNotification) { gate, _ in
      gate.transition(blocked: false, lost: false, revoke: true)
    }
    // An interruption need not have a matching end. Re-entering an idle
    // foreground can qualify for a NEW request, never replay the old one.
    observe(UIApplication.didBecomeActiveNotification) { gate, _ in
      let session = AVAudioSession.sharedInstance()
      if !session.isOtherAudioPlaying && !session.secondaryAudioShouldBeSilencedHint {
        gate.transition(blocked: false, revoke: false)
      }
    }
    // Invalidate a pending start, but don't stop ordinary background music.
    observe(UIApplication.willResignActiveNotification) { gate, _ in gate.transition(revoke: false, leaving: true) }
  }

  func stop() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers.removeAll()
    onLoss = nil
    rateWatch?.invalidate()
    rateWatch = nil
  }

  func snapshot() -> [String: Any] {
    let session = AVAudioSession.sharedInstance()
    lock.lock()
    let version = generation, blocked = interrupted || mediaLost
    lock.unlock()
    return [
      "generation": version,
      "other": session.isOtherAudioPlaying,
      "secondary": session.secondaryAudioShouldBeSilencedHint,
      "interrupted": blocked,
      "hasOutput": !session.currentRoute.outputs.isEmpty,
      "volume": Double(session.outputVolume)
    ]
  }

  private func transition(blocked: Bool? = nil, lost: Bool? = nil, revoke: Bool, leaving: Bool = false) {
    lock.lock()
    generation &+= 1
    if let blocked { interrupted = blocked }
    if let lost { mediaLost = lost }
    guard revoke || (leaving && foregroundPair), let player = owner, !revoked else { lock.unlock(); return }
    revoked = true
    let id = ticket
    lock.unlock()
    // Expo can reactivate its interrupted AVPlayer on .shouldResume. Even
    // when JS is suspended, this item must wait for an explicit user action.
    player.isMuted = true
    player.pause()
    onLoss?(id)
  }

  private func revokedOwner(_ player: AVPlayer) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    return player === owner && revoked
  }

  func claim(_ player: AVPlayer, generation expected: Int, pair: Bool = false) -> String {
    let session = AVAudioSession.sharedInstance()
    guard player.isMuted, player.volume == 0,
          player.timeControlStatus == (pair ? .paused : .playing),
          !session.isOtherAudioPlaying, !session.secondaryAudioShouldBeSilencedHint,
          !session.currentRoute.outputs.isEmpty, session.outputVolume > 0 else { return "" }
    let id = UUID().uuidString
    let watch = player.observe(\.rate, options: [.new]) { [weak self] player, _ in
      guard (self?.revokedOwner(player) == true), player.rate > 0 else { return }
      DispatchQueue.main.async { [weak self, weak player] in
        if let player, self?.revokedOwner(player) == true { player.pause() }
      }
    }
    lock.lock()
    guard generation == expected, !interrupted, !mediaLost,
          owner == nil || (!pair && !foregroundPair) else { lock.unlock(); watch.invalidate(); return "" }
    let previous = rateWatch
    rateWatch = watch
    owner = player
    foregroundPair = pair
    ticket = id
    revoked = false
    lock.unlock()
    previous?.invalidate()
    // The gain is still zero. The transport supplies volume synchronously
    // after identity checks; it must never unmute a subsequently revoked item.
    player.isMuted = false
    if revokedOwner(player) { player.isMuted = true; return "" }
    return id
  }

  func release(_ player: AVPlayer, unmute: Bool) {
    lock.lock()
    guard owner === player else { lock.unlock(); return }
    let watch = rateWatch
    rateWatch = nil
    owner = nil
    foregroundPair = false
    ticket = ""
    revoked = false
    lock.unlock()
    watch?.invalidate()
    if unmute { player.isMuted = false }
  }
}
