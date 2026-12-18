import ExpoModulesCore
import Foundation
import UIKit
#if DEBUG && targetEnvironment(simulator)
import Security
#endif

public class JuguangDebugLogModule: Module {
  private var shield: PlaybackShield?
  public func definition() -> ModuleDefinition {
    Name("JuguangDebugLog")
#if DEBUG && targetEnvironment(simulator)
    OnCreate {
      if ProcessInfo.processInfo.arguments.contains("--check-juguang-keychain") {
        Self.checkKeychain()
      }
    }
#endif
    Events("playbackCapture")
    AsyncFunction("protectPlayback") { (active: Bool) throws -> Bool in
      self.shield?.removeFromSuperview()
      self.shield = nil
      if !active { return false }
      guard let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
        .flatMap({ $0.windows }).first(where: { $0.isKeyWindow }) else {
        throw NSError(domain: "JuguangPlayback", code: 1)
      }
      let shield = PlaybackShield(frame: window.bounds)
      self.shield = shield
      window.addSubview(shield)
      shield.changed = { [weak self] value in
        self?.sendEvent("playbackCapture", ["captured": value])
      }
      shield.update()
      return shield.captured
    }.runOnQueue(.main)
    OnDestroy { [weak self] in
      let view = self?.shield
      DispatchQueue.main.async { view?.removeFromSuperview() }
    }
#if DEBUG
    Constants(["isDebugBuild": true])
#else
    Constants(["isDebugBuild": false])
#endif
    Function("write") { (level: String, message: String) in
#if DEBUG
      // stderr reaches the attached Xcode process console without OSLog info filters.
      let lines = message.components(separatedBy: "\n")
        .map { "[JuguangRN][\(level)] \($0)\n" }
        .joined()
      try? FileHandle.standardError.write(contentsOf: Data(lines.utf8))
      return
#endif
    }
  }

#if DEBUG && targetEnvironment(simulator)
  // Use the running app's default access group, never the user's session record.
  private static func checkKeychain() {
    let query: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword, kSecAttrService: "juguang.simulator.check",
      kSecAttrAccount: UUID().uuidString
    ]
    var record = query
    record[kSecValueData] = Data([1])
    record[kSecAttrAccessible] = kSecAttrAccessibleWhenUnlocked
    let add = SecItemAdd(record as CFDictionary, nil)
    let update = SecItemUpdate(query as CFDictionary, [kSecValueData: Data([2])] as CFDictionary)
    var read = query
    read[kSecReturnData] = true
    var result: CFTypeRef?
    let get = SecItemCopyMatching(read as CFDictionary, &result)
    let remove = SecItemDelete(query as CFDictionary)
    let matched = (result as? Data) == Data([2])
    NSLog("[JuguangKeychain] add=%d update=%d read=%d delete=%d matched=%d",
          add, update, get, remove, matched ? 1 : 0)
  }
#endif
}

// The mask is updated on the main thread before the RN player is torn down.
// A scene snapshot is also obscured when switching apps.
private final class PlaybackShield: UIView {
  var changed: ((Bool) -> Void)?
  private(set) var captured = false
  private var inactive = false
  override init(frame: CGRect) {
    super.init(frame: frame)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    isUserInteractionEnabled = false
    backgroundColor = .black
    isHidden = true
    let label = UILabel(frame: bounds)
    label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    label.text = "已暂停播放，请关闭录屏或镜像"
    label.textAlignment = .center
    label.textColor = .white
    addSubview(label)
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(suspend), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(resume), name: UIApplication.didBecomeActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(update), name: UIScreen.capturedDidChangeNotification, object: nil)
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitSceneCaptureState.self]) { (view: PlaybackShield, _: UITraitCollection) in view.update() }
    }
  }
  required init?(coder: NSCoder) { fatalError("No storyboard") }
  @objc private func suspend() { inactive = true; update() }
  @objc private func resume() { inactive = false; update() }
  @objc func update() {
    guard let window else { return }
    var recording = window.screen.isCaptured
    if #available(iOS 17.0, *) {
      recording = recording || window.traitCollection.sceneCaptureState == .active
    }
    isHidden = !recording && !inactive
    if !isHidden { window.bringSubviewToFront(self) }
    if captured != recording { captured = recording; changed?(recording) }
  }
}
