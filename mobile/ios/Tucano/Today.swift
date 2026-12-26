import SwiftUI
import TucanoCore
import UIKit

/// The first tab, quiet on purpose (Hoje.dc.html): a greeting, the team at work in one line, the
/// first steps while they matter, what needs you one card at a time, and a field to ask the team.
struct TodayScreen: View {
    @Environment(Store.self) private var store
    @Binding var openConversation: String?
    @State private var deciding: Approval?
    @State private var refusingAtStart = false
    @State private var answering: Question?
    @State private var current: String? // the card on screen, by its need's id
    @State private var busy: String? // a question being answered with one tap
    @State private var ask = ""
    @State private var selected: String?
    @State private var sending = false
    @State private var dictation = Dictation()
    @FocusState private var askFocused: Bool

    var body: some View {
        let scenic = Theme.hasArt
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 22) {
                    hello
                    if store.phase == .live && !store.team.isEmpty {
                        teamLine.padding(.horizontal, 20)
                    }
                }
                if store.phase == .live { WorkSummary().padding(.horizontal, 20) }
                else if store.phase != .signedOut && !store.conversations.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Conversas recentes").font(.headline)
                        Text("Dados salvos no aparelho. As pendências serão atualizadas quando a conexão voltar.").font(.callout).foregroundStyle(Theme.text2)
                        ForEach(Array(store.recentConversations.prefix(5))) { c in
                            Button { openConversation = c.id } label: {
                                HStack {
                                    Text(store.title(of: c)).font(.subheadline.bold())
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                }.padding(.vertical, 8)
                            }
                        }
                    }.card().padding(.horizontal, 20)
                }
                if !needs.isEmpty {
                    needsYou.padding(.top, 8).padding(.horizontal, 20)
                } else if !anyoneWorking && store.phase == .live {
                    allClear.padding(.horizontal, 20)
                }
                if store.phase == .live { ActivityFeed().padding(.horizontal, 20); FirstSteps().padding(.horizontal, 20) }
            }
            .padding(.top, scenic ? 0 : 8).padding(.bottom, 24)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.bg)
        .toolbar(.hidden, for: .navigationBar)
        .refreshable { await store.reload() }
        .safeAreaInset(edge: .bottom, spacing: 0) { askBar }
        // Dictation that couldn't start says why (a permission, the microphone in a call).
        .onChange(of: dictation.problem) { if let p = dictation.problem { store.problem = p; dictation.problem = nil } }
        .onDisappear { dictation.stop() }
        .animation(.spring(duration: 0.4), value: needs.map(\.id))
        .onChange(of: needs.map(\.id)) { _, ids in if current.map({ !ids.contains($0) }) ?? true { current = ids.first } }
        .onAppear { if current == nil { current = needs.first?.id } }
        .sheet(item: $deciding) { a in ApprovalSheet(approval: a, refusingAtStart: refusingAtStart) { openConversation = $0 }.environment(store) }
        .sheet(item: $answering) { q in AnswerSheet(question: q) { openConversation = $0 } }
        #if DEBUG
        // Development only: the first question's sheet, to look at it in the simulator.
        .task(id: store.asked.first?.id) { if ProcessInfo.processInfo.environment["TUCANO_ANSWER"] != nil, answering == nil, let q = store.asked.first { answering = q } }
        // And the first approval's.
        .task(id: store.pendingApprovals.first?.id) { if ProcessInfo.processInfo.environment["TUCANO_APPROVE"] != nil, deciding == nil, let a = store.pendingApprovals.first { deciding = a } }
        #endif
    }

    // MARK: the greeting

    @Environment(\.colorScheme) private var colorScheme

    private var hello: some View {
        let skin = Theme.appearance.skin
        let isDark = colorScheme == .dark || Theme.appearance.oled
        return Group {
            if Theme.hasArt {
                ZStack(alignment: .topLeading) {
                    Theme.artSky
                    LandscapeView(skin: skin, dark: isDark, ground: Theme.bg)
                        .frame(height: 144)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
                        .offset(y: 1)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Date.now.formatted(.dateTime.weekday(.wide).day().month(.wide)).firstCapitalized)
                            .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.artLogo.opacity(0.78))
                        Text(greeting).font(.display(34, .black)).foregroundStyle(Theme.artLogo).fixedSize(horizontal: false, vertical: true)
                            .accessibilityAddTraits(.isHeader)
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 8)
                    .padding(.bottom, 76)
                }
                .frame(maxWidth: .infinity, minHeight: 172, alignment: .topLeading)
                .background(alignment: .top) { Theme.artSky.frame(height: 400).offset(y: -399) }
                .animation(.easeInOut(duration: 0.25), value: skin)
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    Text(Date.now.formatted(.dateTime.weekday(.wide).day().month(.wide)).firstCapitalized)
                        .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text3)
                    Text(greeting).font(.display(34, .black)).foregroundStyle(Theme.text).fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                }
                .padding(.horizontal, 20)
            }
        }
    }

    private var greeting: String {
        let h = Calendar.current.component(.hour, from: .now)
        guard let name = store.me?.firstName, !name.isEmpty else {
            return h < 12 ? String(localized: "Bom dia") : h < 18 ? String(localized: "Boa tarde") : String(localized: "Boa noite")
        }
        return h < 12 ? String(localized: "Bom dia, \(name)") : h < 18 ? String(localized: "Boa tarde, \(name)") : String(localized: "Boa noite, \(name)")
    }

    // MARK: the team, in one line

    /// Who's working first: they're the news.
    private var team: [Agent] { store.team.sorted { store.isWorking($0.id) && !store.isWorking($1.id) } }
    private var busyAgents: [Agent] { store.team.filter { store.isWorking($0.id) } }
    private var anyoneWorking: Bool { !busyAgents.isEmpty }

    private var teamLine: some View {
        Button { openTeam() } label: {
            HStack(spacing: 14) {
                HStack(spacing: 8) {
                    ForEach(team.prefix(4)) { a in
                        let working = store.isWorking(a.id)
                        let asks = store.pendingApprovals.contains { $0.agentId == a.id } || store.asked.contains { $0.agentId == a.id }
                        AgentFace(agent: a, size: 44, working: working, asks: asks).opacity(working || asks ? 1 : 0.55)
                    }
                    if team.count > 4 {
                        Text("+\(team.count - 4)").font(.system(size: 14, weight: .bold)).foregroundStyle(Theme.text2)
                            .frame(width: 44, height: 44).background(Theme.chip, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                    }
                }
                .padding(.leading, 4) // the working ring
                Emphasized(text: teamSentence).font(.system(size: 14)).lineSpacing(2).multilineTextAlignment(.leading)
                    .contentTransition(.opacity)
                Spacer(minLength: 0)
            }
            .padding(.vertical, 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(Emphasized.attributed(teamSentence, strong: Theme.text)))
        .accessibilityAddTraits(.isButton)
    }

    /// One sentence: who's working on what, or that the team is free.
    private var teamSentence: String {
        let busy = busyAgents
        let names = busy.map { $0.name.markdownSafe }
        switch busy.count {
        case 0: return String(localized: "Seu time está livre")
        case 1:
            if Activity.searching(store.activeRun(of: busy[0].id)) { return String(localized: "**\(names[0])** está pesquisando na web") }
            if let step = currentStep(of: busy[0]) { return String(localized: "**\(names[0])** está trabalhando · \(step)") }
            return String(localized: "**\(names[0])** está trabalhando")
        case 2: return String(localized: "**\(names[0])** e **\(names[1])** estão trabalhando")
        default: return String(localized: "**\(names[0])**, **\(names[1])** e mais \(busy.count - 2) estão trabalhando")
        }
    }

    /// What it's doing now, as its reply's steps say it ("Leu · relatorio.md"), when it says something.
    private func currentStep(of agent: Agent) -> String? {
        guard let run = store.working.first(where: { $0.author.agentId == agent.id })?.run,
              let s = run.steps.last(where: { $0.status == "running" }) ?? run.steps.last,
              !s.label.isEmpty, !s.label.contains("_"), s.label != "Pensando", s.label != "Thinking" else { return nil }
        let label = s.label.prefix(1).lowercased() + s.label.dropFirst()
        guard let detail = s.detail?.replacingOccurrences(of: "\n", with: " "), !detail.isEmpty, detail.count <= 40 else { return label.markdownSafe }
        return "\(label) \(detail)".markdownSafe
    }

    /// Into whoever's working (where they're working), or the first one's conversation.
    private func openTeam() {
        if let a = busyAgents.first, let m = store.working.first(where: { $0.author.agentId == a.id }) { openConversation = m.conversationId; return }
        guard let a = team.first else { return }
        Task { if let id = await store.dm(with: a) { openConversation = id } }
    }

    // MARK: what needs you, one card at a time

    private enum Need: Identifiable {
        case approval(Approval), question(Message), ask(Question), document(WaitingDocument)
        var id: String { switch self { case .document(let d): "d" + d.id; case .approval(let a): "a" + a.id; case .question(let m): "q" + m.id; case .ask(let q): "k" + q.id } }
    }

    // Questions first: an agent is paused until someone answers.
    private var needs: [Need] { store.asked.map(Need.ask) + store.pendingApprovals.map(Need.approval) + store.questions.map(Need.question) + store.waitingDocuments.map(Need.document) }

    private var index: Int { needs.firstIndex { $0.id == current } ?? 0 }

    private var needsYou: some View {
        let all = needs
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text("Precisa de você").font(.display(22, .black)).foregroundStyle(Theme.text).accessibilityAddTraits(.isHeader)
                Spacer()
                if all.count > 1 {
                    Button { withAnimation(.spring(duration: 0.4)) { current = all[(index + 1) % all.count].id } } label: {
                        Text("\(index + 1) de \(all.count)").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text3).monospacedDigit()
                            .frame(minHeight: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(String(localized: "\(index + 1) de \(all.count), ver a próxima"))
                }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 0) {
                    ForEach(all) { n in
                        card(n)
                            .frame(maxHeight: .infinity, alignment: .top)
                            .padding(.horizontal, 20)
                            .containerRelativeFrame(.horizontal)
                            .id(n.id)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .scrollTargetLayout()
            }
            .scrollTargetBehavior(.paging)
            .scrollPosition(id: $current)
            .scrollClipDisabled()
            .padding(.horizontal, -20)
            if all.count > 1 {
                Text("Arraste pro lado pra ver a próxima").font(.system(size: 13)).foregroundStyle(Theme.text3)
                    .frame(maxWidth: .infinity).padding(.top, 2)
                    .accessibilityHidden(true)
            }
        }
    }

    @ViewBuilder private func card(_ n: Need) -> some View {
        switch n {
        case .document(let d): shell { DocumentReview(item: d) }
        case .ask(let q): questionCard(q)
        case .question(let m): legacyQuestionCard(m)
        case .approval(let a): approvalCard(a)
        }
    }

    private func shell<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 0) { content() }
            .padding(20)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
            .shadow(color: .black.opacity(0.04), radius: 1, y: 1)
            .shadow(color: .black.opacity(0.07), radius: 16, y: 10)
    }

    private func who(_ agentId: String?, _ sentence: String) -> some View {
        HStack(spacing: 10) {
            AgentFace(agent: store.agent(agentId), size: 34)
            Emphasized(text: sentence).font(.system(size: 14)).lineLimit(2)
        }
    }

    private func agentName(_ id: String?) -> String { (store.agent(id)?.name ?? String(localized: "Um agente")).markdownSafe }

    private func big(_ text: String) -> some View {
        Text(text).font(.display(22, .heavy)).foregroundStyle(Theme.text).lineSpacing(2).lineLimit(7)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, 14)
    }

    private func inkButton(_ title: String, disabled: Bool = false, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.onInk).multilineTextAlignment(.center)
                .padding(.horizontal, 16).frame(maxWidth: .infinity, minHeight: 48).background(Theme.ink, in: Capsule())
        }
        .buttonStyle(.plain).disabled(disabled).opacity(disabled ? 0.6 : 1)
    }

    private func softButton(_ title: String, color: Color? = nil, disabled: Bool = false, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(color ?? Theme.text)
                .padding(.horizontal, 16).frame(maxWidth: .infinity, minHeight: 48).background(Theme.chip, in: Capsule())
        }
        .buttonStyle(.plain).disabled(disabled)
    }

    private func questionCard(_ q: Question) -> some View {
        let name = agentName(q.agentId)
        let parts = q.decisions.isEmpty ? QuickAnswers.split(q.text) : (question: q.headline, options: [String]())
        // One choice asked with options: each one answers with a tap; anything more opens the card.
        let one = q.decisions.count == 1 && q.decisions[0].kind == .single ? q.decisions[0].options ?? [] : []
        return shell {
            who(q.agentId, q.needsConfirm ? String(localized: "**\(name)** quer perguntar a \(store.name(ofPerson: q.askedTo))") : String(localized: "**\(name)** pergunta"))
            big(plain(parts.question))
            VStack(spacing: 8) {
                if q.needsConfirm {
                    inkButton(String(localized: "Pode perguntar"), disabled: busy == q.id) { confirm(q, true) }
                    softButton(String(localized: "Não"), disabled: busy == q.id) { confirm(q, false) }
                } else if !one.isEmpty {
                    ForEach(Array(one.enumerated()), id: \.offset) { i, o in inkButton(o.label, disabled: busy == q.id) { choose(q, i) } }
                    softButton(String(localized: "Responder do meu jeito")) { answering = q }
                } else if !q.decisions.isEmpty {
                    inkButton(String(localized: "Responder")) { answering = q }
                } else if !parts.options.isEmpty {
                    ForEach(parts.options, id: \.self) { o in inkButton(o, disabled: busy == q.id) { answer(q, o) } }
                    softButton(String(localized: "Responder do meu jeito")) { answering = q }
                } else {
                    inkButton(String(localized: "Responder")) { answering = q }
                    if let c = q.conversationId, store.conversation(c) != nil {
                        softButton(String(localized: "Abrir a conversa")) { openConversation = c }
                    }
                }
            }
            .padding(.top, 18)
        }
    }

    private func legacyQuestionCard(_ m: Message) -> some View {
        shell {
            who(m.author.agentId, String(localized: "**\(agentName(m.author.agentId))** pergunta"))
            big(plain(m.run?.question ?? m.text))
            inkButton(String(localized: "Responder")) { openConversation = m.conversationId }.padding(.top, 18)
        }
    }

    private func approvalCard(_ a: Approval) -> some View {
        let name = store.agent(a.agentId)?.name ?? String(localized: "Um agente")
        return shell {
            HStack(alignment: .center) {
                who(a.agentId, String(localized: "**\(name.markdownSafe)** pede sua aprovação"))
                Spacer(minLength: 4)
                if a.highRisk { Pill(text: String(localized: "alto risco"), color: Theme.danger) }
            }
            big(String(localized: "\(name) quer \(a.toolWords)"))
            if !a.why.isEmpty {
                Text(a.why).font(.system(size: 15)).foregroundStyle(Theme.text2).lineLimit(3).padding(.top, 6)
            }
            VStack(spacing: 8) {
                inkButton(String(localized: "Ver e aprovar")) { refusingAtStart = false; deciding = a }
                softButton(String(localized: "Recusar"), color: Theme.danger) { refusingAtStart = true; deciding = a }
            }
            .padding(.top, 18)
        }
    }

    private func answer(_ q: Question, _ text: String) {
        busy = q.id
        Task {
            do { try await store.answer(q, text); UINotificationFeedbackGenerator().notificationOccurred(.success) } catch { store.problem = error.localizedDescription }
            busy = nil
        }
    }

    /// The one decision's option, sent as the answer (the card's way: kept, then sent).
    private func choose(_ q: Question, _ option: Int) {
        busy = q.id
        Task {
            do {
                try await store.answerDecision(q.id, 0, Answer(chosen: [option]))
                try await store.submitDecisions(q.id)
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } catch { store.problem = error.localizedDescription }
            busy = nil
        }
    }

    private func confirm(_ q: Question, _ ok: Bool) {
        busy = q.id
        Task {
            do { try await store.confirm(q, ok) } catch { store.problem = error.localizedDescription }
            busy = nil
        }
    }

    // MARK: nothing to do

    private var allClear: some View {
        HStack(spacing: 10) {
            Image(systemName: "checkmark").font(.system(size: 13, weight: .heavy)).foregroundStyle(Theme.good)
                .frame(width: 28, height: 28).background(Theme.good.opacity(0.14), in: Circle())
            Text("Nada precisa de você agora").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text2)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 4)
    }

    // MARK: asking the team

    private var askBar: some View {
        let empty = ask.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return VStack(spacing: 2) {
            if askFocused || !empty {
                Menu {
                    ForEach(store.team) { a in Button(a.name) { choose("@" + a.id) } }
                    ForEach(channels) { c in Button("#" + c.name) { choose("#" + c.id) } }
                } label: {
                    Label(destinationLabel, systemImage: "chevron.down.circle").font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.accent).frame(minHeight: 40).lineLimit(2)
                }.disabled(sending)
            }
            HStack(spacing: 8) {
            TextField(dictation.listening ? String(localized: "Ouvindo…") : askPlaceholder, text: $ask)
                .font(.system(size: 16)).foregroundStyle(Theme.text)
                .focused($askFocused)
                .submitLabel(.send)
                .onSubmit(send)
                .disabled(sending)
                .frame(minHeight: 40)
            if empty {
                Button { dictation.toggle { ask = $0 } } label: {
                    Image(systemName: dictation.listening ? "stop.fill" : "mic.fill").font(.system(size: 17, weight: .semibold)).foregroundStyle(dictation.listening ? .white : Theme.onAction)
                        .frame(width: 40, height: 40).background(dictation.listening ? Theme.danger : Theme.action, in: Circle())
                        .symbolEffect(.pulse, isActive: dictation.listening)
                }
                .accessibilityLabel(dictation.listening ? String(localized: "Parar de ditar") : String(localized: "Ditar"))
            } else {
                Button(action: send) {
                    Group {
                        if sending { ProgressView().tint(Theme.onAction) } else { Image(systemName: "arrow.up").font(.system(size: 17, weight: .bold)) }
                    }
                    .foregroundStyle(Theme.onAction).frame(width: 40, height: 40).background(Theme.action, in: Circle())
                }
                .disabled(sending)
                .accessibilityLabel(String(localized: "Enviar"))
                .transition(.scale.combined(with: .opacity))
            }
        }
        .padding(.leading, 18).padding(.trailing, 7)
        .frame(minHeight: 54)
        .background(Theme.panel, in: Capsule())
        .shadow(color: .black.opacity(0.05), radius: 1, y: 1)
        .shadow(color: .black.opacity(0.11), radius: 14, y: 8)
        }
        .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, askFocused ? 8 : 0)
        .background(alignment: .bottom) {
            LinearGradient(colors: [Theme.bg.opacity(0), Theme.bg], startPoint: .top, endPoint: .center).padding(.top, -24).ignoresSafeArea(edges: .bottom)
        }
        .animation(.spring(duration: 0.25), value: empty)
    }

    private var askPlaceholder: String {
        store.team.count == 1 ? String(localized: "Peça algo pra \(store.team[0].name)…") : String(localized: "Peça algo ao time…")
    }

    private func send() {
        let text = ask.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !sending else { return }
        if dictation.listening { dictation.stop() }
        let target = requestTarget
        if case .invalid = target { store.problem = destinationLabel; return }
        sending = true
        Task {
            if let id = await destination(target) {
                if await store.send(text, to: id) {
                    ask = ""
                    askFocused = false
                    openConversation = id
                }
            } else {
                store.problem = String(localized: "Não achei uma conversa pra mandar o pedido.")
            }
            sending = false
        }
    }

    private var channels: [Conversation] {
        store.conversations.filter { c in c.isChannel && c.members.contains { id in store.team.contains { $0.id == id } } }
    }
    private var requestTarget: RequestTarget {
        .resolve(ask, selected: selected, team: store.team, channels: channels)
    }
    private var destinationLabel: String {
        let name: String
        switch requestTarget {
        case .invalid: return String(localized: "Menção inválida. Escolha o destino")
        case .agent(let id): name = store.agent(id)?.name ?? ""
        case .channel(let id): name = "#" + (store.conversation(id)?.name ?? "")
        case .assistant: name = "Tuca"
        }
        return String(localized: "Enviar para \(name)")
    }
    private func choose(_ value: String) {
        selected = value
        let text = ask.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.hasPrefix("@") {
            ask = text.replacingOccurrences(of: #"^@[^\s,:;!?]*[,:;!?]?\s*"#, with: "", options: .regularExpression)
        }
    }
    private func destination(_ target: RequestTarget) async -> String? {
        switch target {
        case .channel(let id): return id
        case .agent(let id):
            guard let a = store.agent(id) else { return nil }
            return await store.dm(with: a)
        case .invalid: return nil
        case .assistant: return try? await store.tuca()
        }
    }

    private func plain(_ md: String) -> String {
        md.replacingOccurrences(of: #"[*_`#>\[\]]"#, with: "", options: .regularExpression).replacingOccurrences(of: #"\(https?://[^)]+\)"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"\s*\n+\s*"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

/// A question that ends in a short list of choices ("- Lançar o app / - Contratar"): the choices
/// become one-tap answers, the rest is the question.
enum QuickAnswers {
    static func split(_ text: String) -> (question: String, options: [String]) {
        var lines = text.components(separatedBy: "\n")
        while let last = lines.last, last.trimmingCharacters(in: .whitespaces).isEmpty { lines.removeLast() }
        var options: [String] = []
        while let last = lines.last, let o = option(last) { options.insert(o, at: 0); lines.removeLast() }
        let question = lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        guard (2...4).contains(options.count), !question.isEmpty, options.allSatisfy({ $0.count <= 48 }) else { return (text, []) }
        return (question, options)
    }

    /// "- x", "* x", "• x", "1. x", "1) x", "a) x" → "x".
    private static func option(_ line: String) -> String? {
        let t = line.trimmingCharacters(in: .whitespaces)
        guard let r = t.range(of: #"^([-*•]|\d{1,2}[.)]|[a-dA-D]\))\s+"#, options: .regularExpression) else { return nil }
        let o = String(t[r.upperBound...]).replacingOccurrences(of: #"[*_`]"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        return o.isEmpty ? nil : o
    }
}

/// Everything that needs you, in full: each approval to decide here, each question to answer in its conversation.
struct InboxScreen: View {
    @Environment(Store.self) private var store
    @State private var answering: Question?
    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                ForEach(store.asked) { q in
                    Button { answering = q } label: { AskedRow(question: q).card() }.buttonStyle(.plain)
                }
                ForEach(store.waitingDocuments) { DocumentReview(item: $0).card() }
                ForEach(store.pendingApprovals) { ApprovalCard(approval: $0) }
                ForEach(store.questions) { m in
                    let a = store.agent(m.author.agentId)
                    NavigationLink(value: Route.chat(m.conversationId)) {
                        HStack(alignment: .top, spacing: 12) {
                            AgentFace(agent: a, size: 32)
                            VStack(alignment: .leading, spacing: 4) {
                                Text("\(a?.name ?? String(localized: "Um agente")) perguntou").font(.subheadline.weight(.semibold))
                                Text(m.run?.question ?? m.text).font(.callout).foregroundStyle(Theme.text).lineLimit(5).multilineTextAlignment(.leading)
                                Text("Responder").font(.caption.weight(.semibold)).foregroundStyle(Theme.accent)
                            }
                            Spacer(minLength: 0)
                        }
                        .card()
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(20)
            .animation(.spring(duration: 0.35), value: store.approvals)
        }
        .background(Theme.bg)
        .navigationTitle("Precisa de você")
        .sheet(item: $answering) { q in AnswerSheet(question: q) { store.go(.chat($0)) } }
    }
}

struct RoutineLine: View {
    let routine: Routine
    @Environment(Store.self) private var store
    var body: some View {
        HStack(spacing: 12) {
            AgentFace(agent: store.agent(routine.agentId), size: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(routine.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text(routine.nextAt.map { When.ahead($0) } ?? (routine.trigger != nil ? String(localized: "quando acontecer") : String(localized: "desligada"))).font(.caption).foregroundStyle(Theme.text3)
            }
            Spacer()
        }
        .padding(12)
    }
}

extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
    var firstCapitalized: String { prefix(1).uppercased() + dropFirst() }
}
