import Foundation

public struct WaitingDocument: Decodable, Hashable, Identifiable, Sendable {
    public struct Document: Decodable, Hashable, Sendable {
        public let id: String
        public let name: String
        public let summary: String?
        public let version: Int
        public let updatedAt: Double?
        public let updatedBy: String?
    }
    public let doc: Document
    public let folderPath: [String]?
    public var id: String { doc.id }
    public var updatedAt: Double { doc.updatedAt ?? 0 }
}

public struct MessageHit: Decodable, Identifiable, Sendable {
    public let messageId: String
    public let conversationId: String
    public let threadId: String?
    public let snippet: String
    public let author: String
    public let at: Double
    public let location: String
    public var id: String { messageId }
    enum CodingKeys: String, CodingKey { case messageId, conversationId, threadId, snippet, author, at, location = "where" }
}

public enum RequestTarget: Equatable, Sendable {
    case agent(String), channel(String), invalid(String), assistant

    public static func resolve(_ text: String, selected: String?, team: [Agent], channels: [Conversation]) -> Self {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("@") {
            let handle = String(trimmed.dropFirst().prefix { !$0.isWhitespace && !",:;!?".contains($0) }).lowercased()
            let matches = team.filter { $0.handle.lowercased() == handle || $0.name.lowercased() == handle }
            guard !handle.isEmpty, matches.count == 1 else { return .invalid(handle) }
            return .agent(matches[0].id)
        }
        if let selected {
            if let a = team.first(where: { "@" + $0.id == selected }) { return .agent(a.id) }
            if let c = channels.first(where: { "#" + $0.id == selected }) { return .channel(c.id) }
            return .invalid(selected)
        }
        if team.count == 1 { return .agent(team[0].id) }
        if let c = channels.first(where: { ["geral","general"].contains($0.name.lowercased()) }) ?? channels.first { return .channel(c.id) }
        return team.first.map { .agent($0.id) } ?? .assistant
    }
}
