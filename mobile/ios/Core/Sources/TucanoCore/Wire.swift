import Foundation

/// The server's event stream (src/server: GET /events), line by line, into whole events.
public struct SSEParser: Sendable {
    private var event = ""
    private var data: [String] = []
    public init() {}

    /// A line without its newline. Returns an event when a blank line ends one.
    public mutating func feed(_ line: String) -> (event: String, data: String)? {
        if line.isEmpty {
            defer { event = ""; data = [] }
            guard !data.isEmpty || !event.isEmpty else { return nil }
            return (event.isEmpty ? "message" : event, data.joined(separator: "\n"))
        }
        if line.hasPrefix(":") { return nil } // a comment
        let (field, value) = line.firstIndex(of: ":").map { (String(line[..<$0]), String(line[line.index(after: $0)...]).replacingOccurrences(of: #"^ "#, with: "", options: .regularExpression)) } ?? (line, "")
        if field == "event" { event = value } else if field == "data" { data.append(value) }
        return nil
    }
}

/// What comes down the stream.
public enum Incoming: Sendable {
    case hello(client: String) // the connection's id, for the requests that go up
    case ping // the server is still there (every 25 s)
    case response(id: Int, result: JSON?, error: String?)
    case event(Event)
    case notify(title: String, body: String, conversationId: String?)
    case down // the line didn't open, or broke: the link tries again by itself (Link.run)
    /// A snapshot's answer passed, in the stream's order: what came before it is in the snapshot,
    /// what comes after isn't. Made by Link, never sent by the server.
    case synced

    public static func parse(event: String, data: String) -> Incoming? {
        switch event {
        case "hello": return .hello(client: data.trimmingCharacters(in: .whitespaces))
        case "ping": return .ping
        default: break
        }
        guard let raw = data.data(using: .utf8), case .object(let o)? = try? JSONDecoder().decode(JSON.self, from: raw) else { return nil }
        if case .object(let n)? = o["notify"] {
            return .notify(title: n["title"]?.plain ?? "", body: n["body"]?.plain ?? "", conversationId: n["conversationId"]?.plain)
        }
        if case .object? = o["event"], let e = Event.decode(o["event"]!) { return .event(e) }
        if case .number(let id)? = o["id"] {
            if case .string(let error)? = o["error"] { return .response(id: Int(id), result: nil, error: error) }
            return .response(id: Int(id), result: o["result"], error: nil)
        }
        return nil
    }
}

/// The core's events the app follows (src/shared/rpc.ts CoreEvent); the rest come as .other.
public enum Event: Sendable {
    case message(Message)
    case delta(id: String, text: String) // appended to a reply while it's being written
    case agent(Agent)
    case conversation(Conversation)
    case conversationRemoved(String)
    case messagesRemoved([String])
    case approval(Approval)
    case routine(Routine)
    case routineRemoved(String)
    case memory(Memory)
    case memoryRemoved(String)
    case connector(Connector)
    case connectorRemoved(String)
    case skill(Skill)
    case artifact(Artifact)
    case computer(ComputerInfo)
    case browser(BrowserView)
    case skillRemoved(String)
    case settings(Settings)
    case wiki
    case people([Person], former: [Person]) // someone joined, left or changed their name
    case inbox(Inbox) // what waits on this person changed
    case asks([Ask]) // the work handed down the tree, as this person sees it now
    case other(String)

    static func decode(_ json: JSON) -> Event? {
        guard case .object(let o) = json, case .string(let type)? = o["type"] else { return nil }
        func field<T: Decodable>(_ name: String, _ t: T.Type) -> T? { o[name].flatMap { try? $0.decode(t) } }
        switch type {
        case "message": return field("message", Message.self).map(Event.message)
        case "delta": return .delta(id: o["id"]?.plain ?? "", text: o["text"]?.plain ?? "")
        case "agent": return field("agent", Agent.self).map(Event.agent)
        case "conversation": return field("conversation", Conversation.self).map(Event.conversation)
        case "conversation_removed": return .conversationRemoved(o["id"]?.plain ?? "")
        case "messages_removed": return .messagesRemoved(field("ids", [String].self) ?? [])
        case "approval": return field("approval", Approval.self).map(Event.approval)
        case "routine": return field("routine", Routine.self).map(Event.routine)
        case "routine_removed": return .routineRemoved(o["id"]?.plain ?? "")
        case "memory": return field("memory", Memory.self).map(Event.memory)
        case "memory_removed": return .memoryRemoved(o["id"]?.plain ?? "")
        case "connector": return field("connector", Connector.self).map(Event.connector)
        case "connector_removed": return .connectorRemoved(o["id"]?.plain ?? "")
        case "skill": return field("skill", Skill.self).map(Event.skill)
        case "artifact": return field("artifact", Artifact.self).map(Event.artifact)
        case "computer": return field("computer", ComputerInfo.self).map(Event.computer)
        case "browser": return field("view", BrowserView.self).map(Event.browser)
        case "skill_removed": return .skillRemoved(o["id"]?.plain ?? "")
        case "settings": return field("settings", Settings.self).map(Event.settings)
        case "wiki": return .wiki
        case "people": return .people(field("people", [Person].self) ?? [], former: field("former", [Person].self) ?? [])
        case "inbox": return .inbox(field("inbox", Inbox.self) ?? Inbox())
        case "delegations": return .asks(field("delegations", [Ask].self) ?? [])
        default: return .other(type)
        }
    }
}

extension JSON {
    /// This value as one of the app's types.
    public func decode<T: Decodable>(_ type: T.Type) throws -> T {
        try JSONDecoder().decode(T.self, from: JSONEncoder().encode(self))
    }
}

/// A request going up (POST /rpc?c=<client>): { id, method, params }.
public struct Request: Encodable, Sendable {
    public let id: Int
    public let method: String
    public let params: JSON?
    public init(id: Int, method: String, params: JSON?) { self.id = id; self.method = method; self.params = params }
}
