// UI Testing Bundle only. Prepare an onboarded Vietnamese R78 installation
// with the Flagship player, lyric preview and a local recording in the queue.
// Choose a recording with timed lyrics, no artwork and no active sleep timer.
// This test leaves playback position alone and saves device screenshots.
import XCTest
import UIKit

final class HolySicListeningUITests: XCTestCase {
  @MainActor
  func testPassageAccessAndRailAfterRotation() {
    continueAfterFailure = false
    let device = XCUIDevice.shared
    let original = device.orientation
    defer { device.orientation = original }
    device.orientation = .portrait
    let app = XCUIApplication(bundleIdentifier: "com.holysic.music")
    app.launch()
    func item(_ key: String) -> XCUIElement {
      app.descendants(matching: .any).matching(identifier: key).firstMatch
    }
    func capture(_ title: String) {
      let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      attachment.name = title
      attachment.lifetime = .keepAlways
      add(attachment)
    }
    let finder = item("passage-open")
    if !finder.waitForExistence(timeout: 2) {
      let open = item("mini-player-open")
      XCTAssertTrue(open.waitForExistence(timeout: 12))
      open.tap()
    }
    let slider = item("Tiến độ bài hát")
    let poses: [UIDeviceOrientation] = [.portrait, .landscapeRight, .landscapeLeft, .portrait]
    for (i, pose) in poses.enumerated() {
      device.orientation = pose
      XCTAssertTrue(finder.waitForExistence(timeout: 8))
      XCTAssertTrue(slider.waitForExistence(timeout: 8))
      XCTAssertEqual(app.frame.width > app.frame.height, pose.isLandscape)
      for target in [slider, finder] {
        XCTAssertTrue(target.isHittable)
        XCTAssertTrue(app.frame.insetBy(dx: -1, dy: -1).contains(target.frame))
        XCTAssertGreaterThanOrEqual(min(target.frame.width, target.frame.height), 43.5)
      }
      capture("listening-\(i)")
    }
    finder.tap()
    XCTAssertTrue(item("lyrics-find-input").waitForExistence(timeout: 8))
    capture("find-passage")
  }
}
