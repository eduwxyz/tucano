import Foundation

/// What was decided about a connector's views: shown or not, and the domains seen when saying yes.
public struct ConnectorViews: Decodable, Hashable, Sendable {
    public var on: Bool
    public var domains: [String]
    enum K: String, CodingKey { case on, domains }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        on = c.value(.on, false)
        domains = c.value(.domains, [])
    }
}

/// An interactive page a connector's tool has for its result (MCP Apps), under a reply. The server says
/// whether to ask first or to show it; one that isn't to be shown never gets here (src/core/connector-views.ts).
public struct ConnectorView: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public let connectorId: String
    public let name: String // the connector's
    public let domains: [String] // where the page loads code or data from
    public let asking: Bool // nobody allowed this connector's views yet, or this one reaches somewhere new

    enum K: String, CodingKey { case id, connectorId, name, domains, state }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        connectorId = c.value(.connectorId, "")
        name = c.value(.name, "")
        domains = c.value(.domains, [])
        asking = c.value(.state, "ask") != "on"
    }

    /// One question per connector, however many views the reply has: on the last one, the newest.
    public static func cards(_ all: [ConnectorView]) -> [ConnectorView] {
        all.enumerated().filter { i, v in !v.asking || !all[(i + 1)...].contains { $0.asking && $0.connectorId == v.connectorId } }.map(\.element)
    }

    /// The server's own page with only this view on it. It holds the connector's page apart from Tucano and
    /// asks before anything is changed: this app only opens it, signed in, as any page of the server's.
    public func page(on origin: URL) -> URL? {
        var c = URLComponents(url: origin, resolvingAgainstBaseURL: false)
        c?.path = "/"
        c?.queryItems = [URLQueryItem(name: "view", value: id)]
        return c?.url
    }
}
