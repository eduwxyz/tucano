import Foundation

/// Where a server's page may take the app. The window only ever shows that server: its own pages,
/// and the pages its agents serve (https://5173-ana.example.com for https://ana.example.com, see the
/// server's preview.ts). Web and mail links leave for Safari and Mail; anything else goes nowhere.
public enum Navigation: Equatable, Sendable {
    case stay // load it here
    case outside // hand it to the system (Safari, Mail)
    case refuse // nowhere

    public static func decide(_ url: URL, server origin: URL) -> Navigation {
        if sameOrigin(url, origin) || isPreview(url, of: origin) { return .stay }
        switch url.scheme?.lowercased() {
        case "https", "http", "mailto": return .outside
        default: return .refuse
        }
    }

    public static func sameOrigin(_ url: URL, _ origin: URL) -> Bool {
        guard let a = Pairing.origin(of: URLComponents(url: url, resolvingAgainstBaseURL: false) ?? URLComponents()) else { return false }
        return a == origin
    }

    /// One of the server's preview addresses: <port>-<its host>, over https.
    public static func isPreview(_ url: URL, of origin: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased(), let server = origin.host?.lowercased() else { return false }
        guard server.split(separator: ".").count >= 3 else { return false }
        guard host.hasSuffix("-" + server) else { return false }
        let port = host.dropLast(server.count + 1)
        return (2...5).contains(port.count) && port.allSatisfy(\.isASCII) && port.allSatisfy(\.isNumber)
    }
}
