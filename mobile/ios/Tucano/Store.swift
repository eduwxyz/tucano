import Foundation
import Observation
import TucanoCore
import UIKit
import UserNotifications

/// What the server answered when it said no, in its own words, for a form to show.
struct Refusal: LocalizedError {
    let why: String
    var offline = false // the server wasn't reached: nothing was refused
    init(_ why: String, offline: Bool = false) { self.why = why; self.offline = offline }
    var errorDescription: String? { why }
}

/// One Tucano, live: the snapshot it sends when the line opens, kept current by its events.
/// Everything the screens show comes from here, and every action goes through here.
@MainActor @Observable
final class Store {
    enum Phase: Equatable { case connecting, live, offline, signedOut }

    let offline: Offline
    @ObservationIgnored var flushingQueue = false
    @ObservationIgnored var stopped = false
    let server: Server
    private let link: Link
    private var task: Task<Void, Never>?

    var phase: Phase = .connecting {
        didSet {
            if phase == .signedOut {
                Offline.erase(server.id)
                offline.reset()
                chatPins = []
                favorites = []
                muted = []
                pushTask?.cancel()
                pushReady = false
                inbox = nil
                approvalEvents = []
                approvals = []
                decidingApprovals = []
                decidingProposals = []
                forwarded = []
                memories = []
                people = []
                routines = []
                artifacts = []
                connectors = []
                skills = []
                drafts.removeAll()
                draftPresenceRevision += 1
                openDrafts.removeAll()
                index = MessageIndex()
                conversations = []
                agents = []
                revision += 1
                loaded = false
            }
        }
    }
    var settings = Settings()
    var agents: [Agent] = []
    var conversations: [Conversation] = []
    private var approvalEvents: [Approval] = []
    private(set) var decidingApprovals: Set<String> = []
    private(set) var decidingProposals: Set<String> = []
    private(set) var forwarded: Set<ProposalAddress> = []
    private(set) var approvals: [Approval] = []

    private func refreshApprovals() {
        approvals = Approval.merged(approvalEvents, inbox: inbox, you: you)
    }

    var routines: [Routine] = []
    var memories: [Memory] = []
    var connectors: [Connector] = []
    var skills: [Skill] = []
    var artifacts: [Artifact] = []
    var computers: [String: ComputerInfo] = [:] // by agent
    var browsers: [String: BrowserView] = [:] // by agent
    var isolatedComputers = false // agents can have an isolated Linux computer (Docker is there)
    // People: who has access, who this phone is, and what waits on them. An older server (before
    // people, 0.2.14) sends none of this: it has one person, and everything is theirs.
    var asks: [Ask] = [] // work handed down the tree (OrgScreen), open or just ended
    var org = false // this Tucano knows who answers to whom (an older one doesn't: nothing of it shows)
    var people: [Person] = []
    var former: [Person] = [] // those who left, for what they wrote before
    var you: String?
    var needsName = false // the owner hasn't said their name yet
    var inbox: Inbox? // nil: an older server, where what waits is read from the messages
    var route: Route? // a screen to open from anywhere (a card that created an agent); the open tab takes it
    // The messages, read only through `revision`: a reply streaming in word by word changes its
    // own LiveText (live(_:)), not every screen that lists messages, and the other changes come
    // together at most ten times a second (bump). The screens stay still while agents write.
    @ObservationIgnored private var index = MessageIndex()
    private var stored: [String: Message] { index.messages }
    var messages: [String: Message] { _ = revision; return stored }
    private(set) var revision = 0 // goes up with every change to the messages, for the lists that read them
    @ObservationIgnored private var lives: [String: LiveText] = [:]
    @ObservationIgnored private var pendingText: [String: String] = [:]
    @ObservationIgnored private var flushing = false
    @ObservationIgnored private var bumping = false
    @ObservationIgnored private var lastBump = Date.distantPast
    var wikiRevision = 0 // goes up when the wiki changed
    /// The conversations on screen, the top one last (a thread's sheet over its channel): their
    /// notifications stay quiet, and the server keeps the top one read.
    private(set) var onScreen: [String] = []
    var openConversation: String? { onScreen.last }
    /// What's typed and not sent yet, per conversation (and thread): kept when the person leaves,
    /// and while the app is away.
    @ObservationIgnored private(set) var drafts: [String: String] = [:]
    /// Conversations whose whole history is here (the snapshot brings only the latest).
    private var cursors: [String: Double] = [:]
    private(set) var wholeHistory: Set<String> = []
    @ObservationIgnored private var syncing = false // a snapshot is on its way: text chunks before it are in it
    var problem: String? // an action that didn't go through, for a banner
    var notice: String? // something that went well, for a moment
    @ObservationIgnored private var loaded = false // a snapshot came, at least once

    init(server: Server, token: String) {
        let local = Offline(server.id)
        offline = local
        chatPins = local.chatPins()
        favorites = local.favorites()
        muted = local.muted()
        self.server = server
        link = Link(origin: server.origin, token: token, pin: server.pin)
        drafts = UserDefaults.standard.dictionary(forKey: draftsKey) as? [String: String] ?? [:]
        if let cached = offline.recent() {
            agents = cached.agents
            conversations = cached.conversations
            people = cached.people
            you = cached.you
            index = MessageIndex(Dictionary(cached.messages.map { ($0.id, $0) }, uniquingKeysWith: { $1 }))
        }
    }

    private var draftsKey: String { "drafts-\(server.id.uuidString)" }

    // Invalidate inbox rows only when a main draft appears or disappears.
    private var draftPresenceRevision = 0
    func hasMainDraft(_ id: String) -> Bool {
        _ = draftPresenceRevision
        return drafts[id + "|"] != nil
    }

    @ObservationIgnored private var openDrafts: [String: ChatDraft] = [:]

    func draft(_ conversationId: String, thread: String?) -> ChatDraft {
        let key = conversationId + "|" + (thread ?? "")
        if let draft = openDrafts[key] { return draft }
        let draft = ChatDraft(text: drafts[key] ?? "") { [weak self] value in
            self?.keepDraft(value, conversationId, thread: thread)
        }
        offline.restore(draft, key: key)
        draft.mediaChanged = { [weak self, weak draft] in
            guard let self, let draft, !self.stopped, self.phase != .signedOut else { return }
            do { try self.offline.save(draft, key: key) }
            catch { self.problem = String(localized: "Estes anexos só estão salvos nesta sessão.") }
        }
        openDrafts[key] = draft
        return draft
    }

    private func keepDraft(_ text: String, _ conversationId: String, thread: String?) {
        let key = conversationId + "|" + (thread ?? "")
        guard !stopped && phase != .signedOut else { return }
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : text
        guard drafts[key] != value else { return }
        let hadDraft = drafts[key] != nil
        drafts[key] = value
        if thread == nil && hadDraft != (value != nil) { draftPresenceRevision += 1 }
        UserDefaults.standard.set(drafts, forKey: draftsKey)
    }

    /// A conversation came on screen, or went: its notifications quiet, read on the server.
    func opened(_ conversationId: String) {
        onScreen.append(conversationId) // counted: a thread over its channel is the same one twice
        tellViewing()
    }
    func closed(_ conversationId: String) {
        guard let i = onScreen.lastIndex(of: conversationId) else { return }
        onScreen.remove(at: i)
        tellViewing()
    }
    private func tellViewing() {
        let top = openConversation
        if let top, UIApplication.shared.applicationState != .background { markRead(top) }
        Task { await link.viewing(UIApplication.shared.applicationState == .background ? nil : top) }
    }
    func markRead(_ conversationId: String) {
        guard conversation(conversationId)?.unread ?? 0 > 0 else { return }
        if let i = conversations.firstIndex(where: { $0.id == conversationId }) { conversations[i].unread = 0 }
        Task { try? await link.call("markRead", ["conversationId": .string(conversationId)]) }
    }

    /// The app came back: after more than a moment away the line is likely dead (iOS froze it, and
    /// a quiet line says nothing either way for up to 25 s), so a new one now. After a moment only,
    /// the open conversation counts as seen again, and a server that doesn't take that has lost the
    /// line too.
    func resume() {
        let away = pausedAt.map { Date().timeIntervalSince($0) } ?? 0
        pausedAt = nil
        Task {
            if Link.stale(away: away, quiet: await link.quiet()) { await link.reconnect(); return }
            let top = openConversation
            if let top { markRead(top) }
            if await !link.viewing(top, timeout: 5) { await link.reconnect() }
        }
    }
    /// The app went away: nothing is on screen for the server.
    func pause() {
        pausedAt = Date()
        Task { await link.viewing(nil) }
    }
    @ObservationIgnored private var pausedAt: Date?

    func start() {
        stopped = false
        guard task == nil else { return }
        task = Task { [weak self] in
            guard let self else { return }
            for await incoming in await link.incoming() { await self.handle(incoming) }
        }
    }

    func stop() {
        stopped = true
        pushTask?.cancel()
        pushTask = nil
        if PushCenter.shared.liveServer == server.id.uuidString { PushCenter.shared.liveServer = nil }
        task?.cancel()
        task = nil
        Task { await link.stop() }
    }

    private func handle(_ incoming: Incoming) async {
        switch incoming {
        case .hello:
            phase = .connecting
            await reload()
            tellViewing()
        // The line is back; with no snapshot yet (it failed when the line opened), one first.
        case .ping: if phase == .offline { if loaded { phase = .live; flushQueue(); registerPush() } else { await reload() } }
        case .down: if phase != .signedOut { phase = .offline }
        case .event(let e): apply(e)
        case .notify(let title, let body, let conversationId):
            if body == "signed-out" { phase = .signedOut; return }
            notify(title: title, body: body, conversationId: conversationId)
        case .response: break
        case .synced: syncing = false
        }
    }

    /// The whole state again: when the line opens, and when pulled down.
    func reload() async {
        // Until the snapshot's answer passes in the stream (.synced): the chunks before it are in it.
        syncing = true
        do {
            let snap = try await link.call("snapshot", as: Snapshot.self)
            guard !stopped, phase != .signedOut else { return }
            settings = snap.settings
            agents = snap.agents
            conversations = snap.conversations
            if you != snap.you { forwarded = [] }
            let visible = Set(snap.approvals.map(\.id))
            // Pending inbox-only records disappear as soon as the server withdraws them.
            approvalEvents = Approval.merged(snap.approvals, inbox: snap.inbox, you: snap.you, previous: you == snap.you ? approvals : [])
                .filter { visible.contains($0.id) || !$0.isPending }
            routines = snap.routines
            memories = snap.memories
            connectors = snap.connectors
            skills = snap.skills
            isolatedComputers = snap.isolatedComputers
            artifacts = snap.artifacts
            computers = Dictionary(snap.computers.map { ($0.agentId, $0) }, uniquingKeysWith: { $1 })
            browsers = Dictionary(snap.browsers.map { ($0.agentId, $0) }, uniquingKeysWith: { $1 })
            var fresh = Dictionary(snap.messages.map { m in
                (m.id, m.keepingDecisions(from: you == snap.you ? stored[m.id] : nil))
            }, uniquingKeysWith: { $1 })
            // A revived thread can predate the continuous window by years.
            var bounds = snap.since ?? [:]
            if snap.since == nil {
                for m in snap.messages { bounds[m.conversationId] = min(bounds[m.conversationId] ?? .infinity, m.at) }
            }
            for m in stored.values where loaded && m.at < (bounds[m.conversationId] ?? -.infinity) && fresh[m.id] == nil {
                fresh[m.id] = m
            }
            // Only join windows that share an item inside both continuous ranges.
            // A reply from before either boundary cannot prove continuity.
            var complete: Set<String> = snap.since == nil ? [] : Set(snap.conversations.map(\.id)).subtracting(bounds.keys)
            if loaded, snap.since != nil {
                for m in snap.messages {
                    let chat = m.conversationId
                    guard let start = bounds[chat], m.at >= start, stored[m.id] != nil else { continue }
                    if wholeHistory.contains(chat) { complete.insert(chat) }
                    else if let prior = cursors[chat], m.at >= prior { bounds[chat] = min(start, prior) }
                }
            }
            cursors = bounds
            wholeHistory = complete
            index = MessageIndex(fresh)
            pendingText = [:]
            for (id, live) in lives { live.text = stored[id]?.text ?? live.text }
            people = snap.people
            former = snap.former
            you = snap.you
            needsName = snap.needsName
            inbox = snap.inbox ?? (snap.you == nil ? nil : Inbox())
            refreshApprovals()
            asks = snap.asks
            org = snap.org
            revision += 1
            loaded = true
            phase = .live
            try? offline.cache(snap)
            flushQueue()
            registerPush()
        } catch Link.Failure.signedOut {
            syncing = false
            phase = .signedOut
        } catch {
            syncing = false
            // A key taken off stays said: the snapshot can't come without one (only a hello clears it).
            if phase != .signedOut { phase = .offline }
        }
    }

    private func apply(_ e: Event) {
        switch e {
        case .message(let m):
            // Its text already has the words that came before it.
            pendingText[m.id] = nil
            index.put(m)
            lives[m.id]?.text = m.text
            bump()
        case .delta(let id, let text):
            // Before the snapshot's answer: already in it.
            guard stored[id] != nil, !syncing else { return }
            pendingText[id, default: ""] += text
            flushText()
        case .agent(let a): upsert(&agents, a)
        case .conversation(let c): upsert(&conversations, c)
        case .conversationRemoved(let id): conversations.removeAll { $0.id == id }
        case .messagesRemoved(let ids):
            for id in ids { pendingText[id] = nil }
            index.remove(ids)
            bump()
        case .approval(let a):
            approvalEvents = Approval.merged(approvalEvents + [a], inbox: nil, you: you)
            refreshApprovals()
        case .routine(let r): upsert(&routines, r)
        case .routineRemoved(let id): routines.removeAll { $0.id == id }
        case .memory(let m): upsert(&memories, m)
        case .memoryRemoved(let id): memories.removeAll { $0.id == id }
        case .connector(let c): upsert(&connectors, c)
        case .connectorRemoved(let id): connectors.removeAll { $0.id == id }
        case .skill(let k): upsert(&skills, k)
        case .skillRemoved(let id): skills.removeAll { $0.id == id }
        case .artifact(let a): upsert(&artifacts, a)
        case .computer(let c): computers[c.agentId] = c
        case .browser(let b): browsers[b.agentId] = b
        case .settings(let s): settings = s
        case .wiki: wikiRevision += 1
        case .people(let list, let gone):
            people = list
            if !gone.isEmpty { former = gone }
            if let me, !me.name.isEmpty { needsName = false }
        case .inbox(let i):
            inbox = i
            refreshApprovals()
        case .asks(let list): asks = list
        case .other: break
        }
    }

    private func upsert<T: Identifiable>(_ list: inout [T], _ item: T) where T.ID == String {
        if let i = list.firstIndex(where: { $0.id == item.id }) { list[i] = item } else { list.append(item) }
    }

    // MARK: what the screens read

    /// The person this phone is, on a server with people.
    var me: Person? { person(you) }
    func person(_ id: String?) -> Person? { id.flatMap { id in people.first { $0.id == id } ?? former.first { $0.id == id } } }
    /// Several people share this Tucano: names start to matter (who wrote, who's asked).
    var isShared: Bool { people.count > 1 }
    /// May change the Tucano itself (agents, connectors, skills, its settings, the wiki's decisions):
    /// an admin, or anyone on an older server, where the one person is the owner.
    var isAdmin: Bool { you == nil || me?.isAdmin == true }
    var isOwner: Bool { you == nil || me?.role == "owner" }

    /// Written by this phone's person.
    func isMine(_ a: Author) -> Bool {
        switch a {
        case .me: true
        case .person(let id): id == you
        default: false
        }
    }

    /// A person's name as a chat shows it: "Você" for me, the first name otherwise.
    func name(ofPerson id: String?) -> String {
        guard let id else { return String(localized: "Alguém") }
        if id == you { return String(localized: "Você") }
        return person(id)?.firstName.ifEmpty(String(localized: "Alguém")) ?? String(localized: "Alguém que saiu")
    }

    var team: [Agent] { agents.filter(\.isTeam) }
    func agent(_ id: String?) -> Agent? { id.flatMap { id in agents.first { $0.id == id } } }
    func conversation(_ id: String) -> Conversation? { conversations.first { $0.id == id } }
    func messageById(_ id: String) -> Message? { messages[id] }

    /// A message's text as it streams in: only the views that show it follow it.
    func live(_ m: Message) -> LiveText {
        if let l = lives[m.id] { return l }
        let l = LiveText(stored[m.id]?.text ?? m.text)
        lives[m.id] = l
        return l
    }

    /// The words that arrived, onto their messages, about ten times a second.
    private func flushText() {
        guard !flushing else { return }
        flushing = true
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 80_000_000)
            guard let self else { return }
            self.flushing = false
            let pending = self.pendingText
            self.pendingText = [:]
            for (id, text) in pending {
                guard var m = self.stored[id] else { continue }
                m.text += text
                self.index.put(m)
                self.lives[id]?.text = m.text
            }
        }
    }

    /// The lists, told that messages changed: at once when it's been a while, else once the burst settles.
    private func bump() {
        if !bumping && Date().timeIntervalSince(lastBump) > 0.1 {
            lastBump = Date()
            revision += 1
            return
        }
        guard !bumping else { return }
        bumping = true
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 100_000_000)
            guard let self else { return }
            self.bumping = false
            self.lastBump = Date()
            self.revision += 1
        }
    }

    /// A channel's name, or the agent's for a DM.
    func title(of c: Conversation) -> String { c.isChannel ? c.name : (agent(c.name)?.name ?? String(localized: "Conversa")) }

    /// A conversation, as it reads. A direct conversation is one line, as any chat: the replies the
    /// server keeps in threads come right under what they answer. A channel shows its threads folded.
    func timeline(_ conversationId: String) -> [Message] {
        _ = revision
        let flat = conversation(conversationId)?.isChannel == false
        return index.timeline(conversationId, flat: flat)
    }

    /// The latest reply in a thread, for the chip that opens it.
    func lastReply(to rootId: String) -> Message? {
        _ = revision
        return index.lastReply(to: rootId)
    }

    func thread(_ rootId: String) -> [Message] {
        _ = revision
        return index.thread(rootId)
    }

    /// Every reply of one piece of work (the message that set it off), wherever it is.
    func job(_ id: String) -> [Message] {
        _ = revision
        return index.job(id)
    }

    func replies(to rootId: String) -> Int {
        _ = revision
        return index.replies(to: rootId)
    }

    func last(in conversationId: String) -> Message? {
        _ = revision
        return index.last(in: conversationId)
    }

    /// Conversations, the most recent first.
    var recentConversations: [Conversation] {
        _ = revision
        return conversations.sorted { index.lastAt($0.id) > index.lastAt($1.id) }
    }

    /// The approvals this person can decide now: on a server with people, the ones in their inbox
    /// (an agent's go to its person, whoever covers for them, and the admins).
    var pendingApprovals: [Approval] { approvals.filter { canDecide($0) }.sorted { $0.createdAt > $1.createdAt } }
    func canDecide(_ a: Approval) -> Bool { a.canDecide(you: you, inbox: inbox) }
    func canRemember(_ a: Approval) -> Bool {
        guard you != nil else { return a.mayRemember }
        let ownerID = agent(a.agentId)?.raw["owner"]?.plain
        return a.canRemember(viewer: me, owner: people.first { $0.id == ownerID })
    }
    var pendingProposals: [InboxProposal] {
        guard isAdmin else { return [] }
        return (inbox?.proposals ?? []).filter { item in
            guard item.proposal?.state == nil else { return false }
            guard let cards = messages[item.messageId]?.run?.proposals, cards.indices.contains(item.index) else { return true }
            guard let proposal = item.proposal else { return false }
            return cards[item.index].pending && cards[item.index].matches(proposal)
        }
    }

    func review(_ run: Run, in message: Message) -> ProposalReview {
        _ = revision
        return ProposalReview(run, messageId: message.id, replacements: index.replacements(for: message),
                              forwarded: forwarded, admin: isAdmin, team: team)
    }

    /// Questions agents asked this person (or that wait for their yes to ask someone else).
    var asked: [Question] { (inbox?.questions ?? []).filter { $0.state == "open" }.sorted { $0.createdAt > $1.createdAt } }

    /// On an older server: replies waiting for an answer of mine (the agent asked something).
    var questions: [Message] {
        _ = revision
        guard inbox == nil else { return [] }
        return messages.values.filter { $0.run?.status == "waiting_input" }.sorted { $0.at > $1.at }
    }

    /// Everything that waits on this person.
    var waitingDocuments: [WaitingDocument] { (inbox?.documents ?? []).sorted { $0.updatedAt < $1.updatedAt } }
    var waitingCount: Int { pendingApprovals.count + pendingProposals.count + asked.count + questions.count + waitingDocuments.count }

    var working: [Message] {
        _ = revision
        return index.working
    }

    /// What the team finished lately, newest first.
    func finished(limit: Int) -> [Message] {
        _ = revision
        return Array(messages.values.filter { $0.run?.status == "done" && !$0.text.isEmpty }.sorted { $0.at > $1.at }.prefix(limit))
    }

    var upcomingRoutines: [Routine] { routines.filter { $0.enabled && $0.nextAt != nil }.sorted { ($0.nextAt ?? 0) < ($1.nextAt ?? 0) } }

    func isWorking(_ agentId: String) -> Bool { _ = revision; return index.isWorking(agentId) }

    // MARK: actions

    /// True once the server has it. A line that broke mid-way may have delivered it anyway: then
    /// it shows up in the conversation in a few seconds, and that counts as sent (no double).
    @discardableResult
    func send(_ text: String, to conversationId: String, thread: String? = nil, images: [[String: JSON]] = [], files: [[String: JSON]] = []) async -> Bool {
        var p: [String: JSON] = ["conversationId": .string(conversationId), "text": .string(text)]
        if let thread { p["threadId"] = .string(thread) }
        if !images.isEmpty { p["images"] = .array(images.map { .object($0) }) }
        // Files that aren't photos go with the message: the server keeps them with it and reads them for the agents.
        if !files.isEmpty { p["files"] = .array(files.map { .object($0) }) }
        let outgoing = Outgoing(conversation: conversationId, thread: thread, text: text, existing: stored.values)
        do {
            try await link.call("sendMessage", p)
            return true
        } catch Link.Failure.refused(let why) {
            problem = String(localized: "Não consegui enviar a mensagem.") + " " + why
            return false
        } catch {
            for _ in 0..<20 {
                if stored.values.contains(where: { outgoing.matches($0) && isMine($0.author) }) { return true }
                try? await Task.sleep(nanoseconds: 500_000_000)
            }
            problem = String(localized: "Envio sem confirmação. Confira a conversa antes de repetir.")
            return false
        }
    }

    /// Earlier messages of a conversation, from the server, before what's here. False when there are none.
    @discardableResult
    func loadOlder(_ conversationId: String, through: String? = nil) async -> Bool {
        guard !wholeHistory.contains(conversationId) else { return false }
        let here = stored.values.filter { $0.conversationId == conversationId }
        let before = cursors[conversationId] ?? here.map(\.at).min() ?? Date().timeIntervalSince1970 * 1000
        do {
            var params: [String: JSON] = ["conversationId": .string(conversationId), "before": .number(before)]
            if let through { params["through"] = .string(through) }
            guard case .object(let o)? = try await link.call("olderMessages", params),
                  let page = try o["messages"]?.decode([Message].self) else { throw URLError(.cannotParseResponse) }
            for m in page where stored[m.id] == nil { index.put(m) }
            let next: Double
            if case .number(let since)? = o["since"] { next = since }
            else { next = page.map(\.at).min() ?? 0 }
            if next == 0 { wholeHistory.insert(conversationId) }
            else if next < before { cursors[conversationId] = next }
            else { throw URLError(.cannotParseResponse) }
            revision += 1
            return !page.isEmpty
        } catch {
            problem = String(localized: "Não consegui trazer as mensagens anteriores.")
            return false
        }
    }

    func stop(_ message: Message) async { await act("stopRun", ["messageId": .string(message.id)], failed: String(localized: "Não consegui parar.")) }
    func retry(_ message: Message) async { await act("retryRun", ["messageId": .string(message.id)], failed: String(localized: "Não consegui tentar de novo.")) }
    func continueRun(_ message: Message) async { await act("continueRun", ["messageId": .string(message.id)], failed: String(localized: "Não consegui continuar.")) }

    /// Throws the server's refusal (or no connection), for the sheet to show and keep what was typed.
    private func beginDecision(_ a: Approval) throws {
        guard let current = approvals.first(where: { $0.id == a.id }), current == a, canDecide(current),
              decidingApprovals.insert(a.id).inserted else { throw Refusal(String(localized: "Essa decisão não está mais disponível.")) }
    }

    func decide(_ a: Approval, approve: Bool, reason: String? = nil, always: Bool = false, askEach: Bool = false) async throws {
        try beginDecision(a)
        defer { decidingApprovals.remove(a.id) }
        guard let p = a.decision(approve: approve, reason: reason, always: always && canRemember(a), askEach: askEach) else {
            throw Refusal(String(localized: "Essa decisão não está mais disponível."))
        }
        try await request("decideApproval", p)
    }

    func connectAccount(_ a: Approval, token: String?) async throws -> URL? {
        try beginDecision(a)
        defer { decidingApprovals.remove(a.id) }
        guard var p = a.connectionParams else { throw Refusal(String(localized: "Essa decisão não está mais disponível.")) }
        if let token {
            p["token"] = .string(token)
            try await request("setMyConnectorToken", p)
            return nil
        }
        guard case .object(let back)? = try await request("connectMyAccount", p), let page = back["url"]?.plain else { return nil }
        guard let url = URL(string: page), ["https", "http"].contains(url.scheme?.lowercased() ?? ""), url.host != nil else {
            throw Refusal(String(localized: "Não consegui abrir a página de autorização."))
        }
        return url
    }

    func setEnabled(_ r: Routine, _ on: Bool) async {
        var routine: [String: JSON] = [
            "id": .string(r.id), "name": .string(r.name), "agentId": .string(r.agentId),
            "conversationId": .string(r.conversationId), "prompt": .string(r.prompt), "enabled": .bool(on),
        ]
        if let s = r.schedule { routine["schedule"] = s }
        if let t = r.trigger { routine["trigger"] = t }
        await act("saveRoutine", ["routine": .object(routine)], failed: on ? String(localized: "Não consegui ligar a rotina.") : String(localized: "Não consegui desligar a rotina."))
    }

    func run(_ r: Routine) async { await act("runRoutine", ["id": .string(r.id)], failed: String(localized: "Não consegui rodar a rotina.")) }

    // people
    func answer(_ q: Question, _ text: String) async throws { try await request("answerQuestion", ["id": .string(q.id), "text": .string(text)]) }
    func confirm(_ q: Question, _ ok: Bool) async throws { try await request("confirmQuestion", ["id": .string(q.id), "ok": .bool(ok)]) }
    /// One of a question's decisions answered on its card (nil clears it): kept on the question until it's sent.
    func answerDecision(_ messageId: String, _ index: Int, _ answer: Answer?) async throws {
        try await request("answerDecision", ["messageId": .string(messageId), "index": .number(Double(index)), "answer": answer?.json ?? .null])
    }
    /// Sends the decisions answered on the card, as this person's message.
    func submitDecisions(_ messageId: String) async throws { try await request("submitDecisions", ["messageId": .string(messageId)]) }
    /// The open question of the inbox a reply asked, when it's this person's to answer (or waits for their yes).
    func asked(by messageId: String) -> Question? { asked.first { $0.id == messageId } }
    func setMyName(_ name: String, about: String) async throws {
        try await request("setMyName", ["name": .string(name), "about": .string(about)])
        needsName = false
    }
    /// Someone answers and approves for me until then; nil ends it.
    func delegate(to person: String?, until: Date?) async throws {
        var p: [String: JSON] = ["to": person.map(JSON.string) ?? .null]
        if let until { p["until"] = .number((until.timeIntervalSince1970 * 1000).rounded()) }
        try await request("setDelegation", p)
    }
    /// Leaving this Tucano for good: access ends, and what was mine alone (DMs, memories, my routines) goes now.
    func leave() async throws { try await request("leave") }
    func watch(_ r: Routine, _ on: Bool) async { await act("watchRoutine", ["id": .string(r.id), "on": .bool(on)], failed: String(localized: "Não consegui mudar o aviso.")) }
    /// May change this routine: admins any; a member their own.
    func canEdit(_ r: Routine) -> Bool { isAdmin || (!r.isTeams && (r.owner == nil || r.owner == you)) }
    func forget(_ m: Memory) async { await act("forgetMemory", ["id": .string(m.id)], failed: String(localized: "Não consegui esquecer.")) }

    func dm(with agent: Agent) async -> String? {
        if let c = conversations.first(where: { !$0.isChannel && $0.name == agent.id }) { return c.id }
        if let id = try? await link.call("openDm", ["agentId": .string(agent.id)])?.plain { return id }
        problem = String(localized: "Não consegui abrir a conversa com \(agent.name).")
        return nil
    }

    func wiki() async throws -> WikiIndex { try await link.call("wiki", as: WikiIndex.self) }
    func wikiPage(_ title: String) async throws -> WikiPage { try await link.call("wikiPage", ["title": .string(title)], as: WikiPage.self) }
    func wikiSearch(_ q: String) async throws -> [WikiHit] { try await link.call("wikiSearch", ["q": .string(q)], as: [WikiHit].self) }

    var focusMessage: String?
    func openResult(_ m: Message) {
        focusMessage = m.id
        go(m.threadId.map { Route.thread(m.conversationId, $0) } ?? .chat(m.conversationId))
    }
    func openHit(_ hit: MessageHit) async {
        if messageById(hit.messageId) == nil {
            await loadOlder(hit.conversationId, through: hit.messageId)
        }
        if let m = messageById(hit.messageId) { openResult(m) }
        else { problem = String(localized: "Mensagem indisponível. Atualize a conversa.") }
    }
    func go(_ r: Route) { route = r }

    /// What an agent showed with a message.
    func artifacts(of messageId: String) -> [Artifact] { artifacts.filter { $0.messageId == messageId } }

    /// A file of the server's, signed in; pictures are kept while the app runs.
    @ObservationIgnored private var fetched: [String: Data] = [:]
    func fetch(_ path: String) async throws -> Data {
        if let d = fetched[path] { return d }
        let d = try await link.fetch(path)
        if d.count < 8_000_000 { fetched[path] = d }
        return d
    }

    func upload(_ file: URL) async throws -> String {
        do { return try await link.upload(file: file, forMessage: true) } catch Link.Failure.refused(let why) { throw Refusal(why) } catch { throw Refusal(String(localized: "Não consegui enviar o arquivo.")) }
    }

    /// A page an agent serves on the server (http://127.0.0.1:<port>/…), at the address the phone reaches it by.
    func reachable(_ url: URL) -> URL? {
        guard url.scheme == "http", url.host == "127.0.0.1" || url.host == "localhost", let port = url.port else { return nil }
        var path = url.path.isEmpty ? "/" : url.path
        if let q = url.query { path += "?" + q }
        return URL(string: "preview/\(port)\(path)", relativeTo: server.origin.appendingPathComponent(""))?.absoluteURL
    }

    /// The page of the server's to open in the app (an artifact, a preview), or nil.
    var page: URL?

    // MARK: what the "Tucano completo" did, now here: the same calls its page makes

    /// A call whose refusal the form shows: it throws the server's own words.
    @discardableResult
    func request(_ method: String, _ params: [String: JSON] = [:]) async throws -> JSON? {
        do { return try await link.call(method, params) } catch Link.Failure.refused(let why) { throw Refusal(why) } catch { throw Refusal(String(localized: "Sem conexão com o seu Tucano."), offline: true) }
    }

    func request<T: Decodable>(_ method: String, _ params: [String: JSON] = [:], as type: T.Type) async throws -> T {
        guard let json = try await request(method, params) else { throw Refusal(String(localized: "Resposta vazia do servidor.")) }
        return try json.decode(T.self)
    }

    /// Fire and forget, with a banner when it fails.
    func perform(_ method: String, _ params: [String: JSON] = [:], failed: String) async { await act(method, params, failed: failed) }

    // the wiki's pending changes
    func wikiChanges(state: String = "pending") async throws -> [WikiChange] { try await request("wikiChanges", ["state": .string(state)], as: [WikiChange].self) }
    func applyWikiChange(_ id: String) async throws -> WikiChange { try await request("wikiApplyChange", ["id": .string(id)], as: WikiChange.self) }
    func refuseWikiChange(_ id: String) async throws { try await request("wikiRefuseChange", ["id": .string(id)]) }
    func saveWikiPage(title: String, body: String, kind: String?, expectedHash: String?) async throws -> WikiPage {
        var p: [String: JSON] = ["title": .string(title), "body": .string(body)]
        if let kind, !kind.isEmpty { p["kind"] = .string(kind) }
        if let expectedHash, !expectedHash.isEmpty { p["expectedHash"] = .string(expectedHash) }
        return try await request("wikiSave", p, as: WikiPage.self)
    }

    // agents
    /// An agent's whole record, as the server keeps it, with the person's changes on top.
    func saveAgent(_ agent: [String: JSON], channels: [String]) async throws {
        try await request("saveAgent", ["agent": .object(agent), "channelIds": .array(channels.map(JSON.string))])
    }
    /// Whom an agent answers to (nil: no one), keeping everything else of it and its channels.
    func setBoss(_ agent: Agent, _ boss: String?) async throws {
        var r = agent.raw
        r["reportsTo"] = boss.map(JSON.string)
        try await saveAgent(r, channels: conversations.filter { $0.isChannel && $0.members.contains(agent.id) }.map(\.id))
    }
    /// Whether an agent is the person's entry point, over the sectors, keeping everything else of it.
    func setEntry(_ agent: Agent, _ on: Bool) async throws {
        var r = agent.raw
        r["entry"] = .bool(on)
        try await saveAgent(r, channels: conversations.filter { $0.isChannel && $0.members.contains(agent.id) }.map(\.id))
    }
    /// A sector's name and what it solves, kept on its head (empty: none), with everything else of it as it was.
    func setSector(_ head: Agent, name: String, does: String) async throws {
        var r = head.raw
        r["sectorName"] = .string(name)
        r["sectorDoes"] = .string(does)
        try await saveAgent(r, channels: conversations.filter { $0.isChannel && $0.members.contains(head.id) }.map(\.id))
    }
    /// The work handed down that is still out, between agents this person sees.
    var openAsks: [Ask] { asks.filter { $0.isOpen && agent($0.from) != nil && agent($0.to) != nil } }
    /// Where a piece of handed work was delivered, as a list names it: "#dados", or "DM".
    func place(_ conversationId: String) -> String? {
        guard let c = conversation(conversationId) else { return nil }
        return c.isChannel ? "#\(c.name)" : String(localized: "DM")
    }
    /// Opens a request where it lives: its thread in a channel, or the direct conversation it is in.
    func open(_ ref: AskRef) { open(conversation: ref.conversationId, root: ref.workThread) }
    func open(_ ask: Ask) { open(conversation: ask.conversationId, root: ask.workThread) }
    private func open(conversation id: String, root: String) {
        guard let c = conversation(id) else { return }
        go(c.isChannel ? .thread(id, root) : .chat(id))
    }
    func archiveAgent(_ id: String, _ archived: Bool) async throws { try await request("archiveAgent", ["id": .string(id), "archived": .bool(archived)]) }
    /// Serialize a reply's actions across its inline, batch and inbox cards.
    private func beginProposal(_ messageId: String, _ reviewed: ReviewedCards) throws {
        guard reviewed.current(messageId, messages: stored, inbox: pendingProposals) else {
            throw Refusal(String(localized: "Essa decisão não está mais disponível."))
        }
        guard decidingProposals.insert(messageId).inserted else { throw Refusal(String(localized: "Aguarde a mudança em andamento.")) }
    }

    @discardableResult
    func changeProposal(_ messageId: String, _ action: ProposalAction, reviewed: ReviewedCards) async throws -> ProposalsResult? {
        try beginProposal(messageId, reviewed)
        defer { decidingProposals.remove(messageId) }
        let cards = messages[messageId]?.run?.proposals ?? []
        func markForwarded(_ index: Int) {
            guard cards.indices.contains(index), cards[index].forAdmin else { return }
            forwarded.insert(ProposalAddress(messageId, index, cards[index]))
        }
        let params = action.params(messageId)
        switch action {
        case .applyAll, .undoAll:
            let result = try await request(action.method, params, as: ProposalsResult.self)
            for index in result.forwarded { markForwarded(index) }
            return result
        default:
            do {
                let result = try await request(action.method, params)
                if case .apply(let index, _) = action {
                    guard case .object(let data)? = result else { throw Refusal(String(localized: "Resposta vazia do servidor.")) }
                    if !isAdmin, data["forwarded"] == .bool(true) { markForwarded(index) }
                }
            } catch let refusal as Refusal {
                // Single-card forwarding is an RPC refusal in the current protocol. Only the
                // server's explicit acknowledgement counts; connection and other errors surface.
                guard case .apply(let index, _) = action, !isAdmin, !refusal.offline,
                      ["Só um admin aplica isso: os admins foram avisados.", "Only an admin can apply this: the admins were told.",
                       "Bunu yalnızca bir yönetici uygulayabilir: yöneticilere haber verildi."].contains(refusal.why.trimmingCharacters(in: .whitespacesAndNewlines)) else { throw refusal }
                markForwarded(index)
            }
            return nil
        }
    }

    func createFromDraft(_ messageId: String, reviewed: Run) async throws -> String? {
        try beginProposal(messageId, .reply(reviewed))
        defer { decidingProposals.remove(messageId) }
        guard case .object(let o)? = try await request("createFromDraft", ["messageId": .string(messageId)]) else { return nil }
        return o["conversationId"]?.plain
    }
    func dismissDraft(_ messageId: String, reviewed: Run) async throws {
        try beginProposal(messageId, .reply(reviewed))
        defer { decidingProposals.remove(messageId) }
        try await request("settleDraft", ["messageId": .string(messageId)])
    }
    /// The Tuca's conversation: where agents get made by talking.
    func tuca() async throws -> String? {
        guard case .object(let o)? = try await request("ensureTuca") else { return nil }
        return o["conversationId"]?.plain
    }

    // channels
    func createChannel(_ name: String) async throws -> String? { try await request("createChannel", ["name": .string(name)])?.plain }
    func renameChannel(_ id: String, _ name: String) async throws { try await request("renameChannel", ["id": .string(id), "name": .string(name)]) }
    func setTopic(_ id: String, _ topic: String) async throws { try await request("setTopic", ["id": .string(id), "topic": .string(topic)]) }
    func setMembers(_ id: String, _ agents: [String]) async throws { try await request("setChannelMembers", ["id": .string(id), "agentIds": .array(agents.map(JSON.string))]) }
    func deleteConversation(_ id: String) async throws { try await request("deleteConversation", ["id": .string(id)]) }

    // routines
    func saveRoutine(_ routine: [String: JSON]) async throws { try await request("saveRoutine", ["routine": .object(routine)]) }
    func removeRoutine(_ id: String) async throws { try await request("removeRoutine", ["id": .string(id)]) }
    func checkTrigger(_ trigger: JSON) async throws -> String { try await request("checkTrigger", ["trigger": trigger])?.plain ?? "" }

    // connectors
    func addConnector(_ input: [String: JSON]) async throws -> String? { try await request("addConnector", ["input": .object(input)])?.plain }
    func authorizeConnector(_ id: String) async throws -> URL? {
        guard case .object(let o)? = try await request("authorizeConnector", ["id": .string(id)]) else { return nil }
        return o["url"]?.plain.flatMap(URL.init(string:))
    }
    func setConnectorToken(_ id: String, _ token: String) async throws { try await request("setConnectorToken", ["id": .string(id), "token": .string(token)]) }
    func updateTool(_ connector: String, _ tool: String, _ patch: [String: JSON]) async { await act("updateTool", ["connectorId": .string(connector), "name": .string(tool), "patch": .object(patch)], failed: String(localized: "Não consegui mudar a ferramenta.")) }

    // skills
    func saveSkill(_ skill: [String: JSON]) async throws { try await request("saveSkill", ["skill": .object(skill)]) }
    func skillVersions(_ id: String) async throws -> [SkillVersion] { try await request("skillVersions", ["skillId": .string(id)], as: [SkillVersion].self) }

    // settings
    func updateSettings(_ patch: [String: JSON]) async { await act("updateSettings", ["patch": .object(patch)], failed: String(localized: "Não consegui salvar a configuração.")) }

    private func act(_ method: String, _ params: [String: JSON], failed: String) async {
        do { try await link.call(method, params) } catch {
            if case Link.Failure.refused(let why) = error { problem = "\(failed) \(why)" } else { problem = failed }
        }
    }

    // MARK: notifications, while the app is open or just put away

    @ObservationIgnored private let registration = PushRegistration()
    @ObservationIgnored private var pushTask: Task<Void, Never>?
    private(set) var pushReady = false
    private(set) var chatPins: Set<String>
    func toggleChatPin(_ id: String) {
        let next = chatPins.symmetricDifference([id])
        do { try offline.saveChatPins(next) } catch { problem = error.localizedDescription; return }
        chatPins = next
    }

    private(set) var favorites: [Offline.Favorite]
    func toggleFavorite(_ chat: String, _ id: String) {
        let item = Offline.Favorite(chat: chat, id: id)
        var next = favorites.filter { $0 != item }
        if next.count == favorites.count { next.insert(item, at: 0) }
        do { try offline.saveFavorites(next) } catch { problem = error.localizedDescription; return }
        favorites = next
    }

    private(set) var muted: [String]
    func toggleMute(_ chat: String) {
        let ids = muted.contains(chat) ? muted.filter { $0 != chat } : muted + [chat]
        guard ids.count <= 10 else { problem = String(localized: "Você pode silenciar até 10 conversas por aparelho."); return }
        do { try offline.saveMuted(ids) } catch { problem = error.localizedDescription; return }
        muted = ids
        notice = String(localized: "Filtro local salvo. Confira o registro em Notificações.")
        pushReady = false
        registration.reset()
        registerPush(force: true)
    }

    func registerPush(force: Bool = false) {
        guard phase == .live, task != nil else { return }
        let center = PushCenter.shared
        if force {
            registration.reset()
            pushTask?.cancel()
            pushTask = nil
            pushReady = false
        }
        guard let token = center.token else {
            if center.permission == .denied {
                pushReady = false
                registration.reset()
                Task { try? await link.call("setPush", ["handle": .null]) }
            }
            return
        }
        guard pushTask == nil, !registration.isCurrent(token) else { return }
        pushTask = Task {
            let result = await registration.register(token, handle: {
                try await center.handle(for: token, muted: self.muted)
            }, give: { handle in
                let reply = try await self.link.call("setPush", ["handle": .string(handle), "tag": .string(self.server.id.uuidString)])
                guard case .object(let fields) = reply else { return false }
                return fields["on"] == .bool(true)
            })
            guard !Task.isCancelled else { return }
            pushTask = nil
            pushReady = result
            if token != center.token { registerPush() }
        }
    }

    private func notify(title: String, body: String, conversationId: String?) {
        if let conversationId, muted.contains(conversationId) { return }
        if UIApplication.shared.applicationState == .active, conversationId != nil, conversationId == openConversation { return }
        if UIApplication.shared.applicationState == .background && pushReady { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.userInfo = ["server": server.id.uuidString]
        if let conversationId { content.userInfo["conversation"] = conversationId }
        // Only once the person said yes (from the card on Today): adding one before would make iOS ask out of nowhere.
        Task {
            let center = UNUserNotificationCenter.current()
            guard PushCenter.allowed(await center.notificationSettings().authorizationStatus) else { return }
            try? await center.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        }
    }
}

/// One message's text while it streams in (Store.live): a row that shows it follows this, and
/// nothing else redraws.
@MainActor @Observable
final class LiveText {
    var text: String
    init(_ text: String) { self.text = text }
}
