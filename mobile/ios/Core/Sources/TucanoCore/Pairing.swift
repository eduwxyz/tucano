import Foundation

/// A Tucano on a server, as a link gives it: where it is, and how to sign in there.
///
///     tucano://connect?url=https://ana.example.com&code=…    (a one-time code: Settings › Phone, `server.js pair`)
///     tucano://connect?url=https://ana.example.com&token=…   (the server's own token)
///     https://ana.example.com/?code=… or ?token=…             (the links that sign a browser in)
///     https://ana.example.com/?invite=…                       (an invite: someone new joins with their name)
///
/// A code is good once, for minutes: the app trades it at the server (`redeem`) for a key of this
/// phone's own, which is what it keeps. The server lists its devices and can take any one off.
public struct Pairing: Equatable, Sendable {
    public let origin: URL // https://ana.example.com, nothing after it
    public let token: String? // a key to keep as is
    public let code: String? // a one-time code, to trade for a key
    public let pin: String? // a computer at home: its certificate's fingerprint (Pin)
    public let invite: String? // an invite's code, to trade with a name for a key of one's own (join)

    public init(origin: URL, token: String, pin: String? = nil) {
        self.origin = origin
        self.token = token
        self.code = nil
        self.pin = pin
        self.invite = nil
    }

    public init(origin: URL, code: String, pin: String? = nil) {
        self.origin = origin
        self.token = nil
        self.code = code
        self.pin = pin
        self.invite = nil
    }

    public init(origin: URL, invite: String) {
        self.origin = origin
        self.token = nil
        self.code = nil
        self.pin = nil
        self.invite = invite
    }

    /// What the person sees for it: the address, without the scheme.
    public var name: String { Self.name(of: origin) }

    public static func name(of origin: URL) -> String {
        origin.absoluteString.replacingOccurrences(of: #"^https?://"#, with: "", options: .regularExpression)
    }

    /// A link from anywhere (a QR code, a message, a web page that asks the system to open
    /// tucano://) is read strictly, as the desktop app does (src/shared/servers.ts): https only, or
    /// http on this device's loopback (a server under test); no user or password in the address; a
    /// token of the shape the server makes. Anything else is not a pairing.
    ///
    /// Pasted text may be a whole message ("Seu link: https://…", `<…>`, a "." after it): the first
    /// link in it that is a pairing counts, the same rules applied.
    public static func parse(_ text: String) -> Pairing? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return parseLink(text) ?? links(in: text).lazy.compactMap(parseLink).first
    }

    /// The tucano:// and http(s):// links in a text, without the punctuation that closes a sentence
    /// or wraps a link ("(…)", "<…>", "“…”").
    static func links(in text: String) -> [String] {
        var found: [String] = []
        var rest = text.startIndex..<text.endIndex
        while let r = text.range(of: #"(?i)\b(tucano|https?)://[^\s<>"'“”‘’«»]+"#, options: .regularExpression, range: rest) {
            var link = Substring(text[r])
            while let last = link.last, ".,;:!?)]}*".contains(last) { link = link.dropLast() }
            found.append(String(link))
            rest = r.upperBound..<text.endIndex
        }
        return found
    }

    private static func parseLink(_ text: String) -> Pairing? {
        guard let link = URLComponents(string: text) else { return nil }
        let query = Dictionary((link.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { first, _ in first })
        let token = query["token"], code = query["code"]
        // An invite: the page someone was sent (…/?invite=<code>), on the server's own address.
        if let invite = query["invite"], token == nil, code == nil, link.scheme?.lowercased() == "https" || link.scheme?.lowercased() == "http" {
            guard invite.range(of: #"^[A-Za-z0-9_-]{16,200}$"#, options: .regularExpression) != nil, link.path.isEmpty || link.path == "/" else { return nil }
            return origin(of: link).map { Pairing(origin: $0, invite: invite) }
        }
        if let token, token.range(of: #"^[A-Za-z0-9_-]{16,256}$"#, options: .regularExpression) == nil { return nil }
        if let code, code.range(of: #"^[A-Za-z0-9_-]{16,64}$"#, options: .regularExpression) == nil { return nil }
        guard (token == nil) != (code == nil) else { return nil } // one or the other
        let pin = query["fp"]
        if let pin, pin.range(of: #"^[A-Za-z0-9_-]{43}$"#, options: .regularExpression) == nil { return nil }
        let make = { (o: URL) in token.map { Pairing(origin: o, token: $0, pin: pin) } ?? Pairing(origin: o, code: code!, pin: pin) }
        switch link.scheme?.lowercased() {
        case "tucano":
            guard link.host?.lowercased() == "connect", let server = query["url"].flatMap({ URLComponents(string: $0) }) else { return nil }
            return origin(of: server).map(make)
        case "https", "http":
            // The browser's link: on the server's own address, at its root.
            guard link.path.isEmpty || link.path == "/" else { return nil }
            return origin(of: link).map(make)
        default:
            return nil
        }
    }

    /// scheme://host[:port], lowercased, without a default port, or nil when it isn't a place this app may go.
    static func origin(of c: URLComponents) -> URL? {
        guard let scheme = c.scheme?.lowercased(), let host = c.host?.lowercased(), !host.isEmpty else { return nil }
        guard c.user == nil, c.password == nil else { return nil }
        let loopback = host == "127.0.0.1" || host == "localhost"
        guard scheme == "https" || (scheme == "http" && loopback) else { return nil }
        var o = URLComponents()
        o.scheme = scheme
        o.host = host
        if let port = c.port, !(scheme == "https" && port == 443), !(scheme == "http" && port == 80) { o.port = port }
        return o.url
    }

    public enum RedeemError: Error, Equatable {
        case refused // the code was used, is late, or never was
        case unreachable // no answer the app could read
        case said(String) // the server's own words (an invite: "that name is taken")
    }

    /// A key the server made for this phone: a person's (p_…), or a device's from an older pairing (d_…).
    static func isKey(_ key: String) -> Bool { key.range(of: #"^[pd]_[A-Za-z0-9_-]{20,}$"#, options: .regularExpression) != nil }

    /// Whose Tucano an invite is for, and the name already filled in (someone invited back).
    public static func inviteInfo(origin: URL, invite: String, session: URLSession? = nil) async -> (owner: String, name: String?)? {
        let session = session ?? URLSession(configuration: .ephemeral)
        var c = URLComponents(url: origin, resolvingAgainstBaseURL: false)!
        c.path = "/"
        c.queryItems = [URLQueryItem(name: "invite", value: invite)]
        var req = URLRequest(url: c.url!)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.timeoutInterval = 15
        guard let (data, response) = try? await session.data(for: req), (response as? HTTPURLResponse)?.statusCode == 200,
              let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        return ((o["owner"] as? String) ?? "", (o["name"] as? String).flatMap { $0.isEmpty ? nil : $0 })
    }

    /// The invite and a name, traded at the server for a key of this person's own (POST /join, as JSON).
    public static func join(origin: URL, invite: String, name: String, session: URLSession? = nil) async throws -> String {
        let session = session ?? URLSession(configuration: .ephemeral)
        var req = URLRequest(url: origin.appendingPathComponent("join"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["code": invite, "name": name])
        req.timeoutInterval = 20
        let (data, response): (Data, URLResponse)
        do { (data, response) = try await session.data(for: req) } catch { throw RedeemError.unreachable }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        if status == 200, let key = o?["key"] as? String, isKey(key) { return key }
        if let why = o?["error"] as? String, !why.isEmpty { throw RedeemError.said(why) }
        if status == 429 { throw RedeemError.said(String(localized: "Tentativas demais. Espere uns minutos e tente de novo.", bundle: .main)) }
        throw status == 400 || status == 410 ? RedeemError.refused : RedeemError.unreachable
    }

    /// The one-time code, traded at the server for this phone's own key (POST /pair).
    public static func redeem(origin: URL, code: String, name: String, platform: String = "ios", pin: String? = nil, session: URLSession? = nil) async throws -> String {
        let session = session ?? URLSession(configuration: .ephemeral, delegate: Pinned(pin), delegateQueue: nil)
        var req = URLRequest(url: origin.appendingPathComponent("pair"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["code": code, "name": name, "platform": platform])
        req.timeoutInterval = 20
        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            throw RedeemError.unreachable
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 || status == 410 { throw RedeemError.refused }
        // Too many wrong or late codes from here: the server stops answering them for ten minutes.
        if status == 429 { throw RedeemError.said(String(localized: "Tentativas demais. Espere uns minutos e tente de novo.", bundle: .main)) }
        guard status == 200,
              let key = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["key"] as? String,
              isKey(key)
        else { throw RedeemError.unreachable }
        return key
    }
}
