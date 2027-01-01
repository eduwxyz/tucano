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

    /// A domain someone registers as it is (example.com, example.com.br): nothing beside it is its own, so
    /// 5173-example.com may be anyone's. Under a domain of one's own (ana.example.com), what is beside it isn't.
    private static func registrable(_ host: String) -> Bool {
        let parts = host.split(separator: ".")
        let second: Set<Substring> = ["com", "net", "org", "gov", "edu", "co", "ac", "app", "dev", "eco", "blog"]
        return parts.count < 3 || (parts.count == 3 && parts[2].count == 2 && second.contains(parts[1]))
    }

    /// One of the server's preview addresses: <port>-<its host>, over https.
    public static func isPreview(_ url: URL, of origin: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased(), let server = origin.host?.lowercased() else { return false }
        guard !registrable(server) else { return false }
        guard host.hasSuffix("-" + server) else { return false }
        let port = host.dropLast(server.count + 1)
        return (2...5).contains(port.count) && port.allSatisfy(\.isASCII) && port.allSatisfy(\.isNumber)
    }
}
