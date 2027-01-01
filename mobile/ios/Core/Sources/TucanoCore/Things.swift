/// The things asked, as a person follows them: each by its name, with the parts it is made of and how they
/// stand. An agent says, on every request it hands on, which thing it is part of and what it delivers, so
/// nothing here is guessed. The same rules as the desktop's (src/shared/work-subjects.ts).
public struct Thing: Identifiable, Hashable, Sendable {
    /// ready: what was asked for it so far is done, and whoever leads has yet to say what comes next.
    public enum State: Sendable { case now, ready, you, done, failed, stopped }

    public struct Part: Identifiable, Hashable, Sendable {
        public enum State: Sendable { case queued, now, you, done, failed, stopped }
        public var ref: AskRef
        public var state: State
        public var replyId: String? // the last reply on it: its answer, once it is done
        public var endedAt: Double?
        public var id: String { ref.id }
        public var name: String { ref.piece ?? "" } // "" when nobody named it: the screen says who is on it
        public var agentId: String { ref.to }
        public var isOver: Bool { state == .done || state == .failed || state == .stopped }
    }

    public var name: String // "" for the one thing the work is about, when it has no name of its own
    public var state: State
    public var parts: [Part]
    public var leadId: String // who split the work, and says what comes next for it
    public var id: String { name }

    private static let failed: Set<String> = ["failed", "interrupted", "limit_reached", "paused"]

    private static func part(_ ref: AskRef, _ ask: Ask?, _ replies: [Message], _ waits: (Message) -> Bool) -> Part {
        let last = replies.last { $0.run?.handed == ref.id }
        let open = ask?.isOpen == true
        let state: Part.State
        if let last, let run = last.run {
            if waits(last) { state = .you }
            else if run.isWorking || run.retryAt != nil || open { state = .now }
            else if ask?.state == "cancelled" || run.status == "stopped" { state = .stopped }
            else if ask?.state == "failed" || run.blocked || failed.contains(run.status) { state = .failed }
            else { state = .done }
        } else if let ask, !open {
            state = ask.state == "done" ? .done : ask.state == "failed" ? .failed : .stopped
        } else { state = .queued }
        var p = Part(ref: ref, state: state, replyId: last?.id)
        if p.isOver { p.endedAt = ask?.endedAt ?? last?.run?.endedAt ?? last?.at ?? ask?.createdAt ?? 0 }
        return p
    }

    /// The things asked in one piece of work, in the order they were first handed on. `replies`: all of it, oldest first.
    /// None when it wasn't split, or when a single thing's parts weren't named (its chips say who was asked).
    public static func of(_ replies: [Message], asks: [Ask], waits: (Message) -> Bool) -> [Thing] {
        let leads = replies.filter { $0.run != nil && $0.run?.handed == nil }
        let byId = Dictionary(asks.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var order: [String] = []
        var parts: [String: [(key: String, part: Part)]] = [:]
        var lead: [String: String] = [:]
        func put(_ thing: String, _ key: String, _ p: Part) {
            if parts[thing] == nil { order.append(thing) }
            // The same part asked again of the same agent (done over, or gone on with) is one, as it is now.
            if let i = parts[thing]?.firstIndex(where: { $0.key == key }) { parts[thing]![i].part = p } else { parts[thing, default: []].append((key, p)) }
        }
        for m in leads {
            for ref in m.run!.asks where !ref.isPrivate {
                let p = part(ref, byId[ref.id], replies, waits)
                put(ref.subject ?? "", p.name.isEmpty ? ref.id : "\(p.name) \(p.agentId)", p)
                lead[ref.subject ?? ""] = m.author.agentId ?? ""
            }
        }
        if let loose = parts[""], order.count > 1 {
            parts[""] = nil
            order.removeAll { $0.isEmpty }
            // Beside several named things, what names none isn't one of them; beside a single one, it is more of that one.
            if order.count == 1 { for x in loose { put(order[0], x.key, x.part) } }
        }
        if order.count < 2, order.contains(where: { parts[$0]!.contains { $0.part.name.isEmpty } }) { return [] }
        let live = replies.contains { $0.run?.isWorking == true || $0.run?.retryAt != nil } || order.contains { parts[$0]!.contains { !$0.part.isOver } }
        return order.map { name in
            let list = parts[name]!.map(\.part)
            let has = { (s: Part.State) in list.contains { $0.state == s } }
            let ended = list.contains { !$0.isOver } ? Double.infinity : list.compactMap(\.endedAt).max() ?? 0
            // Whoever leads read how it ended and asked for nothing more of it: that is what says it is whole.
            let closed = !live || leads.contains { ($0.run?.startedAt ?? $0.at) >= ended && $0.run?.isWorking != true }
            let state: State = has(.you) ? .you : has(.now) || has(.queued) ? .now : !closed ? .ready : has(.failed) ? .failed : list.allSatisfy { $0.state == .stopped } ? .stopped : .done
            return Thing(name: name, state: state, parts: list, leadId: lead[name] ?? "")
        }
    }
}
