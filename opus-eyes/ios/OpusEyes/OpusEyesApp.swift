import Security
import SwiftUI

@main
struct OpusEyesApp: App {
    var body: some Scene { WindowGroup { Screen() } }
}

/// The app password sits in the Keychain, not in the settings file
enum Secret {
    private static let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "opus-eyes", kSecAttrAccount as String: "token"]

    static var token: String {
        get {
            var q = base; q[kSecReturnData as String] = true
            var out: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return "" }
            return String(decoding: d, as: UTF8.self)
        }
        set {
            SecItemDelete(base as CFDictionary)
            guard !newValue.isEmpty else { return }
            var q = base; q[kSecValueData as String] = Data(newValue.utf8)
            SecItemAdd(q as CFDictionary, nil)
        }
    }
}
