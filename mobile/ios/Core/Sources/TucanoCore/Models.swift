import Foundation

// What the server's core sends, as its own page reads it (src/shared/types.ts). Read leniently:
// a field the app doesn't know is skipped, one that's missing takes a default, so a newer server
// doesn't break an older app.

public enum JSON: Codable, Hashable, Sendable {
    case string(String), number(Double), bool(Bool), array([JSON]), object([String: JSON]), null

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSON].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSON].self)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .number(let n): try c.encode(n)
        case .bool(let b): try c.encode(b)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        case .null: try c.encodeNil()
        }
    }

    /// A short, readable form: what an approval's argument says.
    public var plain: String? {
        switch self {
        case .string(let s): return s
        case .number(let n): return Int(exactly: n).map { String($0) } ?? String(n)
        case .bool(let b): return b ? String(localized: "sim", bundle: .main, comment: "a yes/no value, as an approval shows it") : String(localized: "não", bundle: .main, comment: "a yes/no value, as an approval shows it")
        case .array(let a): let parts = a.compactMap(\.plain); return parts.count == a.count ? parts.joined(separator: ", ") : nil
        default: return nil
        }
    }
}

extension KeyedDecodingContainer {
    func value<T: Decodable>(_ key: Key, _ fallback: T) -> T { (try? decodeIfPresent(T.self, forKey: key)) ?? fallback }
    func maybe<T: Decodable>(_ key: Key) -> T? { try? decodeIfPresent(T.self, forKey: key) }
}

public struct Agent: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var name: String
    public var handle: String
    public var role: String
    public var color: String
    public var customColor: String?
    public var picture: String?
    public var modelId: String
    public var limit: Double
    public var used: Double
    public var archived: Bool
    public var computer: Bool
    public var computerKind: String?
    public var browser: Bool
    public var kind: String?
    public var reportsTo: String? // the agent it answers to (Org.swift): that one hands it work
    public var sectorName: String? // on a sector's head: the sector's name; unset: "Setor de <name>"
    public var sectorDoes: String? // on a sector's head: what the sector solves, in a line, read by the other heads
    public var entry: Bool // the person chose it as an entry point (Org.entries): over the sectors, in none
    public var avatar: JSON? // a drawn character (open-bot-avatar), as its page draws it
    public var avatarFinish: AvatarFinish? // plush (.felt) or .glass; nil: flat

    /// Everything the server sent, kept so a save sends back the fields the app doesn't show.
    public var raw: [String: JSON] = [:]
    enum K: String, CodingKey { case id, name, handle, role, color, customColor, picture, modelId, limit, used, archived, computer, computerKind, browser, kind, avatar, avatarFinish, reportsTo, sectorName, sectorDoes, entry }
    public init(from d: Decoder) throws {
        if case .object(let o)? = try? JSON(from: d) { raw = o }
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        name = c.value(.name, "")
        handle = c.value(.handle, "")
        role = c.value(.role, "")
        color = c.value(.color, "graphite")
        customColor = c.maybe(.customColor)
        picture = c.maybe(.picture)
        modelId = c.value(.modelId, "")
        limit = c.value(.limit, 0)
        used = c.value(.used, 0)
        archived = c.value(.archived, false)
        computer = c.value(.computer, false)
        computerKind = c.maybe(.computerKind)
        browser = c.value(.browser, false)
        kind = c.maybe(.kind)
        reportsTo = c.maybe(.reportsTo)
        sectorName = c.maybe(.sectorName)
        sectorDoes = c.maybe(.sectorDoes)
        entry = c.value(.entry, false)
        avatar = c.maybe(.avatar)
        avatarFinish = AvatarFinish.parse(c.maybe(.avatarFinish))
    }

    public init(id: String, name: String, role: String = "", color: String = "graphite", reportsTo: String? = nil, archived: Bool = false, kind: String? = nil, sectorName: String? = nil, entry: Bool = false, avatar: JSON? = nil, avatarFinish: AvatarFinish? = nil) {
        self.id = id; self.name = name; handle = name.lowercased(); self.role = role; self.color = color
        self.reportsTo = reportsTo; self.kind = kind; self.sectorName = sectorName; self.entry = entry
        self.avatar = avatar; self.avatarFinish = avatarFinish
        modelId = ""; limit = 0; used = 0; self.archived = archived; computer = false; browser = false
    }

    /// The color as the drawn character takes it (#rrggbb), as the desktop does (ui.tsx HEX).
    public var hexColor: String {
        if let c = customColor, c.hasPrefix("#") { return c }
        return ["sky": "#3b9eea", "indigo": "#5b6cf0", "violet": "#8b5cf6", "rose": "#e5557a", "amber": "#e3a008", "green": "#22a35a", "teal": "#14a3a3", "graphite": "#5d6470"][color] ?? "#5d6470"
    }

    /// The Tuca (who builds agents) isn't one of the team.
    public var isTeam: Bool { kind != "tuca" && !archived }
}

public struct Conversation: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var kind: String // channel | dm
    public var name: String // channel name, or the agent's id for a DM
    public var topic: String?
    public var members: [String]
    public var unread: Int
    public var summary: String? // what it covered before its recent messages
    public var owner: String? // a DM's person: only they read it
    public var createdBy: String? // a channel's maker

    enum K: String, CodingKey { case id, kind, name, topic, members, unread, summary, owner, createdBy }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        kind = c.value(.kind, "channel")
        name = c.value(.name, "")
        topic = c.maybe(.topic)
        members = c.value(.members, [])
        unread = c.value(.unread, 0)
        summary = c.maybe(.summary)
        owner = c.maybe(.owner)
        createdBy = c.maybe(.createdBy)
    }

    public var isChannel: Bool { kind == "channel" }
}

/// Who wrote a message. `.person` is someone of the Tucano (src/shared/types.ts Author); `.me` is how
/// a server from before people (Tucano 0.2.14 and older) says it was its one person.
public enum Author: Decodable, Hashable, Sendable {
    case me, system, agent(String), routine(String), person(String)

    enum K: String, CodingKey { case kind, id }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        switch c.value(.kind, "system") {
        case "me": self = .me
        case "agent": self = .agent(c.value(.id, ""))
        case "routine": self = .routine(c.value(.id, ""))
        case "person": self = .person(c.value(.id, ""))
        default: self = .system
        }
    }

    public var agentId: String? { if case .agent(let id) = self { id } else { nil } }
    public var personId: String? { if case .person(let id) = self { id } else { nil } }
    /// A person wrote it (me, or someone else of the team), not an agent, a routine or the app.
    public var isHuman: Bool { switch self { case .me, .person: true; default: false } }
}

public struct Step: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var label: String
    public var detail: String?
    public var note: String?
    public var status: String // running | done | error
    public var ms: Double?

    enum K: String, CodingKey { case id, label, detail, note, status, ms }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = c.value(.id, UUID().uuidString)
        label = c.value(.label, "")
        detail = c.maybe(.detail)
        note = c.maybe(.note)
        status = c.value(.status, "done")
        ms = c.maybe(.ms)
    }
}

public struct Receipt: Decodable, Hashable, Sendable {
    public var model: String
    public var inputTokens: Double
    public var outputTokens: Double
    public var ms: Double
    public var apiCostUsd: Double?

    enum K: String, CodingKey { case model, inputTokens, outputTokens, ms, apiCostUsd }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        model = c.value(.model, "")
        inputTokens = c.value(.inputTokens, 0)
        outputTokens = c.value(.outputTokens, 0)
        ms = c.value(.ms, 0)
        apiCostUsd = c.maybe(.apiCostUsd)
    }
}

/// Where a piece of handed work lives (a thread, opened by `rootId`), on the messages around it.
public struct AskRef: Decodable, Hashable, Sendable {
    public var id: String
    public var to: String // the agent doing it
    public var conversationId: String
    public var rootId: String
    public var threadId: String? // the thread it's worked in, when asked inside another's (rootId is then the asking message)
    public var back: String? // "result": the message that brought the answer back to where it was asked
    public var subject: String? // of several things asked at once, which one this is part of
    public var piece: String? // what it delivers ("Roteiro")
    public var isPrivate: Bool // its agent going on in the person's own conversation: no part of the team's work

    /// The thread the work happens in: its own, or the one it was asked inside.
    public var workThread: String { threadId ?? rootId }

    enum K: String, CodingKey { case id, to, conversationId, rootId, threadId, back, subject, piece, isPrivate = "private" }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = c.value(.id, "")
        to = c.value(.to, "")
        conversationId = c.value(.conversationId, "")
        rootId = c.value(.rootId, "")
        threadId = c.maybe(.threadId)
        back = c.maybe(.back)
        subject = c.maybe(.subject)
        piece = c.maybe(.piece)
        isPrivate = c.value(.isPrivate, false)
    }
}

/// Work an agent handed to one below it: a thread in that one's channel (or DM), which goes back to
/// where it was asked from when it ends.
public struct Ask: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var from: String
    public var to: String
    public var conversationId: String
    public var rootId: String
    public var text: String
    public var state: String // open | done | failed | cancelled
    public var asking: String? // the message with a question that waits on whoever asked
    public var approval: String? // the approval its work last stopped on (Tucano 0.2.34): shown, and approved, where it was asked
    public var threadId: String? // the thread it's worked in, when asked inside another's
    public var createdAt: Double
    public var dueAt: Double?
    public var endedAt: Double?

    /// The thread the work happens in: its own, or the one it was asked inside.
    public var workThread: String { threadId ?? rootId }

    enum K: String, CodingKey { case id, from, to, conversationId, rootId, text, state, asking, approval, threadId, createdAt, dueAt, endedAt }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        from = c.value(.from, "")
        to = c.value(.to, "")
        conversationId = c.value(.conversationId, "")
        rootId = c.value(.rootId, "")
        text = c.value(.text, "")
        state = c.value(.state, "open")
        asking = c.maybe(.asking)
        approval = c.maybe(.approval)
        threadId = c.maybe(.threadId)
        createdAt = c.value(.createdAt, 0)
        dueAt = c.maybe(.dueAt)
        endedAt = c.maybe(.endedAt)
    }

    public var isOpen: Bool { state == "open" }
}

public struct Run: Decodable, Hashable, Sendable {
    public var status: String
    public var steps: [Step]
    public var receipt: Receipt?
    public var approvalId: String?
    public var error: String?
    public var question: String? // what it asked, as plain text (every decision, numbered), for text-only places
    public var questions: [Decision] // the same, structured: read them with `decisions`
    public var answers: [Answer?] // what was answered on the card so far, by decision, before sending
    public var answeredInText: Bool // the reply had text of its own, beyond the decisions answered
    public var answerMessage: String? // the person's message that sent the card's answers (the card shows them)
    public var answerTyped: String? // what that message had beyond them, written in the field
    public var askedTo: String? // the person the question is for (unset: whoever asked the agent)
    public var replyTo: String? // the person's message it answers
    public var answeredBy: String? // who answered its question
    public var proposals: [Proposal]
    public var agentDraft: AgentDraft? // an agent the Tuca proposes, shown as a card
    public var ask: AskRef? // handed work this message belongs to (the request itself, or what came back from it)
    public var asks: [AskRef] // what this reply handed to the agents below
    public var job: String? // the message that set off the work this reply is part of
    public var handed: String? // the request it is doing
    public var startedAt: Double?
    public var endedAt: Double?
    public var retryAt: Double? // it tries again by itself then: not over yet
    public var blocked: Bool // it ended saying it couldn't

    enum K: String, CodingKey { case job, handed, startedAt, endedAt, retryAt, blocked, status, steps, receipt, approvalId, error, question, questions, answers, answeredInText, answerMessage, answerTyped, askedTo, replyTo, answeredBy, agentDraft, proposal, proposals, ask = "delegation", asks = "delegations" }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        status = c.value(.status, "done")
        steps = c.value(.steps, [])
        receipt = c.maybe(.receipt)
        approvalId = c.maybe(.approvalId)
        error = c.maybe(.error)
        question = c.maybe(.question)
        questions = c.value(.questions, [])
        answers = c.value(.answers, [])
        answeredInText = c.value(.answeredInText, false)
        answerMessage = c.maybe(.answerMessage)
        answerTyped = c.maybe(.answerTyped)
        askedTo = c.maybe(.askedTo)
        replyTo = c.maybe(.replyTo)
        answeredBy = c.maybe(.answeredBy)
        agentDraft = c.maybe(.agentDraft)
        // Keep every array position, including a card from a newer server. RPCs address the original index.
        if let list: [Proposal] = c.maybe(.proposals) { proposals = list }
        else if let single: Proposal = c.maybe(.proposal) { proposals = [single] }
        else { proposals = [] }
        ask = c.maybe(.ask)
        asks = c.value(.asks, [])
        job = c.maybe(.job)
        handed = c.maybe(.handed)
        startedAt = c.maybe(.startedAt)
        endedAt = c.maybe(.endedAt)
        retryAt = c.maybe(.retryAt)
        blocked = (c.maybe(.blocked) as JSON?) != nil
    }

    public var isWorking: Bool { status == "working" }
    public var needsMe: Bool { status == "waiting_input" || status == "waiting_approval" }

    /// A step that only says the model is working is not work the reply got done
    /// (src/shared/run-progress.ts WORKLESS_LABELS).
    static let worklessLabels: Set<String> = ["Pensou", "Pensando", "Pausou", "Thought", "Thinking", "Paused"]
    /// A reply the app cut, rather than one that ran to its own end.
    public var wasCut: Bool { ["stopped", "interrupted", "failed"].contains(status) }
    /// At least one step came back: something was read, written, edited or run, or a call failed.
    public var workedOn: Bool { steps.contains { $0.status != "running" && !Run.worklessLabels.contains($0.label) } }
    /// A reply paused at its budget always goes on; a cut one only when there is something to go on with.
    /// The same rule as the desktop's canContinue, so the phone offers what the core will take (Tucano 0.2.33).
    public var canContinue: Bool { status == "paused" || (wasCut && workedOn) }
}

public struct Message: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var threadSummary: String? // on a thread's first message: what the thread covered
    public var conversationId: String
    public var author: Author
    public var text: String
    public var at: Double
    public var run: Run?
    public var threadId: String?

    enum K: String, CodingKey { case id, conversationId, author, text, at, run, threadId, threadSummary }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        if case .object(let t)? = c.maybe(.threadSummary) as JSON? { threadSummary = t["text"]?.plain }
        conversationId = c.value(.conversationId, "")
        author = c.value(.author, .system)
        text = c.value(.text, "")
        at = c.value(.at, 0)
        run = c.maybe(.run)
        threadId = c.maybe(.threadId)
    }

    public var date: Date { Date(timeIntervalSince1970: at / 1000) }
}

public struct Approval: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var agentId: String
    public var conversationId: String
    public var messageId: String
    public var connectorId: String
    public var computerOwner: String?
    public var account: String? // a personal account may only be used and decided by that person
    public var connectorName: String
    public var tool: String
    public var args: [String: JSON]
    public var why: String
    public var highRisk: Bool
    public var state: String // pending | approved | refused | expired …
    public var outcome: String?
    public var reason: String?
    public var result: String?
    public var checked: String?
    public var sources: [JSON]
    public var createdAt: Double
    public var expiresAt: Double
    public var requestedBy: String? // the person whose request the agent was working on
    public var decidedBy: String? // the person who decided it
    public var behalf: String? // what it's for, when not a person's message: "rotina da Ana"
    public var canAlways: Bool // whether "always allow" means anything for it; a Tucano that doesn't say (before 0.8.6): yes, as it was

    enum K: String, CodingKey { case id, agentId, conversationId, messageId, connectorId, account, computerOwner, connectorName, tool, args, why, highRisk, state, outcome, reason, result, checked, sources, createdAt, expiresAt, requestedBy, decidedBy, behalf, canAlways }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        agentId = c.value(.agentId, "")
        conversationId = c.value(.conversationId, "")
        messageId = c.value(.messageId, "")
        connectorId = c.value(.connectorId, "")
        account = c.maybe(.account)
        computerOwner = c.maybe(.computerOwner)
        connectorName = c.value(.connectorName, "")
        tool = c.value(.tool, "")
        args = c.value(.args, [:])
        why = c.value(.why, "")
        highRisk = c.value(.highRisk, false)
        state = c.value(.state, "pending")
        outcome = c.maybe(.outcome)
        reason = c.maybe(.reason)
        result = c.maybe(.result)
        checked = c.maybe(.checked)
        sources = c.value(.sources, [])
        createdAt = c.value(.createdAt, 0)
        expiresAt = c.value(.expiresAt, 0)
        requestedBy = c.maybe(.requestedBy)
        decidedBy = c.maybe(.decidedBy)
        behalf = c.maybe(.behalf)
        canAlways = c.value(.canAlways, true)
    }

    public var isPending: Bool { state == "pending" }

    /// The tool's name as words: create_issue → "create issue".
    public var toolWords: String {
        tool.replacingOccurrences(of: #"^mcp__[^_]+__"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"([a-z0-9])([A-Z])"#, with: "$1 $2", options: .regularExpression)
            .replacingOccurrences(of: #"[_\-.]+"#, with: " ", options: .regularExpression)
            .lowercased()
    }
}

public struct Routine: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var name: String
    public var agentId: String
    public var conversationId: String
    public var prompt: String
    public var enabled: Bool
    public var nextAt: Double?
    public var lastAt: Double?
    public var schedule: JSON?
    public var trigger: JSON?
    public var scope: String? // "channel": the team's (admins make those); unset or "me": a person's own
    public var owner: String? // the person a routine of their own belongs to
    public var watchers: [String] // who asked to be told of a channel routine's runs

    /// Everything the server sent, kept so a save sends back the fields the app doesn't show.
    public var raw: [String: JSON] = [:]
    enum K: String, CodingKey { case id, name, agentId, conversationId, prompt, enabled, nextAt, lastAt, schedule, trigger, scope, owner, watchers }
    public init(from d: Decoder) throws {
        if case .object(let o)? = try? JSON(from: d) { raw = o }
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        name = c.value(.name, "")
        agentId = c.value(.agentId, "")
        conversationId = c.value(.conversationId, "")
        prompt = c.value(.prompt, "")
        enabled = c.value(.enabled, false)
        nextAt = c.maybe(.nextAt)
        lastAt = c.maybe(.lastAt)
        schedule = c.maybe(.schedule)
        trigger = c.maybe(.trigger)
        scope = c.maybe(.scope)
        owner = c.maybe(.owner)
        watchers = c.value(.watchers, [])
    }

    public var isTeams: Bool { scope == "channel" }
}

public struct Memory: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var text: String
    public var state: String
    public var origin: String
    public var agentId: String?
    public var createdAt: Double
    public var scope: String // "person:<id>" (someone's own; "me" on an older server), or an agent's id
    public var confirmedAt: Double
    public var privateTo: String? // an agent's note made in a DM: that DM's person's alone

    enum K: String, CodingKey { case id, text, state, origin, agentId, createdAt, scope, confirmedAt, privateTo }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        text = c.value(.text, "")
        state = c.value(.state, "active")
        origin = c.value(.origin, "me")
        agentId = c.maybe(.agentId)
        createdAt = c.value(.createdAt, 0)
        scope = c.value(.scope, "me")
        confirmedAt = c.value(.confirmedAt, 0)
        privateTo = c.maybe(.privateTo)
    }

    /// Whose own memory it is (a person's id), or nil when it's an agent's. "me": an older server's one person.
    public var person: String? {
        if scope == "me" { return "me" }
        return scope.hasPrefix("person:") ? String(scope.dropFirst("person:".count)) : nil
    }
    /// The agent it belongs to, when it's an agent's.
    public var agentScope: String? { person == nil ? scope : nil }
}

public struct Connector: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var name: String
    public var status: String
    public var error: String?
    public var kind: String = "remote"
    public var url: String?
    public var command: String?
    public var auth: String = "none"
    public var tools: [ConnectorTool] = []

    /// Everything the server sent, kept so a save sends back the fields the app doesn't show.
    public var raw: [String: JSON] = [:]
    enum K: String, CodingKey { case id, name, status, error }
    public init(from d: Decoder) throws {
        if case .object(let o)? = try? JSON(from: d) { raw = o }
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        name = c.value(.name, "")
        status = c.value(.status, "")
        error = c.maybe(.error)
        if let v: String = raw["kind"]?.plain { kind = v }
        url = raw["url"]?.plain
        command = raw["command"]?.plain
        if let v: String = raw["auth"]?.plain { auth = v }
        tools = (raw["tools"].flatMap { try? $0.decode([ConnectorTool].self) }) ?? []
    }
}

public struct ConnectorTool: Decodable, Identifiable, Hashable, Sendable {
    public var name: String
    public var description: String
    public var cls: String
    public var enabled: Bool
    public var highRisk: Bool
    public var isNew: Bool
    public var id: String { name }
    enum K: String, CodingKey { case name, description, cls, enabled, highRisk, isNew }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        name = c.value(.name, "")
        description = c.value(.description, "")
        cls = c.value(.cls, "read")
        enabled = c.value(.enabled, false)
        highRisk = c.value(.highRisk, false)
        isNew = c.value(.isNew, false)
    }
}

/// An agent the Tuca proposes in its conversation: nothing exists until the person creates it.
public struct AgentDraft: Decodable, Hashable, Sendable {
    public var name: String
    public var role: String
    public var color: String
    public var instructions: String
    public var modelId: String
    public var effort: String
    public var web: Bool
    public var grants: [String: String]
    public var task: String?
    public var reason: String?
    public var state: String?
    public var agentId: String?
    public var id: String?
    public var rehearsal: String?
    public var maxRoutines: Int?
    public var auto: Bool
    public var undo: ProposalUndo?
    public let supported: Bool
    enum K: String, CodingKey { case id, name, role, color, instructions, modelId, effort, web, grants, task, reason, state, agentId, rehearsal, maxRoutines, auto, undo }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        name = c.value(.name, "")
        role = c.value(.role, "")
        color = c.value(.color, "teal")
        instructions = c.value(.instructions, "")
        modelId = c.value(.modelId, "")
        effort = c.value(.effort, "medium")
        web = c.value(.web, true)
        grants = c.value(.grants, [:])
        id = c.maybe(.id)
        rehearsal = c.maybe(.rehearsal)
        maxRoutines = c.maybe(.maxRoutines)
        auto = c.value(.auto, false)
        undo = c.maybe(.undo)
        task = c.maybe(.task)
        reason = c.maybe(.reason)
        state = c.maybe(.state)
        agentId = c.maybe(.agentId)
        let access: [String: String]? = c.maybe(.grants)
        supported = !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
            (try? c.decode(String.self, forKey: .instructions)) != nil && (try? c.decode(Bool.self, forKey: .web)) != nil &&
            access?.values.allSatisfy { ["none", "read", "read_write"].contains($0) } == true
    }
}

/// A recipe agents follow for a kind of task. One an agent proposes waits for the person.
public struct Skill: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var name: String
    public var description: String
    public var body: String
    public var agents: [String]
    public var state: String // active, pending, archived
    public var replaces: String?
    public var proposedBy: String?
    public var reason: String?
    public var source: String?
    public var updatedAt: Double
    enum K: String, CodingKey { case id, name, description, body, agents, state, replaces, proposedBy, reason, source, updatedAt }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        name = c.value(.name, "")
        description = c.value(.description, "")
        body = c.value(.body, "")
        agents = c.value(.agents, [])
        state = c.value(.state, "active")
        replaces = c.maybe(.replaces)
        proposedBy = c.maybe(.proposedBy)
        reason = c.maybe(.reason)
        source = c.maybe(.source)
        updatedAt = c.value(.updatedAt, 0)
    }
}

public struct SkillVersion: Decodable, Identifiable, Hashable, Sendable {
    public let id: Int
    public var name: String
    public var description: String
    public var body: String
    public var by: String
    public var at: Double
    enum K: String, CodingKey { case id, name, description, body, by, at }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = c.value(.id, 0)
        name = c.value(.name, "")
        description = c.value(.description, "")
        body = c.value(.body, "")
        by = c.value(.by, "")
        at = c.value(.at, 0)
    }
}

/// One change the wiki's curator (or the person) wants to make: pages to write, sections to add, passages to swap.
public struct WikiChange: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var at: Double
    public var by: String
    public var state: String // pending, applied, refused, conflict, undone
    public var ops: [WikiOp]
    public var reason: String?
    public var sourceTitle: String?
    enum K: String, CodingKey { case id, at, by, state, ops, reason, source }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        at = c.value(.at, 0)
        by = c.value(.by, "auto")
        state = c.value(.state, "pending")
        ops = c.value(.ops, [])
        reason = c.maybe(.reason)
        if case .object(let o)? = c.maybe(.source) as JSON? { sourceTitle = o["title"]?.plain }
    }
    /// The pages it touches, each once.
    public var pages: [String] { ops.reduce(into: [String]()) { if !$0.contains($1.page) { $0.append($1.page) } } }
}

public struct WikiOp: Decodable, Hashable, Sendable {
    public var op: String // create, append, replace
    public var page: String
    public var kind: String?
    public var section: String?
    public var text: String?
    public var old: String?
    public var new: String?
    enum K: String, CodingKey { case op, page, kind, section, text, old, new }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        op = c.value(.op, "create")
        page = c.value(.page, "")
        kind = c.maybe(.kind)
        section = c.maybe(.section)
        text = c.maybe(.text)
        old = c.maybe(.old)
        new = c.maybe(.new)
    }
}

public struct Settings: Decodable, Hashable, Sendable {
    public var workspaceName: String
    public var theme: String
    public var defaultLimit: Double { raw["defaultLimit"].flatMap { if case .number(let n) = $0 { n } else { nil } } ?? 20_000_000 }
    /// Everything the server sent, kept so a save sends back the fields the app doesn't show.
    public var raw: [String: JSON] = [:]
    enum K: String, CodingKey { case workspaceName, theme }
    public init(from d: Decoder) throws {
        if case .object(let o)? = try? JSON(from: d) { raw = o }
        let c = try d.container(keyedBy: K.self)
        workspaceName = c.value(.workspaceName, "")
        theme = c.value(.theme, "system")
    }
    public init() { workspaceName = ""; theme = "system" }
}

public struct Snapshot: Decodable, Sendable {
    public var settings: Settings
    public var agents: [Agent]
    public var conversations: [Conversation]
    public var messages: [Message]
    public var approvals: [Approval]
    public var routines: [Routine]
    public var memories: [Memory]
    public var connectors: [Connector]
    public var skills: [Skill]
    public var isolatedComputers: Bool
    public var artifacts: [Artifact]
    public var computers: [ComputerInfo]
    public var browsers: [BrowserView]
    // People (a Tucano with people: src/core/people.ts snapshotFor). An older server sends none of these.
    public var people: [Person]
    public var former: [Person] // those who left: their names, for what they wrote before
    public var you: String? // the person this connection is
    public var needsName: Bool // the owner hasn't said their name yet
    public var since: [String: Double]?
    public var inbox: Inbox?
    public var asks: [Ask] // work handed down the tree, open or just ended; none from an older server
    public var org: Bool // this server knows who answers to whom: an older one sends no list at all

    enum K: String, CodingKey { case since, settings, agents, conversations, messages, approvals, routines, memories, connectors, skills, isolatedComputers, artifacts, computers, browsers, people, former, you, needsName, inbox, asks = "delegations" }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        settings = c.value(.settings, Settings())
        agents = c.value(.agents, [])
        conversations = c.value(.conversations, [])
        messages = c.value(.messages, [])
        approvals = c.value(.approvals, [JSON]()).compactMap { try? $0.decode(Approval.self) }
        routines = c.value(.routines, [])
        memories = c.value(.memories, [])
        connectors = c.value(.connectors, [])
        skills = c.value(.skills, [])
        isolatedComputers = c.value(.isolatedComputers, false)
        artifacts = c.value(.artifacts, [])
        computers = c.value(.computers, [])
        browsers = c.value(.browsers, [])
        people = c.value(.people, [])
        former = c.value(.former, [])
        you = c.maybe(.you)
        needsName = c.value(.needsName, false)
        since = c.maybe(.since)
        inbox = c.maybe(.inbox)
        let listed: [Ask]? = c.maybe(.asks)
        asks = listed ?? []
        org = listed != nil
    }
}

// MARK: people

/// Someone with access to the Tucano (never their keys). A desktop has one, its owner.
public struct Person: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var name: String
    public var role: String // owner | admin | member ("" for someone who left)
    public var about: String
    public var delegateTo: String? // someone answering and approving for them…
    public var delegateUntil: Double? // …until then
    public private(set) var restricted = false
    public var seenAt: Double?
    public var devices: Int?

    enum K: String, CodingKey { case id, name, role, about, delegateTo, delegateUntil, seenAt, devices, access }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        name = c.value(.name, "")
        role = c.value(.role, "")
        about = c.value(.about, "")
        delegateTo = c.maybe(.delegateTo)
        delegateUntil = c.maybe(.delegateUntil)
        let access: [String: JSON]? = c.maybe(.access)
        restricted = role == "member" && access?["mode"] == .string("picked")
        seenAt = c.maybe(.seenAt)
        devices = c.maybe(.devices)
    }

    public init(id: String, name: String, role: String = "member") {
        self.id = id; self.name = name; self.role = role; about = ""
    }

    public var isAdmin: Bool { role == "owner" || role == "admin" }
    /// Who covers for them right now, if anyone.
    public func covering(now: Date = .now) -> String? {
        guard let to = delegateTo, let until = delegateUntil, until > now.timeIntervalSince1970 * 1000 else { return nil }
        return to
    }
    /// The first name, as a chat shows it.
    public var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
    /// How a message calls them: @ and the first name, plain (src/core/people.ts personHandles).
    public var handle: String {
        let plain = name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased()
        let words: [String] = plain.split(whereSeparator: \.isWhitespace).map { w in String(w.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }) }.filter { !$0.isEmpty }
        return words.first ?? ""
    }
}

/// A question an agent asked someone (ask_user). `confirm` "pending": in a DM, a question to someone
/// else waits first for the DM's person to say yes. From someone else's DM it comes without where.
public struct Question: Decodable, Identifiable, Hashable, Sendable {
    public let id: String // the agent's message that asked it
    public var conversationId: String?
    public var threadId: String?
    public var agentId: String
    public var text: String
    public var askedTo: String
    public var requestedBy: String
    public var confirm: String? // pending | yes | no
    public var state: String // open | answered | closed
    public var deadlineAt: Double
    public var answeredBy: String?
    public var createdAt: Double
    public var decisions: [Decision] // the decisions asked (ask_user's options); none: `text` is the question
    public var answers: [Answer?] // what was answered on its card so far

    enum K: String, CodingKey { case id, conversationId, threadId, agentId, text, askedTo, requestedBy, confirm, state, deadlineAt, answeredBy, createdAt, decisions, answers }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        id = try c.decode(String.self, forKey: .id)
        conversationId = c.maybe(.conversationId)
        threadId = c.maybe(.threadId)
        agentId = c.value(.agentId, "")
        text = c.value(.text, "")
        askedTo = c.value(.askedTo, "")
        requestedBy = c.value(.requestedBy, "")
        confirm = c.maybe(.confirm)
        state = c.value(.state, "open")
        deadlineAt = c.value(.deadlineAt, 0)
        answeredBy = c.maybe(.answeredBy)
        createdAt = c.value(.createdAt, 0)
        decisions = c.value(.decisions, [])
        answers = c.value(.answers, [])
    }

    /// Waiting for the DM's person to say whether the agent may ask someone else.
    public var needsConfirm: Bool { confirm == "pending" }
}

/// What waits on this person: approvals they can decide, questions to them, and (admins) what a member asked to apply.
public struct Inbox: Decodable, Hashable, Sendable {
    public var approvals: [Approval]
    public var questions: [Question]
    public var documents: [WaitingDocument]
    public var proposals: [InboxProposal] // the forwarded cards alone, without anyone else's conversation

    enum K: String, CodingKey { case approvals, questions, proposals, documents }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        approvals = c.value(.approvals, [JSON]()).compactMap { try? $0.decode(Approval.self) }
        questions = c.value(.questions, [])
        documents = c.value(.documents, [JSON]()).compactMap { try? $0.decode(WaitingDocument.self) }
        var seen = Set<String>()
        proposals = c.value(.proposals, [JSON]()).compactMap { try? $0.decode(InboxProposal.self) }.filter { seen.insert($0.id).inserted }
    }

    public init() { approvals = []; questions = []; documents = []; proposals = [] }
}

public struct WikiPageInfo: Decodable, Identifiable, Hashable, Sendable {
    public var title: String
    public var kind: String
    public var summary: String
    public var updatedAt: Double
    public var id: String { title }
    enum K: String, CodingKey { case title, kind, summary, updatedAt }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        title = c.value(.title, "")
        kind = c.value(.kind, "")
        summary = c.value(.summary, "")
        updatedAt = c.value(.updatedAt, 0)
    }
}

public struct WikiPage: Decodable, Hashable, Sendable {
    public var title: String
    public var kind: String
    public var body: String
    public var links: [String]
    public var missing: [String]
    public var backlinks: [String]
    public var updatedAt: Double
    public var hash: String // of the page as read: a save on an older copy is refused
    enum K: String, CodingKey { case title, kind, body, links, missing, backlinks, updatedAt, hash }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        title = c.value(.title, "")
        kind = c.value(.kind, "")
        hash = c.value(.hash, "")
        body = c.value(.body, "")
        links = c.value(.links, [])
        missing = c.value(.missing, [])
        backlinks = c.value(.backlinks, [])
        updatedAt = c.value(.updatedAt, 0)
    }
}

public struct WikiIndex: Decodable, Sendable {
    public var pages: [WikiPageInfo]
    public var kinds: [String]
    public var pending: Int
    enum K: String, CodingKey { case pages, kinds, pending }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        pages = c.value(.pages, [])
        kinds = c.value(.kinds, [])
        pending = c.value(.pending, 0)
    }
}

public struct WikiHit: Decodable, Identifiable, Hashable, Sendable {
    public var title: String
    public var kind: String
    public var snippet: String
    public var id: String { title }
    enum K: String, CodingKey { case title, kind, snippet }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        title = c.value(.title, "")
        kind = c.value(.kind, "")
        snippet = c.value(.snippet, "")
    }
}


// MARK: what agents made, their computers and browsers

/// A file an agent showed in the chat: served by the server at /artifact/<id>/<name>.
public struct Artifact: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var agentId: String?
    public var conversationId: String?
    public var messageId: String?
    public var kind: String? // image, video, markdown, html, pdf, csv, text, file
    public var name: String
    public var title: String?
    public var size: Double?
    public var createdAt: Double?
    public var path: String { "artifact/\(id)/\(name.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? name)" }
}

public struct Service: Decodable, Hashable, Sendable {
    public var name: String
    public var command: String?
    public var port: Int
    public var url: String?
    public var running: Bool?
}

/// An agent's computer: its state and the services (sites, apps) it has running.
public struct ComputerInfo: Decodable, Hashable, Sendable {
    public var agentId: String
    public var state: String?
    public var detail: String?
    public var services: [Service]?
    public var kind: String?
}

/// An agent's browser, as the server sees it: its page now (a picture), what it's doing, whether I took it over.
public struct BrowserView: Decodable, Hashable, Sendable {
    public var agentId: String
    public var url: String?
    public var title: String?
    public var frame: String? // data:image/jpeg
    public var shown: Bool?
    public var doing: Doing?
    public var at: Double?
    public struct Doing: Decodable, Hashable, Sendable { public var label: String?; public var detail: String? }
}

// MARK: usage

public struct UsageReport: Decodable, Sendable {
    public var total: Double? // counted for limits: cache reads weigh 0.1
    public var raw: Double? // every token; missing from servers before it
    public var cacheRead: Double?
    public var replies: Double?
    public var apiUsd: Double?
    public var avgMs: Double?
    public var lastMonth: Double?
    public var lastMonthRaw: Double?
    public var daysInMonth: Int?
    public var days: [[String: Double]]?
    public var who: [Who]?
    public var models: [ModelUse]?
    /// The month in every token, as the CLI counts them; a server from before `raw` sends only the weighted total.
    public var month: Double { raw ?? total ?? 0 }
    /// The same stretch of last month, counted like `month`.
    public var monthBefore: Double? { raw != nil ? lastMonthRaw : lastMonth }
    /// Of `month`, the percent re-read from the cache; nil from a server from before `raw`.
    public var cacheShare: Int? {
        guard raw != nil, let cacheRead, month > 0 else { return nil }
        return Int((cacheRead / month * 100).rounded())
    }
    public struct Who: Decodable, Hashable, Sendable { public var id: String; public var tokens: Double; public var replies: Double?; public var avgMs: Double? }
    public struct ModelUse: Decodable, Hashable, Sendable { public var model: String; public var engine: String?; public var tokens: Double }
}

// MARK: the wiki, beyond its pages

public struct WikiVersion: Decodable, Identifiable, Hashable, Sendable {
    public let id: Int
    public var title: String?
    public var at: Double
    public var by: String?
    public var action: String? // create, edit, delete
    public var after: String?
    public var reason: String?
}

public struct WikiSource: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var title: String?
    public var kind: String? // conversation, message, note, file, link
    public var status: String? // reading, done, failed
    public var error: String?
    public var changes: Int?
    public var addedAt: Double?
}

public struct WikiFinding: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var kind: String?
    public var pages: [String]?
    public var text: String?
    public var change: WikiChange?
}

public struct WikiReview: Decodable, Sendable {
    public var at: Double?
    public var running: Bool?
    public var error: String?
    public var findings: [WikiFinding]?
}

// MARK: from the server's own Claude Code and Codex

public struct LocalSkill: Decodable, Identifiable, Hashable, Sendable {
    public var source: String
    public var name: String
    public var description: String?
    public var origin: String?
    public var id: String { source }
}

public struct HarnessMcp: Decodable, Identifiable, Hashable, Sendable {
    public var key: String
    public var name: String
    public var kind: String?
    public var address: String?
    public var harnesses: [String]?
    public var missing: [String]?
    public var added: Bool?
    public var id: String { key }
}

public struct Account: Decodable, Identifiable, Hashable, Sendable {
    public let id: String
    public var engine: String
    public var name: String
    public var loggedIn: Bool?
    public var detail: String?
}

/// A harness's sign-in running in the server's own terminal (loginEngine with screen): its screen as
/// text, the page to open and the code to type there.
public struct LoginScreen: Decodable, Hashable, Sendable, Identifiable {
    public let id: String
    public var engine: String
    public var account: String?
    public var lines: [String]
    public var url: String?
    public var code: String?
    public var hint: String?
    public var state: String // running, done, failed, cancelled
    public var error: String?
}

public struct EngineStatus: Decodable, Hashable, Sendable {
    public var installed: Bool?
    public var loggedIn: Bool?
    public var version: String?
    public var account: String?
    public var warning: String?
}
