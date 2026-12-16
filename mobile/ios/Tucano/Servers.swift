import Foundation
import Observation
import Security
import UIKit
import TucanoCore

/// A Tucano this phone is paired with. Its token is in the Keychain, never here.
struct Server: Identifiable, Codable, Hashable, Sendable {
    let id: UUID
    let origin: URL
    var pin: String? = nil // a computer at home: its certificate's fingerprint (Pin)
    var name: String { Pairing.name(of: origin) }
}

/// The servers, kept on this phone: the list in UserDefaults, each token in the Keychain
/// (this device only, after the first unlock), so a backup or another device doesn't carry it.
@MainActor @Observable
final class Servers {
    private(set) var list: [Server] = []
    private let defaults: UserDefaults
    private static let listKey = "servers"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let data = defaults.data(forKey: Self.listKey), let saved = try? JSONDecoder().decode([Server].self, from: data) {
            list = saved.filter { Keychain.token(for: $0.id) != nil }
        }
    }

    /// A pairing: a new server, or a new key for one already here. A one-time code is traded at the
    /// server first for this phone's own key. Returns the server.
    @discardableResult
    func add(_ pairing: Pairing) async throws -> Server {
        guard pairing.invite == nil else { throw Pairing.RedeemError.said(String(localized: "Esse é um convite: entre com o seu nome.")) } // InviteSheet
        let key: String
        if let code = pairing.code {
            key = try await redeem(code, pairing)
        } else {
            key = pairing.token ?? ""
        }
        return keep(origin: pairing.origin, key: key, pin: pairing.pin)
    }

    /// The code traded. A computer at home is tried again for a while: the first request on this
    /// phone is what makes iOS ask about the local network, and it fails while the question is up.
    /// Still nothing after that: it says what it most likely is (another Wi-Fi, the access refused).
    private func redeem(_ code: String, _ pairing: Pairing) async throws -> String {
        let until = Date().addingTimeInterval(pairing.pin == nil ? 0 : 20)
        while true {
            do {
                return try await Pairing.redeem(origin: pairing.origin, code: code, name: UIDevice.current.name, pin: pairing.pin)
            } catch Pairing.RedeemError.unreachable where pairing.pin != nil {
                if Date() > until { throw HomeUnreachable() }
                try await Task.sleep(nanoseconds: 1_500_000_000)
            }
        }
    }

    /// A key for a server (a new one, or a new key for one already here), kept. Returns the server.
    /// A computer at home is known by its certificate too: when its address changed (the router
    /// gave it another), the QR read again updates the one here instead of adding a second.
    @discardableResult
    func keep(origin: URL, key: String, pin: String? = nil) -> Server {
        let known = list.first { $0.origin == origin } ?? pin.flatMap { pin in list.first { $0.pin == pin } }
        let server = Server(id: known?.id ?? UUID(), origin: origin, pin: pin)
        if let known, token(for: known) != key { Offline.erase(known.id) }
        Keychain.setToken(key, for: server.id)
        list.removeAll { $0.id == server.id }
        list.append(server)
        save()
        return server
    }

    func token(for server: Server) -> String? { Keychain.token(for: server.id) }

    /// Forgetting one: its token, and the cookies and storage of its page (WebView.forget).
    func forget(_ server: Server) {
        Offline.erase(server.id)
        Keychain.deleteToken(for: server.id)
        list.removeAll { $0.id == server.id }
        save()
    }

    private func save() {
        defaults.set(try? JSONEncoder().encode(list), forKey: Self.listKey)
    }
}

enum Keychain {
    private static let service = "sh.tucano.ios.server-token"

    static func setToken(_ token: String, for id: UUID) {
        deleteToken(for: id)
        let item: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: id.uuidString,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: Data(token.utf8),
        ]
        SecItemAdd(item as CFDictionary, nil)
    }

    static func token(for id: UUID) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: id.uuidString,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func deleteToken(for id: UUID) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: id.uuidString]
        SecItemDelete(query as CFDictionary)
    }
}

/// A computer at home that didn't answer the pairing, even after the local network question.
struct HomeUnreachable: LocalizedError {
    var errorDescription: String? {
        String(localized: "Não achei seu computador. Deixe o iPhone no mesmo Wi-Fi, com o Tucano aberto no computador. Se o iPhone perguntou sobre a rede local e você não permitiu, ligue em Ajustes › Tucano › Rede local e leia o QR de novo.")
    }
}

extension Pairing.RedeemError {
    /// What the person reads when the code didn't work.
    var words: String {
        switch self {
        case .refused: String(localized: "Esse código já foi usado ou passou do prazo. Gere outro no seu Tucano e tente de novo.") + "\n\n" + Help.whereToConnect
        case .unreachable: String(localized: "Não consegui falar com o seu Tucano. Confira a internet e tente de novo.")
        case .said(let why): why
        }
    }
}
