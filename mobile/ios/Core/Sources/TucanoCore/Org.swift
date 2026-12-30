import Foundation

// Who answers to whom (the desktop's src/shared/org.ts, in the phone's words). An agent may answer to
// another, which makes a tree: whoever is above hands work to anyone below, and what comes of it
// goes back up. Each tree is a sector, headed by the agent at its top: an agent passes up to its own
// boss or straight to its sector's head, and only heads ask another sector, through its head.
// With no one answering to anyone there is no tree and everything works as before.
public enum Org {
    /// The agent `a` answers to. An archived one is passed over: whoever answered to it answers to
    /// its own boss meanwhile.
    public static func boss(of a: Agent, in agents: [Agent]) -> Agent? {
        var seen: Set<String> = [a.id]
        var id = a.reportsTo
        while let next = id, !seen.contains(next) {
            seen.insert(next)
            guard let b = agents.first(where: { $0.id == next }) else { return nil }
            if !b.archived { return b }
            id = b.reportsTo
        }
        return nil
    }

    /// Those who answer straight to `id`, as they were made.
    public static func direct(_ id: String, in agents: [Agent]) -> [Agent] {
        agents.filter { !$0.archived && $0.id != id && boss(of: $0, in: agents)?.id == id }
    }

    /// Everyone below `id`, nearest first. A loop left by hand is walked once.
    public static func below(_ id: String, in agents: [Agent]) -> [Agent] {
        var out: [Agent] = []
        var seen: Set<String> = [id]
        var level = direct(id, in: agents)
        while !level.isEmpty {
            var next: [Agent] = []
            for a in level where !seen.contains(a.id) {
                seen.insert(a.id)
                out.append(a)
                next += direct(a.id, in: agents)
            }
            level = next
        }
        return out
    }

    /// How deep the tree goes below `id`: 0 with no one.
    public static func depth(below id: String, in agents: [Agent]) -> Int {
        var seen: Set<String> = []
        func walk(_ id: String) -> Int {
            guard !seen.contains(id) else { return 0 }
            seen.insert(id)
            return direct(id, in: agents).filter { !seen.contains($0.id) }.reduce(0) { max($0, 1 + walk($1.id)) }
        }
        return walk(id)
    }

    /// Whether `id` answering to `boss` would close a loop (or is itself, or is below itself).
    public static func loops(_ id: String, under boss: String, in agents: [Agent]) -> Bool {
        id == boss || below(id, in: agents).contains { $0.id == boss }
    }

    /// Who `id` may answer to: any other agent that isn't below it, nor the Tuca.
    public static func bosses(for id: String, in agents: [Agent]) -> [Agent] {
        agents.filter { !$0.archived && $0.kind != "tuca" && !loops(id, under: $0.id, in: agents) }
    }

    // MARK: sectors

    /// The tops of the trees: those who answer to no agent and have someone below, the Tuca aside.
    private static func tops(in agents: [Agent]) -> [Agent] {
        agents.filter { !$0.archived && $0.kind != "tuca" && boss(of: $0, in: agents) == nil && !direct($0.id, in: agents).isEmpty }
    }

    /// The entry points: an agent the person chose as one that answers to no agent. It is over the
    /// sectors and in none: the person talks to it, and those who answer to it and have someone below
    /// head a sector each. A choice, never read off the tree: a deep sector has the same shape.
    public static func entries(in agents: [Agent]) -> [Agent] {
        agents.filter { $0.entry && !$0.archived && $0.kind != "tuca" && boss(of: $0, in: agents) == nil }
    }

    /// The sector heads: under an entry point, those who answer to it and have someone below; any
    /// other top of a tree heads its own tree.
    public static func heads(in agents: [Agent]) -> [Agent] {
        let chosen = Set(entries(in: agents).map(\.id))
        return tops(in: agents).flatMap { t in chosen.contains(t.id) ? direct(t.id, in: agents).filter { !direct($0.id, in: agents).isEmpty } : [t] }
    }

    /// The head of the sector `id` is in (itself, when it is one); none when it is in no sector: alone,
    /// an entry point, or one who answers to an entry point with no team of its own.
    public static func sector(of id: String, in agents: [Agent]) -> Agent? {
        guard let me = agents.first(where: { $0.id == id }), !me.archived else { return nil }
        let all = heads(in: agents)
        var seen: Set<String> = []
        var at: Agent? = me
        while let a = at, !seen.contains(a.id) {
            seen.insert(a.id)
            if let head = all.first(where: { $0.id == a.id }) { return head }
            at = boss(of: a, in: agents)
        }
        return nil
    }

    /// A sector's name as people read it: the one given on its head, or `of` and the head's name ("Setor de Rafa").
    public static func sectorName(_ head: Agent, of: String) -> String {
        let given = (head.sectorName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return given.isEmpty ? "\(of) \(head.name)" : given
    }

    /// How a request goes: down a branch, to a colleague, up (to its own boss or its sector's head),
    /// or to another sector's head.
    public enum Way: Sendable { case down, peer, up, sector }

    /// How `from` asking `to` goes. Between two that the tree no longer relates (it changed since), as between colleagues.
    public static func way(from: String, to: String, in agents: [Agent]) -> Way {
        if from == to { return .peer } // a head and itself are not two sectors
        // To a sector's head from another head or from an entry point: a request to that sector, also
        // when it travels down the entry point's own line.
        let all = heads(in: agents)
        if all.contains(where: { $0.id == to }), all.contains(where: { $0.id == from }) || entries(in: agents).contains(where: { $0.id == from }) { return .sector }
        if below(from, in: agents).contains(where: { $0.id == to }) { return .down }
        if shared(from, to, in: agents) != nil { return .peer }
        if let me = agents.first(where: { $0.id == from }), boss(of: me, in: agents)?.id == to || (to != from && sector(of: from, in: agents)?.id == to) { return .up }
        return heads(in: agents).contains { $0.id == to } ? .sector : .peer
    }

    /// One row of the tree as a list draws it: the agent, and how far in it sits (0 at the top).
    public struct Row: Identifiable, Hashable, Sendable {
        public let agent: Agent
        public let level: Int
        public let last: Bool // the last of those that answer to the same agent
        public var id: String { agent.id }
    }

    /// The tree top to bottom, each branch under its head, and apart those with no one above or below.
    public static func rows(_ all: [Agent]) -> (tree: [Row], loose: [Agent]) {
        let agents = all.filter { $0.isTeam }
        var placed: Set<String> = []
        var tree: [Row] = []
        func add(_ a: Agent, _ level: Int, _ last: Bool) {
            guard !placed.contains(a.id) else { return }
            placed.insert(a.id)
            tree.append(Row(agent: a, level: level, last: last))
            let kids = direct(a.id, in: agents).filter { !placed.contains($0.id) }
            for (i, k) in kids.enumerated() { add(k, level + 1, i == kids.count - 1) }
        }
        let tops = agents.filter { boss(of: $0, in: agents) == nil && !direct($0.id, in: agents).isEmpty }
        for (i, t) in tops.enumerated() { add(t, 0, i == tops.count - 1) }
        return (tree, agents.filter { !placed.contains($0.id) })
    }

    /// Me, on the board: the one every line starts from.
    public static let me = "me"

    /// Where someone sits on the board, in cells: `x` across (the middle of its cell), `y` down (0 is me).
    public struct Spot: Hashable, Sendable {
        public var x: Double
        public var y: Double
        public init(x: Double, y: Double) { self.x = x; self.y = y }
    }

    /// The team as a board draws it: me at the top, each agent centered over those who answer to it,
    /// those with no one above or below in a row under everything, and a line for each one that
    /// answers to someone (from me, to whoever is at the top).
    public struct Board: Sendable {
        public var spots: [String: Spot] = [:]
        public var lines: [Line] = []
        public var width = 1.0 // in cells
        public var rows = 1
        public struct Line: Hashable, Sendable {
            public let from: String
            public let to: String
            public init(from: String, to: String) { self.from = from; self.to = to }
        }
    }

    public static func board(_ all: [Agent]) -> Board {
        let agents = all.filter { $0.isTeam }
        var b = Board()
        var placed: Set<String> = []
        var next = 0.0 // the next free cell at the bottom of a branch
        var deepest = 0
        func place(_ a: Agent, _ level: Int) -> Double {
            placed.insert(a.id)
            deepest = max(deepest, level)
            let kids = direct(a.id, in: agents).filter { !placed.contains($0.id) }
            var x = next + 0.5
            if kids.isEmpty { next += 1 } else {
                let xs = kids.map { k -> Double in b.lines.append(.init(from: a.id, to: k.id)); return place(k, level + 1) }
                x = (xs.first! + xs.last!) / 2
            }
            b.spots[a.id] = Spot(x: x, y: Double(level))
            return x
        }
        let tops = agents.filter { boss(of: $0, in: agents) == nil && !direct($0.id, in: agents).isEmpty }
        let xs = tops.map { t -> Double in b.lines.append(.init(from: me, to: t.id)); return place(t, 1) }
        let loose = agents.filter { !placed.contains($0.id) }
        let tree = max(next, 1)
        b.width = max(tree, Double(loose.count))
        // The narrower of the two (the tree, the row of those alone) sits in the middle of the other.
        let shift = (b.width - tree) / 2
        if shift > 0 { for id in b.spots.keys { b.spots[id]!.x += shift } }
        b.spots[me] = Spot(x: xs.isEmpty ? b.width / 2 : (xs.first! + xs.last!) / 2 + shift, y: 0)
        let row = Double(deepest + 1)
        for (i, a) in loose.enumerated() { b.spots[a.id] = Spot(x: (b.width - Double(loose.count)) / 2 + Double(i) + 0.5, y: row) }
        b.rows = deepest + 1 + (loose.isEmpty ? 0 : 1)
        return b
    }

    /// The agent two colleagues both answer to, when they do: a request between them goes by it.
    public static func shared(_ a: String, _ b: String, in agents: [Agent]) -> String? {
        guard a != b, let x = agents.first(where: { $0.id == a }), let y = agents.first(where: { $0.id == b }),
              let bx = boss(of: x, in: agents), let by = boss(of: y, in: agents), bx.id == by.id else { return nil }
        return bx.id
    }

    /// The agents a piece of handed work passes through, from whoever asked down to whoever does it.
    public static func path(from: String, to: String, in agents: [Agent]) -> [String] {
        var ids = [to]
        var seen: Set<String> = [to]
        var at = agents.first { $0.id == to }
        while let a = at, a.id != from {
            guard let b = boss(of: a, in: agents), !seen.contains(b.id) else { return [] }
            seen.insert(b.id)
            ids.insert(b.id, at: 0)
            at = b
        }
        return ids
    }
}
