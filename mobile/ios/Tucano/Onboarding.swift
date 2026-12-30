import SwiftUI
import TucanoCore
import UIKit

/// The first minutes on a Tucano, once per Tucano on this phone. RootView shows it in place of the
/// tabs until `done` (which is what records the agreement), and `leave` goes back to the servers.
///
/// - Owner, admin, or anyone who connected by QR code or link: Achamos seu Tucano → O combinado →
///   Primeiro, você (skipped when there's a name and the space has one) → the first agent (an admin
///   with an empty team: FirstAgentFlow) → done.
/// - Someone who joined by an invite (InviteSheet was their step 1): O combinado → Conheça o time
///   (when there is one) → done.
///
/// The steps are decided once, when the first snapshot arrives; until then, a calm wait.
struct OnboardingFlow: View {
    /// The space has no name of its own yet: empty, or the person's name a new server gives it.
    @MainActor static func spaceIsDefault(_ store: Store) -> Bool {
        let space = store.settings.workspaceName.trimmingCharacters(in: .whitespaces)
        return space.isEmpty || space == store.me?.name.trimmingCharacters(in: .whitespaces) || space == store.me?.firstName
    }

    @Environment(Store.self) private var store
    @Environment(Servers.self) private var servers
    let done: () -> Void
    let leave: () -> Void

    enum Step: Hashable { case found, deal, you, firstAgent, team }

    @State private var steps: [Step] = []
    @State private var at = 0
    @State private var forward = true
    @State private var invited = false

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            if steps.isEmpty {
                OnboardingWait(phase: store.phase, home: store.server.pin != nil, leave: leave).transition(.opacity)
            } else {
                screen(steps[at])
                    .id(steps[at])
                    .transition(.asymmetric(
                        insertion: .move(edge: forward ? .trailing : .leading).combined(with: .opacity),
                        removal: .move(edge: forward ? .leading : .trailing).combined(with: .opacity)))
            }
        }
        .animation(.spring(duration: 0.45, bounce: 0.12), value: at)
        .animation(.easeInOut(duration: 0.3), value: steps.isEmpty)
        .onAppear(perform: plan)
        .onChange(of: store.phase) { plan() }
    }

    @ViewBuilder private func screen(_ step: Step) -> some View {
        switch step {
        case .found:
            FoundStep(next: next, notThis: notThis, back: leave)
        case .deal:
            DealStep(back: at > 0 ? { back() } : nil, step: dot(of: .deal), of: dots, agree: agreed, decline: leave)
        case .you:
            YouStep(back: back, step: dot(of: .you), of: dots, next: next)
        case .firstAgent:
            FirstAgentFlow(done: finish)
        case .team:
            TeamStep(step: dot(of: .team), of: dots, done: finish)
        }
    }

    // MARK: the plan

    private func plan() {
        guard steps.isEmpty, store.phase == .live else { return }
        invited = OnboardingMemo.invited(store.server)
        var s: [Step]
        if invited && !store.isAdmin {
            s = [.deal]
            if !store.team.isEmpty { s.append(.team) }
        } else {
            s = [.found, .deal]
            let noName = store.you != nil && (store.needsName || (store.me?.name ?? "").trimmingCharacters(in: .whitespaces).isEmpty)
            let noSpace = store.isAdmin && OnboardingFlow.spaceIsDefault(store)
            if noName || noSpace { s.append(.you) }
            if store.isAdmin && store.team.isEmpty { s.append(.firstAgent) }
        }
        steps = s
    }

    /// The steps with dots: all but "Achamos"; for the invitee, the invite was the first.
    private var dotted: [Step] { steps.filter { $0 != .found } }
    private var dots: Int { dotted.count + (invited && !steps.contains(.found) ? 1 : 0) }
    private func dot(of step: Step) -> Int { (dotted.firstIndex(of: step) ?? 0) + 1 + (invited && !steps.contains(.found) ? 1 : 0) }

    // MARK: moving

    private func go(_ to: Int) {
        guard steps.indices.contains(to) else { return }
        forward = to > at
        // The direction first, so the screen leaving takes it too; then the move.
        Task { @MainActor in at = to }
    }

    private func next() { if at + 1 < steps.count { go(at + 1) } else { finish() } }
    private func back() { go(at - 1) }

    /// "Combinado, continuar". What an invitee said they do is saved now, as their "about".
    private func agreed() {
        if let about = OnboardingMemo.about(store.server), let me = store.me, me.about.isEmpty {
            Task { try? await store.setMyName(me.name, about: about) }
        }
        OnboardingMemo.clearAbout(store.server)
        next()
    }

    private func finish() {
        OnboardingMemo.clear(store.server)
        done()
    }

    /// "Não é esse": this phone forgets that Tucano, and goes back.
    private func notThis() {
        let s = store.server
        servers.forget(s)
        Task { await ServerWebView.forget(s) }
        leave()
    }
}

// MARK: waiting for the first snapshot

/// Until the first snapshot. Never a dead end: when the Tucano doesn't answer (it's off, the phone
/// is away from the home Wi-Fi, the address changed), it says so after a few seconds, with a way back.
private struct OnboardingWait: View {
    let phase: Store.Phase
    let home: Bool // a Tucano on a computer at home (a pinned certificate): reached on its Wi-Fi only
    let leave: () -> Void
    @State private var breathe = false
    @State private var slow = false
    @Environment(\.accessibilityReduceMotion) private var still

    /// Not there yet: it said it can't reach the Tucano, or it has been trying for a while.
    private var stuck: Bool { phase == .offline || (phase == .connecting && slow) }

    var body: some View {
        VStack(spacing: 22) {
            Spacer()
            ToucanOnBlob(blob: 150, toucan: 110, shape: BlobShape(h: (0.44, 0.56, 0.52, 0.48), v: (0.50, 0.44, 0.56, 0.50)))
                .scaleEffect(breathe ? 1.04 : 0.97)
            VStack(spacing: 8) {
                Text(title).font(.display(24, .black)).foregroundStyle(Theme.text).multilineTextAlignment(.center)
                Text(subtitle).font(.system(size: 15)).foregroundStyle(Theme.text2).multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 32)
            if phase != .signedOut { ProgressView().tint(Theme.text3) }
            Spacer()
            if stuck || phase == .signedOut {
                VStack(spacing: 4) {
                    if home && stuck {
                        // The local network permission lives in the app's page of Settings.
                        Button("Abrir os Ajustes do iPhone") {
                            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                        }
                        .buttonStyle(.soft)
                    }
                    Button("Voltar", action: leave).buttonStyle(.quiet)
                }
                .padding(.horizontal, 24).padding(.bottom, 8)
                .transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.3), value: stuck)
        .accessibilityElement(children: .contain)
        .onAppear {
            guard !still else { return }
            withAnimation(.easeInOut(duration: 1.4).repeatForever(autoreverses: true)) { breathe = true }
        }
        .task {
            try? await Task.sleep(nanoseconds: 8_000_000_000)
            slow = true
        }
    }

    private var title: String {
        if phase == .signedOut { return String(localized: "O acesso a este Tucano não vale mais") }
        if stuck { return home ? String(localized: "Não achei seu computador") : String(localized: "Seu Tucano não respondeu") }
        return home ? String(localized: "Procurando seu computador…") : String(localized: "Abrindo seu Tucano…")
    }

    private var subtitle: String {
        if phase == .signedOut { return String(localized: "Peça um novo convite, ou conecte de novo com o QR code.") }
        if stuck {
            return home
                ? String(localized: "Deixe o iPhone no mesmo Wi-Fi do computador, com o computador ligado e o Tucano aberto. Se você negou o acesso à rede local, ligue em Ajustes › Tucano › Rede local. Se o computador mudou de rede, volte e leia o QR de novo.")
                : String(localized: "Veja se o iPhone está na internet. Continuo tentando enquanto isso.")
        }
        return String(localized: "Só um instante.")
    }
}

// MARK: Achamos seu Tucano

private struct FoundStep: View {
    @Environment(Store.self) private var store
    let next: () -> Void
    let notThis: () -> Void
    let back: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBar(back: back).padding(.horizontal, 24).padding(.top, 8)
            ScrollView {
                VStack(spacing: 0) {
                    ZStack(alignment: .bottomTrailing) {
                        ToucanOnBlob(blob: 180, toucan: 132, shape: BlobShape(h: (0.44, 0.56, 0.52, 0.48), v: (0.50, 0.44, 0.56, 0.50)))
                        Image(systemName: "checkmark").font(.system(size: 20, weight: .heavy)).foregroundStyle(.white)
                            .frame(width: 46, height: 46).background(Theme.good, in: Circle())
                            .overlay(Circle().strokeBorder(Theme.bg, lineWidth: 4))
                            .offset(x: -4, y: -6)
                            .accessibilityHidden(true)
                    }
                    .frame(width: 180, height: 180)
                    .padding(.top, 30)

                    Text("Achamos seu Tucano").font(.display(34, .black)).foregroundStyle(Theme.text)
                        .multilineTextAlignment(.center).padding(.top, 30)
                    Text(found)
                        .font(.system(size: 16)).foregroundStyle(Theme.text2).multilineTextAlignment(.center)
                        .padding(.top, 10)

                    VStack(spacing: 0) {
                        row(store.server.name, place) {
                            Circle().fill(Theme.good).frame(width: 10, height: 10).frame(width: 22)
                        }
                        line
                        row(roleTitle, roleDetail) {
                            Image(systemName: roleIcon).font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.actionText).frame(width: 22)
                        }
                        line
                        row(teamTitle, teamDetail) {
                            if store.team.isEmpty {
                                Image(systemName: "square.on.square").font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.text2).frame(width: 22)
                            } else {
                                FaceStack(agents: store.team, size: 30, max: 3, ring: Theme.panel)
                            }
                        }
                    }
                    .padding(.horizontal, 18).padding(.vertical, 6)
                    .background(Theme.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
                    .padding(.top, 28)
                }
                .padding(.horizontal, 24).padding(.bottom, 20)
            }
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 4) {
                Button("Conectar", action: next).buttonStyle(.big)
                Button("Não é esse", action: notThis).buttonStyle(.quiet)
            }
            .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 8)
            .background(Theme.bg)
        }
    }

    private var line: some View { Rectangle().fill(Theme.bg).frame(height: 1) }

    /// On a computer at home it's the person's own Tucano, maybe with no team at all: no talk of one.
    private var found: String {
        if store.server.pin != nil {
            return store.team.isEmpty ? String(localized: "Ele está no seu computador e pronto pra ganhar agentes.") : String(localized: "Ele está no seu computador, com seus agentes.")
        }
        return store.team.isEmpty ? String(localized: "Ele está no ar e pronto pra ganhar um time.") : String(localized: "Ele está no ar, com o time pronto pra trabalhar.")
    }

    private func row<Icon: View>(_ title: String, _ detail: String, @ViewBuilder icon: () -> Icon) -> some View {
        HStack(spacing: 12) {
            icon()
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.text).lineLimit(1).minimumScaleFactor(0.8)
                Text(detail).font(.system(size: 13)).foregroundStyle(Theme.text3).lineLimit(2)
            }
            Spacer(minLength: 0)
        }
        .frame(minHeight: 60)
        .accessibilityElement(children: .combine)
    }

    /// Where it runs: Tucano Pro (hosted for you), a computer at home, or a server of one's own.
    private var place: String {
        if store.server.origin.host?.hasSuffix(".pro.tucano.sh") == true { return String(localized: "Tucano Pro · no ar") }
        if store.server.pin != nil { return String(localized: "No seu computador · no ar") }
        return String(localized: "No seu servidor · no ar")
    }

    private var role: String { store.isOwner ? "owner" : store.me?.role ?? "member" }
    private var roleIcon: String { role == "owner" ? "crown" : role == "admin" ? "person.badge.key" : "person" }
    private var roleTitle: String {
        switch role {
        case "owner": String(localized: "Você entra como dono")
        case "admin": String(localized: "Você entra como admin")
        default: String(localized: "Você entra como membro")
        }
    }
    private var roleDetail: String {
        switch role {
        case "owner" where store.server.pin != nil: String(localized: "Suas conversas e aprovações, aqui no iPhone")
        case "owner": String(localized: "Quem cria agentes e chama o time é você")
        case "admin": String(localized: "Você também cria agentes e chama o time")
        default: String(localized: "Você conversa com os agentes e o time")
        }
    }

    private var teamTitle: String {
        store.team.isEmpty ? String(localized: "Nenhum agente ainda") : store.team.count == 1 ? String(localized: "1 agente no time") : String(localized: "\(store.team.count) agentes no time")
    }
    private var teamDetail: String {
        if store.team.isEmpty {
            return store.isAdmin ? String(localized: "A gente monta o primeiro junto, em 1 minuto") : String(localized: "Quem cuida do Tucano cria os agentes")
        }
        return store.team.prefix(4).map(\.name).formatted(.list(type: .and))
    }
}

// MARK: O combinado

private struct DealStep: View {
    let back: (() -> Void)?
    let step: Int
    let of: Int
    let agree: () -> Void
    let decline: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBar(back: back, step: step, of: of).padding(.horizontal, 24).padding(.top, 8)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Headline(title: String(localized: "O combinado"), subtitle: String(localized: "Quatro coisas antes de começar. Leva 20 segundos."))
                        .padding(.top, 26)
                    VStack(alignment: .leading, spacing: 22) {
                        point("sparkles", tint: Theme.agentText("violet"), fill: Theme.agentSoft("violet"),
                              String(localized: "Seus agentes são IA"),
                              String(localized: "O que você manda vai pros provedores de IA deste Tucano, como Anthropic, OpenAI ou Google, pra gerar as respostas."))
                        point("person.badge.key", tint: Theme.actionText, fill: Theme.accentSoft,
                              String(localized: "Quem cuida do Tucano decide"),
                              String(localized: "Os provedores e o que os agentes acessam são escolha do dono do time."))
                        point("lock", tint: Theme.agentText("teal"), fill: Theme.agentSoft("teal"),
                              String(localized: "Sem anúncio, sem rastreamento"),
                              String(localized: "O app só fala com o seu Tucano."))
                        point("flag", tint: Theme.danger, fill: Theme.danger.opacity(0.14),
                              String(localized: "Respeito, sem exceção"),
                              String(localized: "Conteúdo ofensivo ou abusivo tira o acesso. Pra denunciar algo, toque e segure."))
                    }
                    .padding(.top, 26)
                }
                .padding(.horizontal, 24).padding(.bottom, 20)
            }
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 4) {
                Link("Ler a política de privacidade", destination: Help.privacy)
                    .font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.actionText)
                    .frame(minHeight: 44).padding(.bottom, 2)
                Button("Combinado, continuar", action: agree).buttonStyle(.big)
                Button("Agora não", action: decline).buttonStyle(.quiet)
            }
            .padding(.horizontal, 24).padding(.top, 4).padding(.bottom, 8)
            .background(Theme.bg)
        }
    }

    private func point(_ icon: String, tint: Color, fill: Color, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon).font(.system(size: 20, weight: .semibold)).foregroundStyle(tint)
                .frame(width: 44, height: 44).background(fill, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(size: 17, weight: .bold)).foregroundStyle(Theme.text)
                Text(text).font(.system(size: 15)).lineSpacing(2).foregroundStyle(Theme.text2).fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Primeiro, você

private struct YouStep: View {
    @Environment(Store.self) private var store
    let back: () -> Void
    let step: Int
    let of: Int
    let next: () -> Void
    @State private var name = ""
    @State private var space = ""
    @State private var use: Int?
    @State private var busy = false
    @State private var problem: String?
    @FocusState private var focus: Field?
    private enum Field { case name, space }

    private static let uses: [(String, String)] = [
        (String(localized: "Minha empresa"), String(localized: "Uso o Tucano pra minha empresa.")),
        (String(localized: "Meu trabalho"), String(localized: "Uso o Tucano pro meu trabalho.")),
        (String(localized: "Clientes"), String(localized: "Uso o Tucano pra atender meus clientes.")),
        (String(localized: "Vida pessoal"), String(localized: "Uso o Tucano na minha vida pessoal.")),
    ]

    private var asksName: Bool { store.you != nil }
    private var ready: Bool { !asksName || !name.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        VStack(spacing: 0) {
            OnboardingBar(back: back, step: step, of: of).padding(.horizontal, 24).padding(.top, 8)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Headline(title: String(localized: "Primeiro, você"), subtitle: String(localized: "Os agentes usam isso pra saber com quem falam e pra quem trabalham."))
                        .padding(.top, 26)
                    if asksName {
                        label("Como te chamam?").padding(.top, 26)
                        BigField(placeholder: String(localized: "Seu nome"), text: $name, focused: focus == .name)
                            .focused($focus, equals: .name)
                            .textContentType(.name).autocorrectionDisabled().submitLabel(store.isAdmin ? .next : .continue)
                            .onSubmit { if store.isAdmin { focus = .space } else { save() } }
                            .padding(.top, 8)
                    }
                    if store.isAdmin {
                        label("Como se chama seu espaço?").padding(.top, asksName ? 18 : 26)
                        BigField(placeholder: String(localized: "Ex.: Agência Norte"), text: $space, focused: focus == .space)
                            .focused($focus, equals: .space)
                            .submitLabel(.done)
                            .padding(.top, 8)
                        Text("Aparece no topo do app e nos convites pro time.")
                            .font(.system(size: 13)).foregroundStyle(Theme.text3).padding(.top, 6)

                        label("Pra que você vai usar?").padding(.top, 20)
                        OnboardingWrap(spacing: 8) {
                            ForEach(Self.uses.indices, id: \.self) { i in
                                Chip(title: Self.uses[i].0, selected: use == i) { use = use == i ? nil : i }
                            }
                        }
                        .padding(.top, 10)
                    }
                    if let problem {
                        Label(problem, systemImage: "exclamationmark.circle.fill")
                            .font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.danger)
                            .fixedSize(horizontal: false, vertical: true).padding(.top, 18)
                    }
                }
                .padding(.horizontal, 24).padding(.bottom, 20)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .safeAreaInset(edge: .bottom) {
            Button(action: save) {
                if busy { ProgressView().tint(.white) } else { Text("Continuar") }
            }
            .buttonStyle(.big)
            .disabled(busy || !ready)
            .opacity(ready ? 1 : 0.5)
            .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 8)
            .background(Theme.bg)
        }
        .onAppear {
            if name.isEmpty { name = store.me?.name ?? "" }
            // A new server names its space after the person ("Eduardo"): that's no name yet.
            if space.isEmpty, !OnboardingFlow.spaceIsDefault(store) { space = store.settings.workspaceName }
            if asksName && name.isEmpty { focus = .name }
        }
    }

    private func label(_ text: LocalizedStringKey) -> some View {
        Text(text).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text2)
    }

    private func save() {
        guard ready, !busy else { return }
        busy = true
        problem = nil
        focus = nil
        let name = name.trimmingCharacters(in: .whitespaces)
        let space = space.trimmingCharacters(in: .whitespaces)
        Task {
            do {
                if asksName, name != store.me?.name || store.needsName {
                    try await store.setMyName(name, about: store.me?.about ?? "")
                }
                if store.isAdmin {
                    var patch: [String: JSON] = [:]
                    if !space.isEmpty, space != store.settings.workspaceName { patch["workspaceName"] = .string(space) }
                    // What it's for, as a line of the Tucano's context: only when that's still empty.
                    if let use, context.isEmpty { patch["context"] = .string(Self.uses[use].1) }
                    // Here, not as the tabs' alert later: a refusal shows under the fields.
                    if !patch.isEmpty {
                        do { try await store.request("updateSettings", ["patch": .object(patch)]) } catch {
                            throw Refusal(String(localized: "Não consegui salvar a configuração.") + " " + error.localizedDescription)
                        }
                    }
                }
                busy = false
                next()
            } catch {
                problem = error.localizedDescription
                busy = false
            }
        }
    }

    private var context: String {
        if case .string(let s)? = store.settings.raw["context"] { return s.trimmingCharacters(in: .whitespacesAndNewlines) }
        return ""
    }
}

// MARK: Conheça o time

private struct TeamStep: View {
    @Environment(Store.self) private var store
    let step: Int
    let of: Int
    let done: () -> Void
    @State private var page: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            OnboardingBar(step: step, of: of, skip: done).padding(.horizontal, 24).padding(.top, 8)
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Text(hello).font(.display(32, .black)).foregroundStyle(Theme.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 24).padding(.top, 22)
                    Text("Cada agente faz uma coisa bem. Fale com eles como falaria com um colega.")
                        .font(.system(size: 16)).foregroundStyle(Theme.text2).fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 24).padding(.top, 10)

                    carousel.padding(.top, 24)

                    if store.team.count > 1 {
                        HStack(spacing: 6) {
                            ForEach(store.team) { a in
                                Capsule().fill(a.id == (page ?? store.team.first?.id) ? Theme.ink : Theme.track)
                                    .frame(width: a.id == (page ?? store.team.first?.id) ? 18 : 6, height: 6)
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.top, 16)
                        .animation(.spring(duration: 0.3), value: page)
                        .accessibilityHidden(true)
                    }

                    if !others.isEmpty {
                        HStack(spacing: 12) {
                            HStack(spacing: -10) {
                                ForEach(others.prefix(3)) { p in
                                    PersonFace(person: p, size: 34).overlay(Circle().strokeBorder(Theme.bg, lineWidth: 2))
                                }
                            }
                            .accessibilityHidden(true)
                            Text(alsoHere).font(.system(size: 14)).foregroundStyle(Theme.text2).fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(.horizontal, 24).padding(.top, 22)
                    }
                }
                .padding(.bottom, 20)
            }
        }
        .safeAreaInset(edge: .bottom) {
            Button("Começar", action: done).buttonStyle(.big)
                .padding(.horizontal, 24).padding(.top, 8).padding(.bottom, 8)
                .background(Theme.bg)
        }
    }

    private var hello: String {
        let first = store.me?.firstName ?? ""
        return first.isEmpty ? String(localized: "Esse é o seu time.") : String(localized: "Oi, \(first)!\nEsse é o seu time.")
    }

    private var carousel: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 14) {
                ForEach(store.team) { a in
                    AgentCard(agent: a).frame(width: 300).frame(maxHeight: .infinity, alignment: .top).id(a.id)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .scrollTargetLayout()
        }
        .contentMargins(.horizontal, 24, for: .scrollContent)
        .scrollTargetBehavior(.viewAligned)
        .scrollPosition(id: $page)
    }

    private var others: [Person] { store.people.filter { $0.id != store.you && !$0.name.isEmpty } }

    /// "Eduardo, Ana e Rafa também estão aqui."
    private var alsoHere: String {
        let names = others.map(\.firstName)
        if names.count == 1 { return String(localized: "\(names[0]) também está aqui.") }
        if names.count <= 3 { return String(localized: "\(names.formatted(.list(type: .and))) também estão aqui.") }
        return String(localized: "\(names.prefix(3).joined(separator: ", ")) e mais \(names.count - 3) também estão aqui.")
    }
}

/// An agent of the team, as the invitee meets it: its face, name, role, and what to ask it.
private struct AgentCard: View {
    let agent: Agent

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 14) {
                AgentFace(agent: agent, size: 76)
                    .shadow(color: Theme.agent(agent.color, custom: agent.customColor).opacity(0.3), radius: 11, y: 10)
                VStack(alignment: .leading, spacing: 2) {
                    Text(agent.name).font(.display(26, .black)).foregroundStyle(Theme.text).lineLimit(1).minimumScaleFactor(0.7)
                    if !agent.role.isEmpty {
                        Text(agent.role).font(.system(size: 14, weight: .semibold)).foregroundStyle(tint).lineLimit(2)
                    }
                }
            }
            Text(String(localized: "Peça coisas como").uppercased()).font(.system(size: 12, weight: .bold)).tracking(0.6).foregroundStyle(tint)
                .padding(.top, 18)
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Suggestions.examples(for: agent), id: \.self) { e in
                    Text(e).font(.system(size: 14)).lineSpacing(1).foregroundStyle(Theme.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, 14).padding(.vertical, 11)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.raised, in: UnevenRoundedRectangle(topLeadingRadius: 16, bottomLeadingRadius: 4, bottomTrailingRadius: 16, topTrailingRadius: 16, style: .continuous))
                }
            }
            .padding(.top, 10)
        }
        .padding(22)
        .background(Theme.agentSoft(agent.color, custom: agent.customColor), in: RoundedRectangle(cornerRadius: 32, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var tint: Color { Theme.agentText(agent.color, custom: agent.customColor) }
}
