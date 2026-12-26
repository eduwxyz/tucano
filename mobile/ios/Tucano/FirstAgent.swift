import SwiftUI
import TucanoCore
import UIKit

/// An owner with an empty team (or anyone making one more agent): the first agent, chosen with the
/// Tuca by picking what it should take off their hands, not by filling a form. Calls `done` once
/// the agent exists (or the owner chose to do it later).
struct FirstAgentFlow: View {
    @Environment(Store.self) private var store
    let done: () -> Void

    @State private var born: AgentPlan? // a template, ready: the agent being born
    @State private var picked: AgentTemplate.Kind?
    @State private var text = ""
    @State private var dictation = Dictation()
    @FocusState private var typing: Bool
    @State private var busy = false
    @State private var problem: String?
    @State private var fromScratch = false
    @State private var createdFromScratch = false

    var body: some View {
        Group {
            if let plan = Binding($born) {
                AgentBirth(plan: plan, back: { withAnimation(.spring(duration: 0.4)) { born = nil } }, done: done)
                    .transition(.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .opacity))
            } else {
                choosing.transition(.opacity)
            }
        }
        .background(Theme.bg.ignoresSafeArea())
        .onDisappear { dictation.stop() }
        .onChange(of: dictation.problem) { if let p = dictation.problem { problem = p; dictation.problem = nil } }
        .sheet(isPresented: $fromScratch, onDismiss: { if createdFromScratch { done() } }) {
            AgentEditor(existing: nil) { _ in createdFromScratch = true }
        }
    }

    // MARK: what should it do

    private var choosing: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                VStack(alignment: .leading, spacing: 8) {
                    TucaBubble(text: greeting)
                    TucaBubble(text: question)
                }
                .padding(.top, 22)
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                    ForEach(AgentTemplate.all) { t in choice(t) }
                    other
                }
                .padding(.top, 20)
                if let problem { Text(problem).font(.footnote).foregroundStyle(Theme.danger).padding(.top, 12) }
            }
            .padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 16)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) { composer }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Image("Toucan").resizable().scaledToFill().frame(width: 40, height: 40)
                .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text("Tuca").font(.system(size: 16, weight: .bold)).foregroundStyle(Theme.text)
                Text("monta agentes pra você").font(.system(size: 13)).foregroundStyle(Theme.text2)
            }
            Spacer()
            Button("Depois") { dictation.stop(); done() }
                .font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text2)
                .frame(minWidth: 44, minHeight: 44).padding(.horizontal, 4)
        }
    }

    private var greeting: String {
        let first = store.me?.firstName ?? ""
        if store.team.isEmpty {
            return first.isEmpty ? String(localized: "Oi! Seu Tucano está no ar, mas o time ainda está vazio.") : String(localized: "Oi, \(first)! Seu Tucano está no ar, mas o time ainda está vazio.")
        }
        return first.isEmpty ? String(localized: "Quem mais entra no time?") : String(localized: "Oi, \(first)! Quem mais entra no time?")
    }

    private var question: String {
        store.team.isEmpty ? String(localized: "Qual é a primeira coisa que você queria tirar das suas costas?") : String(localized: "O que mais você queria tirar das suas costas?")
    }

    private func choice(_ t: AgentTemplate) -> some View {
        let on = picked == t.kind
        return Button {
            UISelectionFeedbackGenerator().selectionChanged()
            picked = t.kind
            typing = false
            withAnimation(.spring(duration: 0.4)) { born = AgentPlan(t, taken: store.agents) }
        } label: {
            tile(icon: t.icon, tint: t.iconTint, title: t.choice)
                .background(on ? Theme.agentSoft(t.color) : Theme.panel, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                .overlay { if on { RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(Theme.agent(t.color), lineWidth: 2) } }
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private var other: some View {
        Button { Task { await tellTuca(String(localized: "Quero montar um agente pra outra coisa.")) } } label: {
            tile(icon: "ellipsis", tint: Theme.text2, title: String(localized: "Outra coisa"))
                .background(Theme.panel, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        }
        .buttonStyle(PressStyle())
        .disabled(busy)
    }

    private func tile(icon: String, tint: Color, title: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Image(systemName: icon).font(.system(size: 21, weight: .semibold)).foregroundStyle(tint).frame(width: 24, height: 24)
                .accessibilityHidden(true)
            Text(title).font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.text).multilineTextAlignment(.leading)
                .lineSpacing(1).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .padding(16)
        .frame(maxWidth: .infinity, minHeight: 96, alignment: .topLeading)
        .contentShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }

    // MARK: or say it

    private var composer: some View {
        VStack(spacing: 4) {
            HStack(spacing: 8) {
                TextField("Ou conte do seu jeito…", text: $text, axis: .vertical)
                    .font(.system(size: 16)).lineLimit(1...4).focused($typing)
                    .submitLabel(.send)
                    .onSubmit(sendText)
                    .accessibilityLabel("Conte pra Tuca")
                if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || dictation.listening {
                    Button { dictation.toggle { text = $0 } } label: {
                        Image(systemName: dictation.listening ? "stop.fill" : "mic").font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(dictation.listening ? Theme.onAction : Theme.text)
                            .frame(width: 44, height: 44)
                            .background(dictation.listening ? Theme.action : Theme.bg, in: Circle())
                    }
                    .accessibilityLabel(dictation.listening ? "Parar de ditar" : "Ditar")
                } else {
                    Button(action: sendText) {
                        Image(systemName: "arrow.up").font(.system(size: 18, weight: .bold)).foregroundStyle(Theme.onAction)
                            .frame(width: 44, height: 44).background(Theme.action, in: Circle())
                    }
                    .disabled(busy)
                    .accessibilityLabel("Mandar pra Tuca")
                }
            }
            .padding(.leading, 18).padding(.trailing, 6).padding(.vertical, 6)
            .frame(minHeight: 56)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .shadow(color: .black.opacity(0.06), radius: 1, y: 1)
            .shadow(color: .black.opacity(0.08), radius: 12, y: 8)
            Button("Prefiro configurar do zero") { dictation.stop(); fromScratch = true }
                .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.actionText)
                .frame(minHeight: 44)
        }
        .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 6)
        .background(Theme.bg)
    }

    private func sendText() {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !said.isEmpty else { return }
        Task { await tellTuca(said) }
    }

    /// What doesn't fit a template goes to the Tuca: it asks what it needs and proposes the agent there.
    private func tellTuca(_ said: String) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        dictation.stop()
        do {
            guard let c = try await store.tuca() else { throw Refusal(String(localized: "Não consegui falar com a Tuca.")) }
            await store.send(said, to: c)
            text = ""
            done()
            // After this flow is gone (a sheet closing, or the tabs taking the onboarding's place), so the open tab takes the route.
            try? await Task.sleep(nanoseconds: 450_000_000)
            store.go(.chat(c))
        } catch { problem = error.localizedDescription }
    }
}

/// One of the Tuca's lines: a bubble on the paper, its tail at the bottom left.
private struct TucaBubble: View {
    let text: String
    var size: CGFloat = 16
    var body: some View {
        Text(text).font(.system(size: size)).foregroundStyle(Theme.text).lineSpacing(3)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 16).padding(.vertical, 13)
            .background(Theme.panel, in: UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 6, bottomTrailingRadius: 22, topTrailingRadius: 22, style: .continuous))
            .frame(maxWidth: 300, alignment: .leading)
    }
}

/// A tile that gives a little when pressed.
private struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(.spring(duration: 0.2), value: configuration.isPressed)
    }
}

// MARK: the agent is born

/// The agent the owner is about to call into the team: a template, with the changes made here.
struct AgentPlan: Equatable {
    var template: AgentTemplate
    var name: String
    var color: String

    @MainActor init(_ t: AgentTemplate, taken: [Agent]) {
        template = t
        color = t.color
        let used = Set(taken.flatMap { [$0.name.lowercased(), $0.handle.lowercased()] })
        name = t.names.first { !used.contains($0.lowercased()) && !used.contains(AgentEditor.slug($0)) }
            ?? (2...99).lazy.map { "\(t.names[0]) \($0)" }.first { !used.contains($0.lowercased()) } ?? t.names[0]
    }
}

private struct AgentBirth: View {
    @Binding var plan: AgentPlan
    let back: () -> Void
    let done: () -> Void
    @Environment(Store.self) private var store
    @State private var naming = false
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var nameFocused: Bool

    private var swatches: [(id: String, name: String)] {
        [("violet", String(localized: "Violeta")), ("sky", String(localized: "Azul")), ("teal", String(localized: "Verde-água")), ("amber", String(localized: "Âmbar")), ("rose", String(localized: "Rosa"))]
    }

    private var t: AgentTemplate { plan.template }
    private var name: String { plan.name.trimmingCharacters(in: .whitespaces) }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                HStack(alignment: .center, spacing: 10) {
                    Image("Toucan").resizable().scaledToFill().frame(width: 40, height: 40)
                        .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
                        .accessibilityHidden(true)
                    TucaBubble(text: t.feminine ? String(localized: "Pronto! Essa é a \(name.ifEmpty("…")). Quer mudar alguma coisa antes?") : String(localized: "Pronto! Esse é o \(name.ifEmpty("…")). Quer mudar alguma coisa antes?"), size: 15)
                    Spacer(minLength: 0)
                }
                card.padding(.top, 20)
                limit.padding(.top, 14)
                if let problem { Text(problem).font(.footnote).foregroundStyle(Theme.danger).padding(.top, 12).frame(maxWidth: .infinity, alignment: .leading) }
            }
            .padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 16)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 4) {
                Button { Task { await call() } } label: {
                    if busy { ProgressView().tint(.white) } else {
                        Text(t.feminine ? String(localized: "Chamar a \(name) pro time") : String(localized: "Chamar o \(name) pro time")).lineLimit(1).minimumScaleFactor(0.8)
                    }
                }
                .buttonStyle(.big)
                .disabled(busy || name.isEmpty || handle.isEmpty)
                Button("Ajustar com a Tuca", action: back).buttonStyle(.quiet).disabled(busy)
            }
            .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 6)
            .background(Theme.bg)
        }
    }

    private var card: some View {
        VStack(spacing: 0) {
            BigFace(color: plan.color)
            HStack(spacing: 8) {
                if naming {
                    TextField("Nome", text: $plan.name)
                        .font(.display(32, .black)).multilineTextAlignment(.center)
                        .textInputAutocapitalization(.words).autocorrectionDisabled()
                        .focused($nameFocused).submitLabel(.done)
                        .onSubmit { naming = false }
                        .fixedSize()
                } else {
                    Text(plan.name).font(.display(32, .black)).foregroundStyle(Theme.text)
                }
                Button {
                    naming.toggle()
                    nameFocused = naming
                } label: {
                    Image(systemName: naming ? "checkmark" : "pencil").font(.system(size: 14, weight: .bold)).foregroundStyle(Theme.agentText(plan.color))
                        .frame(width: 32, height: 32).background(Theme.panel.opacity(0.7), in: Circle())
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel(naming ? "Pronto" : "Mudar o nome")
            }
            .padding(.top, 8)
            Text(t.role).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.agentText(plan.color))

            HStack(spacing: 0) {
                ForEach(swatches, id: \.id) { s in
                    let on = s.id == plan.color
                    Button {
                        UISelectionFeedbackGenerator().selectionChanged()
                        withAnimation(.spring(duration: 0.3)) { plan.color = s.id }
                    } label: {
                        Circle().fill(Theme.agent(s.id)).frame(width: 30, height: 30)
                            .overlay { if on { Circle().strokeBorder(Theme.text, lineWidth: 2).padding(-5) } }
                            .frame(width: 40, height: 44).contentShape(Rectangle())
                    }
                    .accessibilityLabel(s.name)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .padding(.top, 10)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Cor")

            VStack(alignment: .leading, spacing: 10) {
                ForEach(t.does, id: \.self) { line in
                    HStack(spacing: 10) {
                        Image(systemName: "checkmark").font(.system(size: 11, weight: .heavy)).foregroundStyle(.white)
                            .frame(width: 24, height: 24).background(Theme.agent(plan.color), in: Circle())
                            .accessibilityHidden(true)
                        Text(line).font(.system(size: 15)).foregroundStyle(Theme.text).fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, 18)
        }
        .padding(.horizontal, 22).padding(.top, 26).padding(.bottom, 22)
        .frame(maxWidth: .infinity)
        .background(Theme.agentSoft(plan.color), in: RoundedRectangle(cornerRadius: 34, style: .continuous))
        .animation(.spring(duration: 0.3), value: plan.color)
    }

    private var limit: some View {
        let mi = (store.settings.defaultLimit / 1_000_000).formatted(.number.precision(.fractionLength(0...1)))
        return HStack(spacing: 12) {
            Image(systemName: "waveform.path.ecg").font(.system(size: 19, weight: .semibold)).foregroundStyle(Theme.text2).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Até \(mi) mi de tokens por mês").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                Text(t.feminine ? "Dá pra mudar depois, no perfil dela" : "Dá pra mudar depois, no perfil dele").font(.system(size: 13)).foregroundStyle(Theme.text2)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16).padding(.vertical, 14)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    /// The handle from the name, free among the agents (lia, lia-2…).
    private var handle: String {
        let base = AgentEditor.slug(name)
        guard base.count >= 2 else { return base.isEmpty ? "" : base + "-1" }
        let used = Set(store.agents.map(\.handle))
        if !used.contains(base) { return base }
        return (2...99).lazy.map { "\(base.prefix(29))-\($0)" }.first { !used.contains($0) } ?? base
    }

    /// The agent, as AgentEditor makes a new one, with the template's job and the server's monthly limit.
    private func call() async {
        busy = true
        defer { busy = false }
        let model = await store.everydayModel()
        let r: [String: JSON] = [
            "id": .string(UUID().uuidString.lowercased()), "used": .number(0), "grants": .object([:]), "memory": .string("auto"),
            "maxRoutines": .number(10), "archived": .bool(false),
            "name": .string(name), "handle": .string(handle), "role": .string(t.role), "color": .string(plan.color),
            "instructions": .string(t.instructions), "modelId": .string(model), "effort": .string("medium"),
            "limit": .number(store.settings.defaultLimit.rounded()),
            "computer": .bool(false), "web": .bool(true), "browser": .bool(false),
        ]
        do {
            try await store.saveAgent(r, channels: [])
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            done()
        } catch {
            problem = error.localizedDescription
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        }
    }
}

extension Store {
    /// The model a new agent runs on, as the desktop picks it (agentModel, src/shared/onboarding.ts):
    /// the everyday one of the first harness signed in on a plan (Claude's Sonnet, Codex's Luna),
    /// else the first model another harness lists. Sonnet when the server doesn't say (an older one).
    func everydayModel() async -> String {
        guard case .object(let engines)? = settings.raw["engines"] else { return "sonnet" }
        func ready(_ e: String) -> Bool {
            guard case .object(let s)? = engines[e] else { return false }
            return s["loggedIn"] == .bool(true) && s["soon"] != .bool(true) && s["off"] != .bool(true) && s["route"] != .string("gateway")
        }
        if ready("claude") { return "sonnet" }
        if ready("codex") { return "gpt-5.6-luna" }
        for e in ["opencode", "pi", "antigravity", "cursor", "grok"] where ready(e) {
            if case .object(let o)? = try? await request("engineModels", ["engine": .string(e)]),
               case .array(let models)? = o["models"], let first = models.first?.plain, !first.isEmpty {
                return "\(e):\(first)"
            }
        }
        return "sonnet"
    }
}

/// The agent's face, big, before the agent exists: Tucano's two eyes on its color, in a dashed ring.
private struct BigFace: View {
    let color: String
    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 46, style: .continuous)
                .strokeBorder(Theme.agent(color).opacity(0.5), style: StrokeStyle(lineWidth: 3, dash: [7, 6]))
            RoundedRectangle(cornerRadius: 36, style: .continuous)
                .fill(LinearGradient(colors: [Theme.agent(color), Theme.agent(color).opacity(0.85)], startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: 108, height: 108)
                .overlay { HStack(spacing: 14) { eye; eye }.offset(y: -3) }
                .shadow(color: Theme.agent(color).opacity(0.32), radius: 15, y: 14)
        }
        .frame(width: 132, height: 132)
        .accessibilityHidden(true)
    }

    private var eye: some View { RoundedRectangle(cornerRadius: 8, style: .continuous).fill(.white).frame(width: 15, height: 28) }
}

// MARK: the templates

/// A ready agent for one of the jobs on the first screen: who it is, what it does, how it works.
struct AgentTemplate: Identifiable, Equatable {
    enum Kind: String { case research, writing, planning, customers, sheets }
    let kind: Kind
    let choice: String // the tile: what the owner wants off their hands
    let icon: String
    let iconTint: Color
    let names: [String] // the first one free is taken
    let feminine: Bool // "a Lia", "o Theo"
    let role: String
    let color: String
    let does: [String]
    let instructions: String
    var id: String { kind.rawValue }

    static func == (a: Self, b: Self) -> Bool { a.kind == b.kind }

    @MainActor static var all: [AgentTemplate] {
        [
            AgentTemplate(
                kind: .research, choice: String(localized: "Pesquisar e resumir"), icon: "magnifyingglass", iconTint: Theme.agentText("violet"),
                names: ["Lia", "Ana", "Clara", "Iris"], feminine: true, role: String(localized: "Pesquisadora"), color: "violet",
                does: [String(localized: "Pesquisa na web, em sites confiáveis"), String(localized: "Responde em tópicos, com as fontes"), String(localized: "Te pergunta quando tiver dúvida")],
                instructions: String(localized: "Você pesquisa na web, em sites confiáveis, e responde com um resumo curto, em tópicos, sempre com as fontes. Quando o pedido não estiver claro, pergunte antes de começar. Diga quando não encontrar algo, em vez de inventar. Em português.")
            ),
            AgentTemplate(
                kind: .writing, choice: String(localized: "Escrever e-mails e posts"), icon: "pencil", iconTint: Theme.agentText("amber"),
                names: ["Theo", "Davi", "Leo", "Gael"], feminine: false, role: String(localized: "Redator"), color: "amber",
                does: [String(localized: "Escreve e-mails, posts e anúncios"), String(localized: "Pergunta o tom quando não estiver claro"), String(localized: "Te mostra o texto antes de mandar")],
                instructions: String(localized: "Você escreve textos claros e curtos: e-mails, posts, anúncios e respostas a clientes. Pergunte o tom e o público quando não estiverem claros. Mostre o texto antes; nunca envie nem publique nada sem a pessoa aprovar. Em português.")
            ),
            AgentTemplate(
                kind: .planning, choice: String(localized: "Organizar minha semana"), icon: "calendar", iconTint: Theme.agentText("teal"),
                names: ["Nina", "Malu", "Lara", "Bela"], feminine: true, role: String(localized: "Organização e planejamento"), color: "teal",
                does: [String(localized: "Monta planos e checklists práticos"), String(localized: "Põe prazos e responsáveis em tudo"), String(localized: "Quebra o que é grande em passos pequenos")],
                instructions: String(localized: "Você organiza tarefas, monta planos e checklists práticos, com prazos e responsáveis. Quebre o que é grande em passos pequenos e diga o que vem primeiro. Pergunte as datas e as prioridades quando faltarem. Em português.")
            ),
            AgentTemplate(
                kind: .customers, choice: String(localized: "Responder clientes"), icon: "bubble.left", iconTint: Theme.actionText,
                names: ["Bia", "Duda", "Sofia", "Lua"], feminine: true, role: String(localized: "Atendimento"), color: "rose",
                does: [String(localized: "Escreve respostas gentis e diretas"), String(localized: "Segue o jeito de falar da sua empresa"), String(localized: "Te pergunta antes de prometer algo")],
                instructions: String(localized: "Você ajuda a responder clientes: mensagens gentis, diretas e que resolvem, no tom da empresa. Quando faltar uma informação (prazo, preço, política), pergunte antes de responder. Nunca prometa nada que não foi combinado e não envie nada sem a pessoa aprovar. Em português.")
            ),
            AgentTemplate(
                kind: .sheets, choice: String(localized: "Cuidar de planilhas"), icon: "tablecells", iconTint: Theme.agentText("sky"),
                names: ["Caio", "Rafa", "Enzo", "Igor"], feminine: false, role: String(localized: "Planilhas e dados"), color: "sky",
                does: [String(localized: "Organiza e limpa planilhas"), String(localized: "Faz contas, tabelas e resumos"), String(localized: "Explica os números em palavras simples")],
                instructions: String(localized: "Você cuida de planilhas e dados: organiza, limpa, confere, faz contas, tabelas e resumos. Explique os números em palavras simples e diga de onde cada um saiu. Quando faltar um dado, pergunte em vez de supor. Em português.")
            ),
        ]
    }
}
