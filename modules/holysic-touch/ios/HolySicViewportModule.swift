import ExpoModulesCore
import UIKit

// Measure the presenting view, not UIScreen. A sheet, a rotated player and
// the app behind it can all occupy different rectangles in the same window.
public class HolySicViewportModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HolySicViewport")
    View(HolySicViewportView.self) {
      Events("onViewport")
    }
  }
}

public final class HolySicViewportView: ExpoView {
  let onViewport = EventDispatcher()
  private var last: [String: CGFloat] = [:]
  private var queued = false

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    accessibilityElementsHidden = true
    // An invisible, constrained subview makes Auto Layout invalidate this
    // probe as the docked keyboard moves. Leave floating iPad keyboards free.
    let marker = UIView()
    marker.translatesAutoresizingMaskIntoConstraints = false
    addSubview(marker)
    let guide = keyboardLayoutGuide
    guide.followsUndockedKeyboard = false
    NSLayoutConstraint.activate([
      marker.topAnchor.constraint(equalTo: guide.topAnchor),
      marker.leadingAnchor.constraint(equalTo: leadingAnchor),
      marker.widthAnchor.constraint(equalToConstant: 0),
      marker.heightAnchor.constraint(equalToConstant: 0)
    ])
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    last = [:]
    requestMeasurement()
  }

  public override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    requestMeasurement()
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    requestMeasurement()
  }

  private func requestMeasurement() {
    guard window != nil, !queued else { return }
    queued = true
    // Avoid a synchronous Fabric update from UIKit's layout pass.
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.queued = false
      guard self.window != nil, self.bounds.width > 0, self.bounds.height > 0 else { return }
      let safe = self.safeAreaInsets
      let keyboard = self.keyboardLayoutGuide.layoutFrame.intersection(self.bounds)
      let depth = keyboard.isNull || keyboard.maxY < self.bounds.maxY - 1
        ? 0 : self.bounds.maxY - keyboard.minY
      let current: [String: CGFloat] = [
        "width": self.bounds.width, "height": self.bounds.height,
        "top": safe.top, "left": safe.left, "right": safe.right,
        "bottom": safe.bottom, "keyboard": depth > safe.bottom + 1 ? depth : 0
      ]
      if self.last == current { return }
      self.last = current
      self.onViewport(current)
    }
  }
}
