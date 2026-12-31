import Foundation
import Testing
@testable import TucanoCore

@Suite("Decisions in a reply")
struct DecisionCardTests {
    private func fixture<T: Decodable>(_ name: String, as type: T.Type) throws -> T {
        var mobile = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { mobile.deleteLastPathComponent() }
        let data = try Data(contentsOf: mobile.appendingPathComponent("fixtures/decisions.json"))
        let values = try JSONDecoder().decode([String: JSON].self, from: data)
        let entry = try #require(values[name])
        return try entry.decode(type)
    }

    private func decode<T: Decodable>(_ text: String, as type: T.Type) throws -> T {
        try JSONDecoder().decode(type, from: Data(text.utf8))
    }

    @Test("All six kinds show the change under review, in apply order but with their original indices")
    func proposals() throws {
        let m = try fixture("message", as: Message.self)
        let run = try #require(m.run)
        let cards = run.proposals
        try #require(cards.count == 6)
        #expect(run.orderedProposals == [5, 0, 3, 1, 2, 4])
        #expect(cards.map(\.kind) == [.agent, .routine, .routines, .channel, .archive, .team])
        #expect(cards.map(\.forAdmin) == [true, false, false, false, true, true])
        #expect(cards[0].before["limit"] == .number(5000))
        #expect(cards[0].changes["grants"] == .object(["issues": .string("read")]))
        #expect(cards[0].skills.first?.skillId == "review")
        #expect(cards[1].routine["prompt"] == .string("Summarize open reviews."))
        #expect(cards[2].action == "delete" && cards[2].names == ["Previous report"])
        #expect(cards[3].threads && cards[3].members == ["lia"])
        #expect(cards[4].agentIds == ["old-agent"])
        #expect(cards[5].agents.first?.instructions == "Review copy.")
        #expect(cards[5].channel?["name"] == .string("copy"))
    }

    @Test("A pending team takes precedence over a namesake. Missing or ambiguous dependencies block a single apply")
    func dependencies() throws {
        let m = try fixture("message", as: Message.self)
        let run = try #require(m.run)
        let channel = try #require(run.proposals.first { $0.kind == .channel })
        let nina = Agent(id: "writer", name: "NINA")
        #expect(channel.unmet(in: run, team: [nina]) == ["Nina"])
        #expect(channel.unmet(in: nil, team: [nina]) == [])
        #expect(channel.unmet(in: nil, team: [nina, Agent(id: "another", name: "Nina")]) == ["Nina"])
        let draft = try decode(#"{"agentDraft":{"name":"Nina","agentId":"writer","state":"created"}}"#, as: Run.self)
        #expect(channel.unmet(in: draft, team: [nina]) == [])
    }

    @Test("Batch review includes only visible changes and can create dependencies before applying them")
    func batchReview() throws {
        let m = try fixture("message", as: Message.self)
        let run = try #require(m.run)
        func review(_ run: Run, admin: Bool = true, replaced: Set<String> = [], sent: Set<ProposalAddress> = []) -> ProposalReview {
            ProposalReview(run, messageId: m.id, replacements: replaced, forwarded: sent, admin: admin, team: [])
        }
        #expect(review(run).canApply && review(run).count == 6)
        #expect(!review(run, admin: false).canApply)
        #expect(!review(run, replaced: ["channel:release"]).canGroup)
        let first = try #require(run.proposals.first)
        #expect(!review(run, sent: [ProposalAddress(m.id, 0, first)]).canGroup)
        let mixed = try fixture("mixed", as: Message.self)
        let mixedRun = try #require(mixed.run)
        #expect(!review(mixedRun).canGroup && !review(mixedRun).canUndo)
        let withDraft = try decode(#"{"agentDraft":{"name":"Nina","instructions":"Write","web":false,"grants":{}},"proposals":[{"kind":"channel","name":"copy","members":[],"needs":["Nina"]}]}"#, as: Run.self)
        #expect(review(withDraft).count == 2 && review(withDraft).canApply)
        #expect(!review(withDraft, replaced: ["draft"]).canApply)
        #expect(!review(withDraft, admin: false).canApply)
    }

    @Test("Legacy single cards and unrecognized entries never shift the RPC index")
    func versions() throws {
        let old = try fixture("legacy", as: Message.self)
        #expect(old.run?.proposals.first?.key == "channel:design")
        let mixed = try fixture("mixed", as: Message.self)
        let run = try #require(mixed.run)
        try #require(run.proposals.count == 3)
        #expect(run.proposals[0].auto && run.proposals[0].canUndo(admin: false))
        #expect(!run.proposals[0].canUndo(admin: true, at: .distantFuture))
        #expect(run.proposals[1].kind == .unknown)
        #expect(run.proposals[2].pending && run.proposals[2].error == "Name taken")
        let gaps = try decode(#"{"proposals":[null,{"kind":"agent"},{"kind":"channel","name":"c","members":[],"state":"future"},{"kind":"archive","names":["Jo"],"agentIds":["a"]}]}"#, as: Run.self)
        #expect(gaps.proposals.map(\.kind) == [.unknown, .unknown, .unknown, .archive])
        #expect(ProposalAction.apply(3).params("mixed") == ["messageId": .string("mixed"), "index": .number(3)])
    }

    @Test("Routine edits preserve both sets of details without keeping webhook secrets. Malformed grants are not actionable")
    func safety() throws {
        let routine = try decode(#"""
        {"kind":"routine","replaces":"r","routine":{"name":"Check","prompt":"Report","agentId":"lia","conversationId":"",
          "trigger":{"kind":"webhook","token":"hidden","outside":{"url":"hidden"},"includeHistory":false}},
          "was":{"name":"Earlier","trigger":{"kind":"webhook","token":"hidden"}}}
        """#, as: Proposal.self)
        #expect(routine.kind == .routine && routine.key == "routine:r")
        #expect(routine.routine["trigger"] == .object(["kind": .string("webhook"), "outside": .bool(true), "includeHistory": .bool(false)]))
        #expect(routine.was["trigger"] == .object(["kind": .string("webhook")]))
        let malformed = try decode(#"{"kind":"agent","agentId":"lia","changes":{"grants":{"files":"invalid"}}}"#, as: Proposal.self)
        #expect(malformed.kind == .unknown)
    }

    @Test("A forwarded admin action addresses the original message and slot, even without access to its conversation")
    func inbox() throws {
        let inbox = try fixture("inbox", as: Inbox.self)
        let item = try #require(inbox.proposals.first)
        #expect(item.id == "work:4" && item.by == "member")
        #expect(item.proposal?.kind == .archive)
        let card = try #require(item.proposal)
        let seen = ReviewedCards.inbox(item.index, card)
        #expect(seen.current(item.messageId, messages: [:], inbox: inbox.proposals))
        #expect(!seen.current(item.messageId, messages: [:], inbox: []))
        let action = ProposalAction.dismiss(item.index)
        #expect(action.method == "dismissProposal")
        #expect(action.params(item.messageId) == ["messageId": .string("work"), "index": .number(4)])
        let old = try decode(#"{"proposals":[{"id":"m","proposal":{"kind":"future"}},{"id":"m","index":0},{"id":"z","index":-1}]}"#, as: Inbox.self)
        #expect(old.proposals.map(\.id) == ["m:0", "z:-1"])
        #expect(old.proposals.last?.proposal == nil)
    }

    @Test("Only a single edit carries instructions. Batches include an optional draft and report partial results")
    func actions() throws {
        let edit = ProposalAction.apply(2, instructions: "  New instructions\n")
        #expect(edit.method == "applyProposal")
        #expect(edit.params("m") == ["messageId": .string("m"), "index": .number(2), "instructions": .string("New instructions")])
        #expect(ProposalAction.undo(4).params("m") == ["messageId": .string("m"), "index": .number(4)])
        #expect(ProposalAction.undoDraft.params("m") == ["messageId": .string("m"), "draft": .bool(true)])
        #expect(ProposalAction.undoAll.params("m") == ["messageId": .string("m")])
        #expect(ProposalAction.applyAll(draft: true).params("m")["draft"] == .bool(true))
        #expect(ProposalAction.dismissAll(draft: false).params("m")["draft"] == .bool(false))
        let batch = try fixture("batch", as: ProposalsResult.self)
        #expect(batch.applied.first?.index == 1 && batch.failed.first?.index == 3)
        #expect(batch.failed.first?.error == "Name taken" && batch.forwarded == [4])
    }

    @Test("A queued reply cannot reopen an applied card or undone draft. A new card in the same slot is independent")
    func reconnect() throws {
        let before = try decode(#"{"id":"m","run":{"agentDraft":{"id":"d","name":"Nina"},"proposals":[{"id":"same","kind":"channel","name":"design","members":[]}]}}"#, as: Message.self)
        let after = try decode(#"{"id":"m","run":{"agentDraft":{"id":"d","name":"Nina","state":"undone"},"proposals":[{"id":"same","kind":"channel","name":"design","members":[],"state":"applied"}]}}"#, as: Message.self)
        var index = MessageIndex()
        index.put(before)
        index.put(after)
        index.put(before)
        #expect(index.messages.count == 1)
        #expect(index.messages["m"]?.run?.proposals.first?.state == "applied")
        #expect(index.messages["m"]?.run?.agentDraft?.state == "undone")
        let retry = try decode(#"{"id":"m","run":{"proposals":[{"id":"new","kind":"channel","name":"design","members":[]}]}}"#, as: Message.self)
        index.put(retry)
        #expect(index.messages["m"]?.run?.proposals.first?.pending == true)
        let seen = try #require(before.run)
        #expect(!ReviewedCards.reply(seen).current("m", messages: index.messages, inbox: []))
    }

    @Test("Removing a reply invalidates its open review and stops it replacing an earlier proposal")
    func removedProposal() throws {
        var index = MessageIndex()
        let old = try fixture("legacy", as: Message.self)
        index.put(old)
        let key = try #require(old.run?.proposals.first?.key)
        var newer = try decode(#"{"id":"next","at":50,"conversationId":"planning","run":{"proposals":[{"kind":"channel","name":"design","members":[]}]}}"#, as: Message.self)
        index.put(newer)
        let run = try #require(newer.run)
        let review = ReviewedCards.reply(run)
        #expect(review.current(newer.id, messages: index.messages, inbox: []))
        #expect(index.replacements(for: old).contains(key))

        let data = #"{"event":{"type":"messages_removed","conversationId":"planning","ids":["next"],"artifacts":[]}}"#
        guard case .event(.messagesRemoved(let ids))? = Incoming.parse(event: "message", data: data) else {
            Issue.record("Expected a message removal")
            return
        }
        index.remove(ids)
        #expect(!review.current(newer.id, messages: index.messages, inbox: []))
        #expect(index.last(in: old.conversationId)?.id == old.id)
        #expect(!index.replacements(for: old).contains(key))

        // A hidden reply can come back when a person restores an edited version.
        index.put(newer)
        #expect(index.replacements(for: old).contains(key))
        newer.conversationId = "private"
        index.put(newer)
        #expect(!index.replacements(for: old).contains(key))
    }

    @Test("Pending permissions attach by message id, even on finished replies. Older servers used approvalId alone")
    func matching() throws {
        var request = try fixture("access", as: Approval.self)
        let response = try decode(#"{"id":"request","conversationId":"planning","run":{"status":"done"}}"#, as: Message.self)
        let wrong = try decode(#"{"id":"unrelated","conversationId":"planning","run":{"approvalId":"permission"}}"#, as: Message.self)
        #expect(request.belongs(to: response))
        #expect(!request.belongs(to: wrong))
        request.messageId = ""
        #expect(request.belongs(to: wrong))
        request.conversationId = "private"
        #expect(!request.belongs(to: wrong))
    }

    @Test("Only admins, the agent's person and their current substitute can set a standing rule")
    func standingRule() throws {
        var request = try fixture("access", as: Approval.self)
        request.tool = "send_email"
        var owner = Person(id: "owner", name: "Alex")
        let admin = Person(id: "admin", name: "Lee", role: "admin")
        let member = Person(id: "member", name: "Kim")
        let now = Date(timeIntervalSince1970: 100)
        #expect(request.canRemember(viewer: admin, owner: nil))
        #expect(request.canRemember(viewer: owner, owner: owner))
        #expect(!request.canRemember(viewer: member, owner: owner))
        #expect(!request.canRemember(viewer: member, owner: nil))
        owner.delegateTo = "member"
        owner.delegateUntil = 101_000
        #expect(request.canRemember(viewer: member, owner: owner, at: now))
        let picked = try JSONDecoder().decode(Person.self, from: Data(#"{"id":"member","role":"member","access":{"mode":"picked"}}"#.utf8))
        #expect(!request.canRemember(viewer: picked, owner: owner, at: now))
        #expect(!request.canRemember(viewer: member, owner: owner, at: now.addingTimeInterval(1)))
        request.canAlways = false
        #expect(!request.canRemember(viewer: admin, owner: owner))
        let once = try #require(request.decision(approve: true, always: true))
        #expect(once["decision"] == .string("approved") && once["always"] == nil)
        request.canAlways = true
        request.tool = "request_access"
        #expect(!request.canRemember(viewer: admin, owner: owner))
    }

    @Test("What can be allowed for good is what the server says, wherever the action runs")
    func serverSaysAlways() throws {
        for (connector, tool) in [("navegador", "browser_click"), ("whatsapp", "whatsapp_send"), ("laptop", "node_bash")] {
            var request = try fixture("access", as: Approval.self)
            request.connectorId = connector
            request.tool = tool
            request.args = [:]
            request.canAlways = true
            #expect(request.decision(approve: true, always: true)?["always"] == .bool(true))
            request.canAlways = false
            #expect(request.decision(approve: true, always: true)?["always"] == nil)
        }
    }

    @Test("A write grant has two choices, neither of which remembers a generic tool approval")
    func access() throws {
        var request = try fixture("access", as: Approval.self)
        #expect(request.asksForWrite && request.noReadOnly && !request.mayRemember)
        let approve: [String: JSON] = ["id": .string("permission"), "decision": .string("approved")]
        #expect(request.decision(approve: true, always: true) == approve)
        #expect(request.decision(approve: true, askEach: true)?["askEach"] == .bool(true))
        let missing = try decode(#"{"id":"bad","tool":"request_access","args":{"level":"read_write"},"state":"pending"}"#, as: Approval.self)
        #expect(missing.needsFullApp && missing.decision(approve: true) == nil)
        #expect(request.decision(approve: false, reason: "Later") == ["id": .string("permission"), "decision": .string("refused"), "reason": .string("Later")])
        request.args = ["level": .string("read")]
        #expect(!request.asksForWrite && request.decision(approve: true) == approve)
        #expect(request.decision(approve: true, askEach: true) == nil)
        request.args = [:]
        #expect(request.needsFullApp && request.decision(approve: true) == nil)
        request.tool = "connect_account"
        #expect(request.connectionParams == ["id": .string("issues"), "approval": .string("permission")])
        #expect(request.decision(approve: true) == nil && request.decision(approve: false) != nil)
        request.tool = "request_key"
        #expect(request.needsFullApp && request.decision(approve: true) == nil)
    }

    @Test("A shared inbox is authoritative. A personal account or computer belongs to its owner alone")
    func authority() throws {
        var request = try fixture("access", as: Approval.self)
        var inbox = Inbox()
        #expect(!request.canDecide(you: "me", inbox: inbox))
        #expect(!request.canDecide(you: "me", inbox: nil))
        #expect(request.canDecide(you: nil, inbox: nil))
        inbox.approvals = [request]
        #expect(request.canDecide(you: "me", inbox: inbox))
        #expect(!request.canDecide(you: "me", inbox: inbox, at: .distantFuture))
        request.computerOwner = "someone"
        #expect(!request.canDecide(you: "me", inbox: inbox))
        request.computerOwner = nil
        request.account = "someone"
        #expect(!request.canDecide(you: "me", inbox: inbox))
        #expect(Approval.merged([request], inbox: nil, you: "me").isEmpty)
    }

    @Test("Inbox and event races yield one approval and a stale snapshot cannot reverse a decision")
    func events() throws {
        let request = try fixture("access", as: Approval.self)
        var inbox = Inbox()
        inbox.approvals = [request]
        let pending = Approval.merged([request, request], inbox: inbox, you: "me")
        #expect(pending.count == 1 && pending.first?.isPending == true)
        var settled = request
        settled.state = "approved"
        settled.result = "not_run"
        let current = Approval.merged(pending + [settled, request], inbox: inbox, you: "me")
        #expect(current == [settled])
        #expect(Approval.merged([request], inbox: nil, you: "me", previous: current) == [settled])
        #expect(Approval.merged([], inbox: nil, you: "me", previous: current).isEmpty)
        #expect(!settled.canDecide(you: "me", inbox: inbox))
    }
}
