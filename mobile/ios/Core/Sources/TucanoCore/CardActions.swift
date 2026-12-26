import Foundation

/// The exact card addressed by an action. A forwarded card can be the only part of the
/// message an admin sees, so neither the visible position nor the conversation is an address.
public enum ProposalAction: Equatable, Sendable, Identifiable {
    public var id: String { method }
    case apply(Int, instructions: String? = nil), dismiss(Int), undo(Int)
    case applyAll(draft: Bool), dismissAll(draft: Bool), undoAll
    case undoDraft

    public var method: String {
        switch self {
        case .apply: "applyProposal"
        case .dismiss: "dismissProposal"
        case .undo, .undoDraft: "undoProposal"
        case .applyAll: "applyProposals"
        case .dismissAll: "dismissProposals"
        case .undoAll: "undoProposals"
        }
    }

    public func params(_ messageId: String) -> [String: JSON] {
        var p: [String: JSON] = ["messageId": .string(messageId)]
        switch self {
        case .apply(let index, let instructions):
            p["index"] = .number(Double(index))
            if let instructions { p["instructions"] = .string(instructions.trimmingCharacters(in: .whitespacesAndNewlines)) }
        case .dismiss(let index), .undo(let index): p["index"] = .number(Double(index))
        case .applyAll(let draft), .dismissAll(let draft): p["draft"] = .bool(draft)
        case .undoDraft: p["draft"] = .bool(true)
        case .undoAll: break
        }
        return p
    }
}

extension Approval {
    public var isAccess: Bool { tool == "request_access" }
    public var isConnection: Bool { tool == "connect_account" }
    public var asksForWrite: Bool { isAccess && args["level"] == .string("read_write") }
    public var noReadOnly: Bool { asksForWrite && args["noReadOnly"] == .bool(true) }
    public var needsFullApp: Bool {
        connectorId == "cofre" || tool == "request_key" || tool.isEmpty ||
        ((isAccess || isConnection) && connectorId.isEmpty) ||
        (isAccess && !asksForWrite && (args["level"] != .string("read") || args["noReadOnly"] == .bool(true)))
    }
    public var mayRemember: Bool {
        canAlways && !highRisk && account == nil && computerOwner == nil && !isAccess && !isConnection && !needsFullApp &&
        !["navegador", "apps", "whatsapp"].contains(connectorId) &&
        !["open_pr", "composio_remote_workbench", "composio_remote_bash_tool", "node_approved"].contains(tool.lowercased())
    }

    /// A requester may approve their own action without being allowed to change the agent's rules.
    public func canRemember(viewer: Person?, owner: Person?, at date: Date = .now) -> Bool {
        guard mayRemember, let viewer else { return false }
        if viewer.isAdmin || owner?.id == viewer.id { return true }
        return !viewer.restricted && owner?.covering(now: date) == viewer.id
    }

    public func isOpen(at date: Date = .now) -> Bool {
        !id.isEmpty && isPending && (expiresAt == 0 || expiresAt > date.timeIntervalSince1970 * 1000)
    }

    /// The server computes the inbox with its current permissions, including delegated approvals,
    /// personal accounts, and actions the requester may allow. Old single-user servers have no inbox.
    public func canDecide(you: String?, inbox: Inbox?, at date: Date = .now) -> Bool {
        guard isOpen(at: date), account == nil || account == you, computerOwner == nil || computerOwner == you else { return false }
        guard let inbox else { return you == nil }
        return inbox.approvals.contains { $0.id == id && $0.isOpen(at: date) }
    }

    public func belongs(to message: Message) -> Bool {
        guard conversationId.isEmpty || conversationId == message.conversationId else { return false }
        return messageId.isEmpty ? message.run?.approvalId == id : messageId == message.id
    }

    /// An inbox update can arrive before the approval event or after it was decided. A new
    /// snapshot may omit records after access changes. Only merge old records still present.
    public static func merged(_ current: [Approval], inbox: Inbox?, you: String?, previous: [Approval] = []) -> [Approval] {
        let old = Dictionary(previous.map { ($0.id, $0) }, uniquingKeysWith: { a, b in a.isPending ? b : a })
        var byId: [String: Approval] = [:]
        var order: [String] = []
        for a in current + (inbox?.approvals ?? []) where !a.id.isEmpty && (a.account == nil || a.account == you) {
            if byId[a.id] == nil { order.append(a.id) }
            if let known = byId[a.id] ?? old[a.id], known.account == a.account, !known.isPending,
               a.isPending || (known.result != nil && a.result == nil) {
                byId[a.id] = known
            } else {
                byId[a.id] = a
            }
        }
        return order.compactMap { byId[$0] }
    }

    /// Connecting an account is completed by the connector itself. It is never a manual approval.
    public func decision(approve: Bool, reason: String? = nil, always: Bool = false, askEach: Bool = false) -> [String: JSON]? {
        guard isOpen(), !approve || (!isConnection && !needsFullApp && (!askEach || asksForWrite)) else { return nil }
        var p: [String: JSON] = ["id": .string(id), "decision": .string(approve ? "approved" : "refused")]
        if approve && always && mayRemember { p["always"] = .bool(true) }
        if approve && askEach && asksForWrite { p["askEach"] = .bool(true) }
        if !approve, let reason = reason?.trimmingCharacters(in: .whitespacesAndNewlines), !reason.isEmpty { p["reason"] = .string(reason) }
        return p
    }

    public var connectionParams: [String: JSON]? {
        guard isConnection, isOpen(), !connectorId.isEmpty else { return nil }
        return ["id": .string(connectorId), "approval": .string(id)]
    }
}

/// A retry can write a different proposal at the same index. Only the one sent to
/// admins should be marked as forwarded.
public struct ProposalAddress: Hashable, Sendable {
    public let messageId: String
    public let index: Int
    private let card: String?
    public init(_ messageId: String, _ index: Int, _ proposal: Proposal) {
        self.messageId = messageId
        self.index = index
        card = proposal.id ?? proposal.key
    }
}

/// The RPC uses an index, so check that it still refers to what the person reviewed.
/// In the admin inbox only the forwarded card is visible, never the rest of its reply.
public enum ReviewedCards: Sendable {
    case reply(Run)
    case inbox(Int, Proposal)

    public func current(_ messageId: String, messages: [String: Message], inbox: [InboxProposal]) -> Bool {
        switch self {
        case .reply(let seen):
            guard let live = messages[messageId]?.run, !live.isWorking else { return false }
            return live.proposals == seen.proposals && live.agentDraft == seen.agentDraft
        case .inbox(let index, let card):
            return inbox.contains { $0.messageId == messageId && $0.index == index && $0.proposal == card }
        }
    }
}

/// The server applies every open proposal in the reply. It accepts a separate opt-in
/// for the draft. Never submit an older card, a forwarded one or an unsupported shape
/// behind a group button, or try to use an agent that this group cannot create.
public struct ProposalReview {
    public let replaced: Set<Int>
    public let draftReplaced: Bool
    public let includeDraft: Bool
    public let pending: [Int]
    public let canGroup: Bool
    public let canApply: Bool
    public let undoDraft: Bool
    public let undoable: [Int]
    public let canUndo: Bool
    public var count: Int { pending.count + (includeDraft ? 1 : 0) }
    public var undoCount: Int { undoable.count + (undoDraft ? 1 : 0) }

    public init(_ run: Run, messageId: String, replacements: Set<String>, forwarded: Set<ProposalAddress>, admin: Bool, team: [Agent], at date: Date = .now) {
        let cards = run.proposals
        let draft = run.agentDraft
        let order = run.orderedProposals
        let changed = Set(cards.indices.filter { i in
            guard cards[i].pending, let key = cards[i].key else { return false }
            return replacements.contains(key)
        })
        replaced = changed
        draftReplaced = replacements.contains("draft")
        let creatingDraft = admin && draft?.supported == true && draft?.state == nil && !replacements.contains("draft")
        includeDraft = creatingDraft
        let open = order.filter { cards[$0].pending }
        pending = open
        let known = !run.isWorking && !messageId.isEmpty && cards.allSatisfy { $0.kind != .unknown }
        let safe = known && changed.isEmpty && open.allSatisfy { !forwarded.contains(ProposalAddress(messageId, $0, cards[$0])) }
        canGroup = safe
        canApply = safe && open.allSatisfy {
            cards[$0].unmet(in: run, team: team, creatingDraft: creatingDraft, creatingTeams: admin).isEmpty
        }
        let undo = order.reversed().filter { cards[$0].state == "applied" && cards[$0].undo != nil }
        undoable = undo
        let withDraft = draft?.state == "created" && draft?.undo != nil
        undoDraft = withDraft
        canUndo = known && (!withDraft || (admin && draft?.supported == true && draft?.undo?.available(at: date) == true)) &&
            undo.allSatisfy { cards[$0].canUndo(admin: admin, at: date) }
    }
}
