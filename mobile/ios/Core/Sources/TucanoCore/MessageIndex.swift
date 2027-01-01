/// Keep ids, not copies of the text: streaming updates replace a message in one place.
public struct MessageIndex {
    private struct Group {
        var ids: [String] = []
        var latest: String?
        var at = -Double.infinity

        mutating func append(_ m: Message) {
            ids.append(m.id)
            if m.at > at { latest = m.id; at = m.at }
        }
    }

    public private(set) var messages: [String: Message]
    private var conversations: [String: Group] = [:]
    private var threads: [String: Group] = [:]
    private var jobs: [String: Set<String>] = [:] // the replies of each piece of work, wherever they are
    private var active: Set<String> = []

    public init(_ messages: [String: Message] = [:]) {
        self.messages = messages
        for m in messages.values { append(m) }
    }

    private mutating func append(_ m: Message) {
        conversations[m.conversationId, default: Group()].append(m)
        if let root = m.threadId { threads[root, default: Group()].append(m) }
        if let job = m.run?.job { jobs[job, default: []].insert(m.id) }
        if m.run?.isWorking == true { active.insert(m.id) }
    }

    public mutating func put(_ incoming: Message) {
        let m = incoming.keepingDecisions(from: messages[incoming.id])
        guard let old = messages.updateValue(m, forKey: m.id) else { append(m); return }
        // A correction can move a reply or change which message is newest.
        if old.conversationId != m.conversationId || old.threadId != m.threadId || old.at != m.at || old.run?.job != m.run?.job {
            self = MessageIndex(messages)
        } else if m.run?.isWorking == true {
            active.insert(m.id)
        } else {
            active.remove(m.id)
        }
    }

    /// Deleted for good, with whatever else went with them.
    public mutating func remove(_ ids: [String]) {
        let gone = Set(ids)
        guard messages.keys.contains(where: gone.contains) else { return }
        self = MessageIndex(messages.filter { !gone.contains($0.key) })
    }

    public func last(in id: String) -> Message? { conversations[id]?.latest.flatMap { messages[$0] } }
    public func lastAt(_ id: String) -> Double { conversations[id]?.at ?? 0 }
    public func replies(to root: String) -> Int { threads[root]?.ids.count ?? 0 }
    public func lastReply(to root: String) -> Message? { threads[root]?.latest.flatMap { messages[$0] } }

    /// One scan of later replies, including threads, for all cards under this message.
    public func replacements(for message: Message) -> Set<String> {
        var result = Set<String>()
        for id in conversations[message.conversationId]?.ids ?? [] {
            guard let newer = messages[id], newer.at > message.at, let run = newer.run else { continue }
            if run.agentDraft != nil { result.insert("draft") }
            result.formUnion(run.proposals.compactMap(\.key))
        }
        return result
    }

    public func timeline(_ id: String, flat: Bool) -> [Message] {
        (conversations[id]?.ids ?? []).compactMap { key in
            guard let m = messages[key], flat || m.threadId == nil else { return nil }
            return m
        }.sorted { $0.at < $1.at }
    }

    public func thread(_ root: String) -> [Message] {
        (threads[root]?.ids ?? []).compactMap { messages[$0] }.sorted { $0.at < $1.at }
    }

    /// Every reply of one piece of work, oldest first: the lead's where it was asked, and each colleague's.
    public func job(_ id: String) -> [Message] { (jobs[id] ?? []).compactMap { messages[$0] }.sorted { $0.at < $1.at } }

    public var working: [Message] { active.compactMap { messages[$0] }.sorted { $0.at > $1.at } }
    public func isWorking(_ agent: String) -> Bool { active.contains { messages[$0]?.author.agentId == agent } }
}
