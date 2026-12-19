// Only the approved timed item or an explicit, foreground-only Jukebox
// pair is ever attached here. The regular
// player, lock screen, audio category, volume and mixing policy are unchanged.
import AVFoundation
import UIKit

final class ScheduledAudioGuard {
  private var observers: [NSObjectProtocol] = []
  private var onLoss: ((String, String) -> Void)?
  private let lock = NSLock()
  private var generation = 0
  private var outputEpoch = 0
  private var outputKinds: [String] = []
  private var interrupted = false
  private var mediaLost = false
  private weak var owner: AVPlayer?
  private var ticket = ""
  private var revoked = false
  private var foregroundPair = false
  private var rateWatch: NSKeyValueObservation?

  // Anonymous output kinds only. An AV route reason can announce a change
  // between two outputs of the same kind; no device identifiers are needed.
  private static func kinds(_ route: AVAudioSessionRouteDescription) -> [String] {
    route.outputs.map { $0.portType.rawValue }.sorted()
  }

  func start(_ didLose: @escaping (String, String) -> Void) {
    onLoss = didLose
    lock.lock()
    outputKinds = Self.kinds(AVAudioSession.sharedInstance().currentRoute)
    lock.unlock()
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
      let lost = reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue ||
        reason == AVAudioSession.RouteChangeReason.noSuitableRouteForCategory.rawValue
      let markedOutput = reason == AVAudioSession.RouteChangeReason.newDeviceAvailable.rawValue ||
        reason == AVAudioSession.RouteChangeReason.override.rawValue ||
        reason == AVAudioSession.RouteChangeReason.routeConfigurationChange.rawValue ||
        reason == AVAudioSession.RouteChangeReason.wakeFromSleep.rawValue
      gate.transition(revoke: lost, kinds: Self.kinds(AVAudioSession.sharedInstance().currentRoute),
                      markedOutput: markedOutput)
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
    let current = Self.kinds(session.currentRoute)
    lock.lock()
    let version = generation, routeVersion = outputEpoch
    let blocked = interrupted || mediaLost || outputKinds != current
    lock.unlock()
    return [
      "generation": version,
      "outputEpoch": routeVersion,
      "other": session.isOtherAudioPlaying,
      "secondary": session.secondaryAudioShouldBeSilencedHint,
      "interrupted": blocked,
      "hasOutput": !session.currentRoute.outputs.isEmpty,
      "volume": Double(session.outputVolume)
    ]
  }

  private func transition(blocked: Bool? = nil, lost: Bool? = nil, revoke: Bool, leaving: Bool = false,
                          kinds: [String]? = nil, markedOutput: Bool = false) {
    lock.lock()
    let routeChanged = markedOutput || (kinds.map { $0 != outputKinds } ?? false)
    if let kinds {
      outputKinds = kinds
      // A category notification alone need not revoke an audition.
      if !routeChanged && !revoke { lock.unlock(); return }
      outputEpoch &+= 1
    }
    generation &+= 1
    if let blocked { interrupted = blocked }
    if let lost { mediaLost = lost }
    guard revoke || ((leaving || routeChanged) && foregroundPair),
          let player = owner, !revoked else { lock.unlock(); return }
    revoked = true
    let id = ticket
    let reason = kinds != nil ? "output" : leaving ? "foreground" : "interrupted"
    lock.unlock()
    // Expo can reactivate its interrupted AVPlayer on .shouldResume. Even
    // when JS is suspended, this item must wait for an explicit user action.
    player.isMuted = true
    player.pause()
    onLoss?(id, reason)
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
        if let player, self?.revokedOwner(player) == true { player.isMuted = true; player.pause() }
      }
    }
    let current = Self.kinds(session.currentRoute)
    lock.lock()
    guard generation == expected, !interrupted, !mediaLost, outputKinds == current,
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
