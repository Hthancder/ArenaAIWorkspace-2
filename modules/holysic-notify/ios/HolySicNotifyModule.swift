// HolySic — song-change banner.
//
// While another app is in front (or the phone is unlocked on the Home Screen) and HolySic moves
// to a new song, a small banner slides in: the cover on the right, the song, the artist, and a
// line under it (what comes next). Touch and hold it (or pull it down) for two buttons that work
// without opening HolySic: "Next" and "Like". A tap opens the player.
//
// It is one local notification that always has the same identifier: a new song replaces the
// previous banner instead of stacking a pile of them, and it leaves Notification Centre again a
// few seconds after it was shown (Settings › Controls › Song banner can keep it).
//
// The cover is downloaded (or read from disk for downloaded songs), scaled to 600 px and
// re-encoded as JPEG — a notification attachment must be JPEG / PNG / GIF, many covers are WebP.
// A newer song cancels a cover still loading for an older one.

import ExpoModulesCore
import UIKit
import UserNotifications

let holySicBannerId = "holysic.nowplaying"
private let djReminderPrefix = "holysic.dj-reminder."
private let djReadyPrefix = "holysic.dj-ready."
private let djReadyTap = Notification.Name("HolySicDjReadyTap")
private var pendingDjReadyTap: [String: Any]?
let holySicBannerCategory = "HOLYSIC_NOWPLAYING"
let holySicBannerAction = Notification.Name("HolySicBannerAction")
/// an action that arrived before JS was listening (a tap that launched the app)
var holySicPendingBannerAction: [String: Any]?

/// Receives the banner's taps / buttons. Installed at launch (so a tap that starts the app is
/// not lost); anything that isn't HolySic's banner goes to whatever delegate was there before.
final class HolySicBannerDelegate: NSObject, UNUserNotificationCenterDelegate {
  static let shared = HolySicBannerDelegate()
  weak var previous: UNUserNotificationCenterDelegate?

  func install() {
    let center = UNUserNotificationCenter.current()
    if center.delegate === self { return }
    if let d = center.delegate, d !== self { previous = d }
    center.delegate = self
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler:
      @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    if notification.request.identifier.hasPrefix(djReminderPrefix) || notification.request.identifier.hasPrefix(djReadyPrefix) {
      // The in-app schedule already shows the occurrence while HolySic is active.
      completionHandler([])
      return
    }
    guard notification.request.identifier == holySicBannerId else {
      let handled: Void? = previous?.userNotificationCenter?(
        center, willPresent: notification, withCompletionHandler: completionHandler)
      if handled == nil { completionHandler([]) }
      return
    }
    // HolySic is in front: the app shows the song itself — only "Send a test" shows a banner
    let test = (notification.request.content.userInfo["test"] as? Bool) ?? false
    if test {
      completionHandler([.banner, .list])
    } else {
      completionHandler([])
    }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    if response.notification.request.identifier.hasPrefix(djReminderPrefix) || response.notification.request.identifier.hasPrefix(djReadyPrefix) {
      let id = response.notification.request.identifier
      center.removeDeliveredNotifications(withIdentifiers: [id])
      if id.hasPrefix(djReadyPrefix) && response.actionIdentifier == UNNotificationDefaultActionIdentifier {
        DispatchQueue.main.async {
          let tap: [String: Any] = ["id": id, "at": Date().timeIntervalSince1970]
          pendingDjReadyTap = tap
          NotificationCenter.default.post(name: djReadyTap, object: nil, userInfo: tap)
          completionHandler()
        }
        return
      }
      completionHandler()
      return
    }
    guard response.notification.request.identifier == holySicBannerId else {
      let handled: Void? = previous?.userNotificationCenter?(
        center, didReceive: response, withCompletionHandler: completionHandler)
      if handled == nil { completionHandler() }
      return
    }
    var action = ""
    switch response.actionIdentifier {
    case UNNotificationDefaultActionIdentifier: action = "open"
    case "next": action = "next"
    case "like": action = "like"
    default: action = ""
    }
    if !action.isEmpty {
      let info = response.notification.request.content.userInfo
      let payload: [String: Any] = [
        "action": action,
        "trackId": (info["trackId"] as? String) ?? "",
        "at": Date().timeIntervalSince1970,
      ]
      holySicPendingBannerAction = payload
      NotificationCenter.default.post(name: holySicBannerAction, object: nil, userInfo: payload)
    }
    completionHandler()
  }
}

public class HolySicNotifyAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    HolySicBannerDelegate.shared.install()
    return true
  }
}

public class HolySicNotifyModule: Module {
  private var observer: NSObjectProtocol?
  private var djObserver: NSObjectProtocol?
  private var clearWork: DispatchWorkItem?
  private var artTask: URLSessionDataTask?
  private var seq = 0
  private var djWork = UIBackgroundTaskIdentifier.invalid
  private var djWorkGeneration = UUID()

  private func finishDjWork(_ generation: UUID) {
    guard djWorkGeneration == generation, djWork != .invalid else { return }
    let work = djWork
    djWork = .invalid
    UIApplication.shared.endBackgroundTask(work)
  }

  private static func statusName(_ s: UNAuthorizationStatus) -> String {
    switch s {
    case .notDetermined: return "notDetermined"
    case .denied: return "denied"
    case .authorized: return "granted"
    case .provisional: return "provisional"
    case .ephemeral: return "granted"
    @unknown default: return "granted"
    }
  }

  private static func settingsDict(_ s: UNNotificationSettings) -> [String: Any] {
    return [
      "status": statusName(s.authorizationStatus),
      // the user can allow notifications but turn banners off (Settings › Notifications)
      "banners": s.alertSetting == .enabled,
      "lockScreen": s.lockScreenSetting == .enabled,
    ]
  }

  /// the banner's two buttons, in the app's language
  private func setCategory(next: String, like: String) {
    // (iOS 15+, the build's minimum: SF Symbols on the buttons)
    let nextAction = UNNotificationAction(
      identifier: "next", title: next, options: [],
      icon: UNNotificationActionIcon(systemImageName: "forward.fill"))
    let likeAction = UNNotificationAction(
      identifier: "like", title: like, options: [],
      icon: UNNotificationActionIcon(systemImageName: "heart"))
    let cat = UNNotificationCategory(
      identifier: holySicBannerCategory, actions: [nextAction, likeAction], intentIdentifiers: [],
      options: [])
    UNUserNotificationCenter.current().setNotificationCategories([cat])
  }

  /// a cover as JPEG data no wider than 600 px (nil when it can't be read)
  private static func jpeg(_ data: Data) -> Data? {
    guard let img = UIImage(data: data) else { return nil }
    let maxSide: CGFloat = 600
    let w = img.size.width
    let h = img.size.height
    guard w > 0, h > 0 else { return nil }
    let k = min(1, maxSide / max(w, h))
    let size = CGSize(width: max(1, (w * k).rounded()), height: max(1, (h * k).rounded()))
    let fmt = UIGraphicsImageRendererFormat.default()
    fmt.scale = 1
    fmt.opaque = true
    let out = UIGraphicsImageRenderer(size: size, format: fmt).image { _ in
      img.draw(in: CGRect(origin: .zero, size: size))
    }
    return out.jpegData(compressionQuality: 0.85)
  }

  private static func attachment(_ data: Data?) -> UNNotificationAttachment? {
    guard let d = data, let j = jpeg(d) else { return nil }
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(
      "holysic-banner-\(UUID().uuidString).jpg")
    do {
      try j.write(to: url)
      // the system moves the file into its own store
      return try UNNotificationAttachment(identifier: "cover", url: url, options: nil)
    } catch {
      try? FileManager.default.removeItem(at: url)
      return nil
    }
  }

  private func loadArt(_ src: String, _ done: @escaping (Data?) -> Void) {
    if src.isEmpty {
      done(nil)
      return
    }
    if src.hasPrefix("file://") || src.hasPrefix("/") {
      let url = src.hasPrefix("/") ? URL(fileURLWithPath: src) : URL(string: src)
      DispatchQueue.global(qos: .userInitiated).async {
        done(url.flatMap { try? Data(contentsOf: $0) })
      }
      return
    }
    guard let url = URL(string: src), url.scheme == "http" || url.scheme == "https" else {
      done(nil)
      return
    }
    var req = URLRequest(url: url)
    req.timeoutInterval = 5
    let task = URLSession.shared.dataTask(with: req) { data, resp, _ in
      let okStatus = ((resp as? HTTPURLResponse)?.statusCode ?? 200) < 400
      done(okStatus ? data : nil)
    }
    artTask = task
    task.resume()
  }

  public func definition() -> ModuleDefinition {
    Name("HolySicNotify")

    Events("onBannerAction", "onDjReadyTap")

    OnCreate {
      DispatchQueue.main.async { HolySicBannerDelegate.shared.install() }
    }

    OnStartObserving("onDjReadyTap") {
      self.djObserver = NotificationCenter.default.addObserver(
        forName: djReadyTap, object: nil, queue: .main
      ) { [weak self] note in
        guard let info = note.userInfo as? [String: Any] else { return }
        self?.sendEvent("onDjReadyTap", info)
      }
    }

    OnStartObserving("onBannerAction") {
      self.observer = NotificationCenter.default.addObserver(
        forName: holySicBannerAction, object: nil, queue: .main
      ) { [weak self] note in
        guard let info = note.userInfo as? [String: Any] else { return }
        holySicPendingBannerAction = nil
        self?.sendEvent("onBannerAction", info)
      }
    }

    OnStopObserving("onBannerAction") {
      if let o = self.observer { NotificationCenter.default.removeObserver(o) }
      self.observer = nil
    }

    OnStopObserving("onDjReadyTap") {
      if let o = self.djObserver { NotificationCenter.default.removeObserver(o) }
      self.djObserver = nil
    }

    AsyncFunction("consumeDjReadyTap") { () -> [String: Any]? in
      let tap = pendingDjReadyTap
      pendingDjReadyTap = nil
      return tap
    }.runOnQueue(.main)

    /// a tap / button that arrived before JS listened (a tap that launched the app)
    Function("consumePending") { () -> [String: Any]? in
      let p = holySicPendingBannerAction
      holySicPendingBannerAction = nil
      return p
    }

    AsyncFunction("getPermission") { (promise: Promise) in
      UNUserNotificationCenter.current().getNotificationSettings { s in
        promise.resolve(Self.settingsDict(s))
      }
    }

    AsyncFunction("requestPermission") { (promise: Promise) in
      let center = UNUserNotificationCenter.current()
      center.requestAuthorization(options: [.alert]) { _, _ in
        center.getNotificationSettings { s in
          promise.resolve(Self.settingsDict(s))
        }
      }
    }

    AsyncFunction("syncDjReminders") { (entries: [[String: Any]], promise: Promise) in
      let center = UNUserNotificationCenter.current()
      Task {
        let settings = await center.notificationSettings()
        let allowed = [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
        let desired: [UNNotificationRequest] = allowed ? entries.prefix(14).compactMap { entry in
          guard let id = entry["id"] as? String, id.hasPrefix(djReminderPrefix), id.count < 150,
                let ms = entry["at"] as? Double, ms.isFinite,
                ms / 1000 > Date().timeIntervalSince1970 else { return nil }
          let vi = (entry["vi"] as? Bool) == true
          let content = UNMutableNotificationContent()
          content.title = "HolySic"
          content.body = vi ? "Đến kỳ Lịch DJ. Mở HolySic để kiểm tra." : "DJ schedule reminder. Open HolySic to check."
          content.threadIdentifier = "holysic.dj-reminder"
          content.interruptionLevel = .passive
          var calendar = Calendar(identifier: .gregorian)
          calendar.timeZone = TimeZone(secondsFromGMT: 0)!
          var date = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second],
                                             from: Date(timeIntervalSince1970: ceil(ms / 1000)))
          date.timeZone = calendar.timeZone
          let trigger = UNCalendarNotificationTrigger(dateMatching: date, repeats: false)
          return UNNotificationRequest(identifier: id, content: content, trigger: trigger)
        } : []
        let keep = Set(desired.map(\.identifier))
        let pending = await center.pendingNotificationRequests()
        let old = pending.filter { $0.identifier.hasPrefix(djReminderPrefix) }
        center.removePendingNotificationRequests(withIdentifiers: old.filter { !keep.contains($0.identifier) }.map(\.identifier))
        let delivered = await center.deliveredNotifications()
        // Keep a just-delivered reminder until its schedule is reconciled or its tap is handled.
        center.removeDeliveredNotifications(withIdentifiers: delivered.map { $0.request.identifier }
          .filter { $0.hasPrefix(djReminderPrefix) && !keep.contains($0) })
        var success = allowed || entries.isEmpty
        for item in desired where !old.contains(where: {
          $0.identifier == item.identifier && $0.content.body == item.content.body
        }) {
          do { try await center.add(item) }
          catch { success = false }
        }
        promise.resolve(success)
      }
    }

    AsyncFunction("beginDjWork") { () -> Bool in
      guard self.djWork == .invalid, UIApplication.shared.applicationState == .active else { return false }
      let generation = UUID()
      self.djWorkGeneration = generation
      self.djWork = UIApplication.shared.beginBackgroundTask(withName: "HolySic DJ draft") { [weak self] in
        self?.finishDjWork(generation)
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
        self?.finishDjWork(generation)
      }
      return self.djWork != .invalid
    }.runOnQueue(.main)

    AsyncFunction("isDjWorkActive") { () -> Bool in
      self.djWork != .invalid
    }.runOnQueue(.main)

    AsyncFunction("endDjWork") {
      self.finishDjWork(self.djWorkGeneration)
    }.runOnQueue(.main)

    AsyncFunction("syncDjReadyAlerts") { (keep: [String], fresh: [[String: Any]], promise: Promise) in
      let center = UNUserNotificationCenter.current()
      Task {
        let settings = await center.notificationSettings()
        let allowed = [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
        let retained = Set(allowed ? keep.filter { $0.hasPrefix(djReadyPrefix) } : [])
        let pending = await center.pendingNotificationRequests()
        let delivered = await center.deliveredNotifications()
        let seen = Set(pending.map(\.identifier) + delivered.map { $0.request.identifier })
        center.removePendingNotificationRequests(withIdentifiers: pending.map(\.identifier)
          .filter { $0.hasPrefix(djReadyPrefix) && !retained.contains($0) })
        center.removeDeliveredNotifications(withIdentifiers: delivered.map { $0.request.identifier }
          .filter { $0.hasPrefix(djReadyPrefix) && !retained.contains($0) })
        var success = allowed || fresh.isEmpty
        for item in fresh.prefix(7) {
          guard let id = item["id"] as? String, retained.contains(id), !seen.contains(id) else { continue }
          let canDeliver = await MainActor.run {
            self.djWork != .invalid && UIApplication.shared.applicationState == .background
          }
          if !canDeliver { break }
          let content = UNMutableNotificationContent()
          content.title = "HolySic"
          content.body = (item["vi"] as? Bool) == true ? "Đã có bản nháp mới." : "A new draft is ready."
          content.threadIdentifier = "holysic.dj-ready"
          content.interruptionLevel = .passive
          do { try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil)) }
          catch { success = false }
        }
        promise.resolve(success)
      }
    }

    /// { trackId, title, subtitle?, body?, artwork?, test?, clearAfter? (s, 0 = keep),
    ///   unlockedOnly?, nextLabel, likeLabel } → "shown" | "locked" | "superseded" | "denied" | error
    AsyncFunction("show") { (opts: [String: Any], promise: Promise) in
      self.seq += 1
      let my = self.seq
      self.artTask?.cancel()
      self.artTask = nil
      let title = (opts["title"] as? String) ?? ""
      let subtitle = (opts["subtitle"] as? String) ?? ""
      let body = (opts["body"] as? String) ?? ""
      let art = (opts["artwork"] as? String) ?? ""
      let trackId = (opts["trackId"] as? String) ?? ""
      let test = (opts["test"] as? Bool) ?? false
      let actionable = (opts["actionable"] as? Bool) ?? true
      let clearAfter = (opts["clearAfter"] as? Double) ?? 0
      let unlockedOnly = (opts["unlockedOnly"] as? Bool) ?? true
      self.setCategory(
        next: (opts["nextLabel"] as? String) ?? "Next",
        like: (opts["likeLabel"] as? String) ?? "Like")

      DispatchQueue.main.async {
        // locked: the Lock Screen already shows the song (Now Playing) — no extra notification
        if unlockedOnly && !test && !UIApplication.shared.isProtectedDataAvailable {
          promise.resolve("locked")
          return
        }
        UNUserNotificationCenter.current().getNotificationSettings { s in
          if s.authorizationStatus == .denied || s.authorizationStatus == .notDetermined {
            promise.resolve("denied")
            return
          }
          self.loadArt(art) { data in
            DispatchQueue.main.async {
              if my != self.seq {
                promise.resolve("superseded")
                return
              }
              let content = UNMutableNotificationContent()
              content.title = title
              if !subtitle.isEmpty { content.subtitle = subtitle }
              if !body.isEmpty { content.body = body }
              content.threadIdentifier = holySicBannerId
              if actionable && !test { content.categoryIdentifier = holySicBannerCategory }
              content.sound = nil
              content.userInfo = ["trackId": trackId, "test": test]
              content.targetContentIdentifier = trackId
              content.interruptionLevel = .active
              content.relevanceScore = 1
              if let a = Self.attachment(data) { content.attachments = [a] }
              let center = UNUserNotificationCenter.current()
              center.removeDeliveredNotifications(withIdentifiers: [holySicBannerId])
              let req = UNNotificationRequest(
                identifier: holySicBannerId, content: content, trigger: nil)
              center.add(req) { err in
                if let e = err {
                  promise.resolve("error: \(e.localizedDescription)")
                  return
                }
                DispatchQueue.main.async {
                  self.clearWork?.cancel()
                  self.clearWork = nil
                  if clearAfter > 0 {
                    let work = DispatchWorkItem {
                      UNUserNotificationCenter.current().removeDeliveredNotifications(
                        withIdentifiers: [holySicBannerId])
                    }
                    self.clearWork = work
                    DispatchQueue.main.asyncAfter(deadline: .now() + clearAfter, execute: work)
                  }
                }
                promise.resolve("shown")
              }
            }
          }
        }
      }
    }

    /// take the banner away (HolySic came to the front, the feature was turned off)
    Function("clear") {
      self.seq += 1
      self.artTask?.cancel()
      self.artTask = nil
      self.clearWork?.cancel()
      self.clearWork = nil
      let center = UNUserNotificationCenter.current()
      center.removeDeliveredNotifications(withIdentifiers: [holySicBannerId])
      center.removePendingNotificationRequests(withIdentifiers: [holySicBannerId])
    }

    /// iOS Settings › HolySic (to allow notifications after "Don't Allow")
    Function("openSettings") {
      DispatchQueue.main.async {
        if let url = URL(string: UIApplication.openSettingsURLString) {
          UIApplication.shared.open(url)
        }
      }
    }
  }
}
