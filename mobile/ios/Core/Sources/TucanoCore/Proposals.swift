import Foundation

/// Only the deadline is public UI data. Previous routine configurations and server stamps stay out of the card.
public struct ProposalUndo: Decodable, Hashable, Sendable {
    public let until: Double
    public func available(at date: Date = .now) -> Bool { until > date.timeIntervalSince1970 * 1000 }
}

/// One card at its original position in a reply. Unknown or incomplete cards remain visible but cannot be applied.
public struct Proposal: Decodable, Hashable, Sendable {
    public enum Kind: String, Sendable { case agent, routine, routines, channel, team, archive, unknown }
    public let kind: Kind
    public let id: String?
    public let reason: String?
    public let state: String?
    public let error: String?
    public let auto: Bool
    public let undo: ProposalUndo?
    public let appliedId: String?
    public let needs: [String]
    public let agentId: String?
    public let changes: [String: JSON]
    public let before: [String: JSON]
    public let skills: [SkillChange]
    public let routine: [String: JSON]
    public let was: [String: JSON]
    public let replaces: String?
    public let action: String?
    public let ids: [String]
    public let names: [String]
    public let name: String
    public let topic: String?
    public let threads: Bool
    public let members: [String]
    public let agents: [AgentDraft]
    public let channel: [String: JSON]?
    public let agentIds: [String]

    public struct SkillChange: Decodable, Hashable, Sendable {
        public let skillId: String
        public let on: Bool
    }

    enum K: String, CodingKey {
        case kind, id, reason, state, error, auto, undo, appliedId, needs, agentId, changes, before, skills
        case routine, was, replaces, action, ids, names, name, topic, threads, members, agents, channel, agentIds
    }

    public init(from d: Decoder) throws {
        guard let c = try? d.container(keyedBy: K.self) else {
            self = try JSON.object([:]).decode(Proposal.self)
            return
        }
        id = c.maybe(.id)
        reason = c.maybe(.reason)
        state = c.maybe(.state)
        error = c.maybe(.error)
        auto = c.value(.auto, false)
        undo = c.maybe(.undo)
        appliedId = c.maybe(.appliedId)
        needs = c.value(.needs, [])
        agentId = c.maybe(.agentId)
        changes = c.value(.changes, [:])
        before = c.value(.before, [:])
        skills = c.value(.skills, [])
        routine = Self.routineDetails(c.value(.routine, [:]))
        was = Self.routineDetails(c.value(.was, [:]))
        replaces = c.maybe(.replaces)
        action = c.maybe(.action)
        ids = c.value(.ids, [])
        names = c.value(.names, [])
        name = c.value(.name, "")
        topic = c.maybe(.topic)
        threads = c.value(.threads, false)
        members = c.value(.members, [])
        agents = c.value(.agents, [])
        channel = c.maybe(.channel)
        agentIds = c.value(.agentIds, [])
        let parsed = Kind(rawValue: c.value(.kind, "")) ?? .unknown
        func text(_ field: JSON?) -> Bool {
            guard case .string(let s)? = field else { return false }
            return !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        func strings(_ key: K) -> Bool {
            guard let values: [String] = c.maybe(key) else { return false }
            return values.allSatisfy { text(.string($0)) }
        }
        func validChanges(_ fields: [String: JSON]) -> Bool {
            if let access = fields["grants"] {
                guard let grants = try? access.decode([String: String].self),
                      grants.values.allSatisfy({ ["none", "read", "read_write"].contains($0) }) else { return false }
            }
            if let folders = fields["folders"] {
                guard case .array(let list) = folders else { return false }
                for entry in list {
                    guard case .object(let folder) = entry, text(folder["path"]), case .bool? = folder["readOnly"] else { return false }
                }
            }
            return true
        }
        let valid: Bool
        switch parsed {
        case .agent:
            let changesPresent = (try? c.decode([String: JSON].self, forKey: .changes)) != nil
            let validSkills = !c.contains(.skills) || (try? c.decode([SkillChange].self, forKey: .skills)) != nil
            valid = text(.string(agentId ?? "")) && changesPresent && (!changes.isEmpty || !skills.isEmpty) &&
                validChanges(changes) && validSkills && skills.allSatisfy { text(.string($0.skillId)) }
        case .routine:
            // An empty conversation id posts in the agent's DM.
            let destination: Bool
            if case .string? = routine["conversationId"] { destination = true } else { destination = false }
            let timing: Bool
            if case .object(let trigger)? = routine["trigger"] {
                timing = ["webhook", "poll", "quiet"].contains(trigger["kind"]?.plain ?? "")
            } else if case .object? = routine["schedule"] { timing = routine["trigger"] == nil }
            else { timing = false }
            valid = text(routine["name"]) && text(routine["prompt"]) && destination && timing &&
                (text(routine["agentId"]) || !needs.isEmpty)
        case .routines:
            valid = !ids.isEmpty && strings(.ids) && strings(.names) && ids.count == names.count &&
                ["enable", "disable", "delete"].contains(action ?? "")
        case .archive: valid = !agentIds.isEmpty && strings(.agentIds) && strings(.names) && agentIds.count == names.count
        case .channel: valid = text(.string(name)) && strings(.members)
        case .team:
            valid = !agents.isEmpty && agents.allSatisfy(\.supported) && (!c.contains(.channel) || text(channel?["name"]))
        case .unknown: valid = false
        }
        let knownState = !c.contains(.state) || ["applied", "dismissed", "undone"].contains(state ?? "")
        kind = valid && knownState && (!c.contains(.needs) || strings(.needs)) ? parsed : .unknown
    }

    /// Reviewing a webhook needs its scope, never its URL, relay id or secret.
    private static func routineDetails(_ input: [String: JSON]) -> [String: JSON] {
        guard case .object(let trigger)? = input["trigger"], trigger["kind"] == .string("webhook") else { return input }
        var visible: [String: JSON] = ["kind": .string("webhook")]
        if case .object? = trigger["outside"] { visible["outside"] = .bool(true) }
        if case .bool(let history)? = trigger["includeHistory"] { visible["includeHistory"] = .bool(history) }
        var sanitized = input
        sanitized["trigger"] = .object(visible)
        return sanitized
    }

    public var pending: Bool { state == nil }
    public var forAdmin: Bool { kind == .agent || kind == .team || kind == .archive }

    /// Same identity as proposalKey in src/shared/types.ts. A later reply about it replaces an open card.
    public var key: String? {
        switch kind {
        case .agent: return "agent:" + (agentId ?? "")
        case .routine:
            if let replaces { return "routine:" + replaces }
            let target = routine["agentId"]?.plain ?? ""
            return "routine:" + (target.isEmpty ? needs.first ?? "" : target) + ":" + (routine["name"]?.plain ?? "").lowercased()
        case .routines: return "routines:" + (action ?? "") + ":" + ids.sorted().joined(separator: ",")
        case .archive: return "archive:" + agentIds.sorted().joined(separator: ",")
        case .channel: return "channel:" + name
        case .team: return "team:" + (channel?["name"]?.plain ?? agents.map { $0.name.lowercased() }.sorted().joined(separator: ","))
        case .unknown: return nil
        }
    }

    public func matches(_ other: Proposal) -> Bool {
        if id != nil || other.id != nil { return id == other.id }
        return key != nil && key == other.key
    }

    public func canUndo(admin: Bool, at date: Date = .now) -> Bool {
        state == "applied" && kind != .unknown && (admin || !forAdmin) && undo?.available(at: date) == true
    }

    /// Agents made by this reply have to be created first. A matching name elsewhere only counts
    /// when it identifies exactly one existing agent and no card here is about to create it.
    public func unmet(in run: Run?, team: [Agent], creatingDraft: Bool = false, creatingTeams: Bool = false) -> [String] {
        needs.filter { name in
            func same(_ candidate: String) -> Bool { candidate.lowercased() == name.lowercased() }
            let draft = run?.agentDraft
            let matches = (run?.proposals ?? []).filter { $0.kind == .team && $0.agents.contains { same($0.name) } }
            if let draft, same(draft.name), draft.state == "created", draft.agentId != nil { return false }
            if matches.contains(where: { $0.state == "applied" }) { return false }
            if let draft, same(draft.name), draft.state == nil { return !creatingDraft }
            if matches.contains(where: \.pending) { return !creatingTeams }
            return team.filter { !$0.archived && $0.kind != "tuca" && same($0.name) }.count != 1
        }
    }
}

public struct InboxProposal: Identifiable, Decodable, Hashable, Sendable {
    public let messageId: String
    public let index: Int
    public let agentId: String
    public let by: String
    public let at: Double
    public let proposal: Proposal?
    public var id: String { "\(messageId):\(index)" }

    enum K: String, CodingKey { case id, index, by, at, agentId, proposal }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        messageId = try c.decode(String.self, forKey: .id)
        index = try c.decodeIfPresent(Int.self, forKey: .index) ?? 0
        agentId = c.value(.agentId, "")
        by = c.value(.by, "")
        at = c.value(.at, 0)
        proposal = !messageId.isEmpty && index >= 0 ? c.maybe(.proposal) : nil
    }
}

public struct ProposalsResult: Decodable, Sendable {
    public struct Applied: Decodable, Sendable { public let index: Int; public let id: String }
    public struct Failure: Decodable, Sendable { public let index: Int; public let error: String }
    public struct Draft: Decodable, Sendable { public let agentId: String?; public let error: String? }
    public let applied: [Applied]
    public let failed: [Failure]
    public let forwarded: [Int]
    public let draft: Draft?
}

/// A queued message from before a decision must not offer it again, including after reconnect.
/// Distinct cards can occupy the same index when a reply is retried.
extension Message {
    public func keepingDecisions(from earlier: Message?) -> Message {
        guard let earlier, earlier.id == id, earlier.conversationId == conversationId,
              let old = earlier.run, var incoming = run else { return self }
        if let d = incoming.agentDraft, let prior = old.agentDraft, prior.state != nil,
           prior.id == d.id, prior.id != nil || prior.name == d.name,
           d.state == nil || prior.state == "undone" {
            incoming.agentDraft = prior
        }
        for i in incoming.proposals.indices where old.proposals.indices.contains(i) {
            let prior = old.proposals[i], next = incoming.proposals[i]
            guard prior.state != nil, prior.matches(next),
                  next.pending || prior.state == "undone" else { continue }
            incoming.proposals[i] = prior
        }
        var updated = self
        updated.run = incoming
        return updated
    }
}

extension Run {
    /// Review in the same order the core applies the group. Keep the original RPC indices.
    public var orderedProposals: [Int] {
        let order: [Proposal.Kind] = [.team, .agent, .channel, .routine, .routines, .archive, .unknown]
        return proposals.indices.sorted {
            let a = order.firstIndex(of: proposals[$0].kind) ?? order.count
            let b = order.firstIndex(of: proposals[$1].kind) ?? order.count
            return a == b ? $0 < $1 : a < b
        }
    }
}
