// Add this file ONLY to an iOS UI Testing Bundle. It is outside all app
// and Expo pod source globs. Use an installed R77 test build, onboarded,
// with Vietnamese selected, the standard player and a saved queue.
// Enable the on-screen keyboard. The test never imports or deletes music.
import XCTest
import UIKit

final class HolySicViewportUITests: XCTestCase {
  @MainActor
  func testQueueWhileRotatingWithKeyboard() {
    continueAfterFailure = false
    let device = XCUIDevice.shared
    let original = device.orientation
    defer { device.orientation = original }
    device.orientation = .portrait
    let app = XCUIApplication(bundleIdentifier: "com.holysic.music")
    app.launch()
    func element(_ key: String) -> XCUIElement {
      app.descendants(matching: .any).matching(identifier: key).firstMatch
    }
    func press(_ key: String) {
      let item = element(key)
      XCTAssertTrue(item.waitForExistence(timeout: 12), key)
      XCTAssertTrue(item.isHittable, key)
      item.tap()
    }
    func capture(_ name: String) {
      let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
      shot.name = name
      shot.lifetime = .keepAlways
      add(shot)
    }
    let queue = element("hs-personal-deck-queue")
    if !queue.waitForExistence(timeout: 2) { press("mini-player-open") }
    press("hs-personal-deck-queue")
    press("Tìm trong hàng chờ")
    let field = element("Tìm bài trong hàng chờ")
    XCTAssertTrue(field.waitForExistence(timeout: 5))
    let keyboard = app.keyboards.firstMatch
    XCTAssertTrue(keyboard.waitForExistence(timeout: 8), "Enable the software keyboard")
    field.typeText("77")
    let done = element("queue-keyboard-done")
    let poses: [UIDeviceOrientation] = [.portrait, .landscapeLeft, .landscapeRight, .portrait]
    for (index, pose) in poses.enumerated() {
      device.orientation = pose
      XCTAssertTrue(done.waitForExistence(timeout: 8))
      XCTAssertTrue(keyboard.waitForExistence(timeout: 8))
      XCTAssertTrue(done.isHittable && field.isHittable)
      XCTAssertEqual(field.value as? String, "77")
      XCTAssertGreaterThanOrEqual(done.frame.width, 44)
      XCTAssertGreaterThanOrEqual(done.frame.height, 44)
      XCTAssertLessThanOrEqual(max(done.frame.maxY,field.frame.maxY), keyboard.frame.minY + 1)
      XCTAssertEqual(app.frame.width > app.frame.height, pose.isLandscape)
      capture("queue-keyboard-\(index)")
    }
    done.tap()
    XCTAssertTrue(keyboard.waitForNonExistence(timeout: 6))
    XCTAssertEqual(field.value as? String, "77")
    XCTAssertTrue(queue.waitForExistence(timeout: 5))
    XCTAssertTrue(queue.isHittable)
    capture("queue-restored")
  }
}
