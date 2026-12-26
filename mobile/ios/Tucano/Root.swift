import SwiftUI
import TucanoCore
import UIKit

/// The app, once paired: four tabs on one Tucano, live (Hoje, Conversas, Time, Você).
struct RootView: View {
    let server: Server
    @State private var store: Store
    @State private var tab = 0
    @State private var paths: [[Route]] = [[], [], [], []]
    @State private var scenePausedAt: Date?
    @State private var keyboard = false
    @State private var bottomSafe: CGFloat = 34
    @State private var openFromToday: String?
    @State private var askName = false
    @State private var askedName = false // once per opening: "Agora não" means later
    @Environment(\.scenePhase) private var scene
    @AppStorage("appearance") private var appearance = "system" // this phone's, not the Tucano's: system, light, dark, oled
    @AppStorage private var aiConsent: Bool // this person said yes to what goes to the AI providers, for this Tucano
    var switchServer: () -> Void

    init(server: Server, token: String, switchServer: @escaping () -> Void) {
        self.server = server
        _store = State(initialValue: Store(server: server, token: token))
        _aiConsent = AppStorage(wrappedValue: false, "ai-consent-\(server.id.uuidString)")
        self.switchServer = switchServer
    }

    // Before anything, once per Tucano: the first minutes, with what goes to the AI providers and a
    // yes (App Store 5.1.2). In place of the tabs, not over them: a cover asked for while this view
    // arrives (just paired) gets dropped. The store connects so the steps know who you are and the
    // team; nothing goes to the AI before the yes.
    var body: some View {
        if aiConsent {
            tabs
        } else {
            // The first minutes (Onboarding.swift): ends with the agreement given, then the tabs.
            OnboardingFlow(done: { withAnimation { aiConsent = true } }, leave: switchServer)
                .environment(store)
                .onAppear { store.start() }
            #if DEBUG
                .onAppear { if ProcessInfo.processInfo.environment["TUCANO_AI_OK"] != nil { aiConsent = true } }
            #endif
        }
    }

    /// A tapped notification: its conversation, on Conversas, over anything that was open. One not
    /// here yet (a new channel) waits for the next snapshot; one that's gone opens Conversas.
    private func openTapped() {
        guard let o = PushCenter.shared.opening, o.server == server.id.uuidString, store.phase == .live else { return }
        PushCenter.shared.opening = nil
        closeCovers()
        guard let c = o.conversation else { paths[0] = []; tab = 0; return }
        tab = 1
        Task {
            if store.conversation(c) == nil { await store.reload() }
            guard store.conversation(c) != nil else { paths[1] = []; return }
            paths[1] = [.chat(c)]
            if let thread = o.thread {
                if store.messageById(thread) == nil { await store.loadOlder(c, through: thread) }
                if paths[1] == [.chat(c)], store.messageById(thread)?.conversationId == c { paths[1].append(.thread(c, thread)) }
            }
        }
    }

    private var presented: UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        return scene?.windows.first { $0.isKeyWindow }?.rootViewController?.presentedViewController
    }

    /// Whatever sheet or cover is up, closed: what comes next has to be seen.
    private func closeCovers() { presented?.presentingViewController?.dismiss(animated: false) }

    /// A screen pushed while a sheet goes away is dropped by SwiftUI: wait for it to be gone, and
    /// close one that stays (the screen was asked for from inside it).
    private func clearOfSheets() async {
        for _ in 0..<12 where presented != nil {
            try? await Task.sleep(nanoseconds: 60_000_000)
        }
        if presented != nil {
            closeCovers()
            try? await Task.sleep(nanoseconds: 350_000_000)
        }
    }

    /// A screen, on a tab: one already in its stack is gone back to, not opened twice (agent →
    /// conversation → agent… stays two deep).
    private func open(_ r: Route, in i: Int) {
        if let k = paths[i].lastIndex(of: r) { paths[i].removeSubrange((k + 1)...) } else { paths[i].append(r) }
    }

    private var tabs: some View {
        // The four places, each its own navigation, all kept alive (where you were stays) and only
        // the current one shown. Not a TabView: on iOS 26 its hidden bar still takes the touches
        // meant for the app's own bar, which floats in the same place.
        ZStack {
            place(0) { stack(0) { TodayScreen(openConversation: $openFromToday) } }
            place(1) { stack(1) { ChatsScreen() } }
            place(2) { stack(2) { TeamScreen() } }
            place(3) { stack(3) { MoreScreen(switchServer: switchServer) } }
        }
        .tint(Theme.accent)
        .environment(store)
        .background { GeometryReader { g in Color.clear.onAppear { bottomSafe = g.safeAreaInsets.bottom }.onChange(of: g.safeAreaInsets.bottom) { bottomSafe = $1 } }.ignoresSafeArea(.keyboard) }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboard = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboard = false }
        .overlay(alignment: .top) { status }
        .overlay(alignment: .top) {
            if let n = store.notice {
                Label(n, systemImage: "checkmark.circle.fill").font(.footnote.weight(.semibold)).foregroundStyle(Theme.good)
                    .padding(.horizontal, 14).padding(.vertical, 8).background(.regularMaterial, in: Capsule()).padding(.top, 4)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .task { try? await Task.sleep(nanoseconds: 3_000_000_000); withAnimation { store.notice = nil } }
            }
        }
        .animation(.spring(duration: 0.35), value: store.notice)
        // A server's owner, the first time: their name, before the team (and the agents) need it.
        .onChange(of: store.needsName) { if store.needsName && !askedName { askedName = true; askName = true } }
        .sheet(isPresented: $askName) { NameSheet().environment(store) } // presented outside the tabs, where the store is set
        // A tapped notification of this Tucano: its conversation opens (once the team is in).
        .task(id: PushCenter.shared.opening.map { "\($0.server)|\($0.conversation ?? "")" }) { openTapped() }
        .onChange(of: store.phase, initial: true) {
            if store.phase == .live {
                PushCenter.shared.liveServer = server.id.uuidString
                openTapped()
            } else if PushCenter.shared.liveServer == server.id.uuidString {
                PushCenter.shared.liveServer = nil
            }
        }
        // The token can come after the first load (Apple answers when it does).
        .onChange(of: PushCenter.shared.token) { store.registerPush() }
        .onChange(of: store.route) {
            guard let r = store.route else { return }
            store.route = nil
            let i = tab
            Task { await clearOfSheets(); open(r, in: i) }
        }
        // A route asked for just before the tabs came (the last onboarding step opening the Tuca).
        .task { if let r = store.route { open(r, in: tab); store.route = nil } }
        .onChange(of: openFromToday) {
            guard let c = openFromToday else { return }
            openFromToday = nil
            Task { await clearOfSheets(); tab = 0; open(.chat(c), in: 0) }
        }
        .onAppear {
            store.start()
            if let cached = Theme.cachedSkin(for: server.id) { Theme.appearance.skin = cached }
            #if DEBUG
            // Development only: a tab, and a conversation by name, to look at each screen in the simulator.
            let env = ProcessInfo.processInfo.environment
            if let t = env["TUCANO_TAB"].flatMap(Int.init) { tab = min(max(t, 0), 3) } // 0 Hoje, 1 Conversas, 2 Time, 3 Você
            if let a = env["TUCANO_THEME"] { appearance = a }
            if let s = env["TUCANO_SKIN"].flatMap(Skin.init(rawValue:)) { Theme.appearance.skin = s }
            if let name = env["TUCANO_CHAT"] {
                Task {
                    for _ in 0..<50 where store.conversations.isEmpty { try? await Task.sleep(nanoseconds: 200_000_000) }
                    if let c = store.conversations.first(where: { store.title(of: $0).localizedCaseInsensitiveContains(name) }) { paths[tab].append(Route.chat(c.id)) }
                }
            }
            if let name = env["TUCANO_AGENT"] {
                Task {
                    for _ in 0..<50 where store.agents.isEmpty { try? await Task.sleep(nanoseconds: 200_000_000) }
                    if let a = store.agents.first(where: { $0.name.localizedCaseInsensitiveContains(name) }) { paths[tab].append(Route.agent(a.id)) }
                }
            }
            if let title = env["TUCANO_WIKI"] { paths[tab].append(Route.wiki(title)) }
            let routes: [String: Route] = ["skills": .skills, "settings": .settings, "wikiChanges": .wikiChanges, "connectors": .connectors, "routines": .routines, "usage": .usage, "memory": .memory, "advanced": .advanced, "wikiSources": .wikiSources, "people": .people]
            if let r = env["TUCANO_ROUTE"].flatMap({ routes[$0] }) { paths[tab].append(r) }
            // A problem to show (the banner over sheets), and a notification tapped, after a few seconds.
            if let p = env["TUCANO_PROBLEM"] { Task { try? await Task.sleep(nanoseconds: 4_000_000_000); store.problem = p } }
            if let name = env["TUCANO_NOTIFY"] {
                Task {
                    try? await Task.sleep(nanoseconds: 6_000_000_000)
                    if let c = store.conversations.first(where: { store.title(of: $0).localizedCaseInsensitiveContains(name) }) {
                        PushCenter.shared.opening = (server.id.uuidString, c.id, nil)
                    }
                }
            }
            #endif
        }
        .onDisappear { store.stop() }
        .onChange(of: scene) {
            switch scene {
            case .active:
                PushCenter.shared.start()
                store.registerPush()
                if store.phase != .live { Task { await store.reload() } } else { store.resume() }
            case .background: store.pause()
            default: break
            }
        }
        .sheet(item: Binding(get: { store.page }, set: { store.page = $0 })) { url in ServerPage(url: url).environment(store) }
        // Above everything, sheets included: a banner in a window of its own (Overlay.swift).
        .background { ProblemWindow(store: store) }
        .onChange(of: appearance, initial: true) { _, value in Theme.appearance.oled = value == "oled" }
        .onChange(of: store.phase) { _, phase in
            #if DEBUG
            if ProcessInfo.processInfo.environment["TUCANO_SKIN"] != nil { return }
            #endif
            guard phase == .live, !store.savingSkin else { return }
            Theme.cacheSkin(store.settings.skin ?? .defaultSkin, for: server.id)
        }
        .onChange(of: store.settings.skin) { _, skin in
            #if DEBUG
            if ProcessInfo.processInfo.environment["TUCANO_SKIN"] != nil { return }
            #endif
            guard store.phase == .live, !store.savingSkin else { return }
            Theme.cacheSkin(skin ?? .defaultSkin, for: server.id)
        }
        .preferredColorScheme(appearance == "dark" || appearance == "oled" ? .dark : appearance == "light" ? .light : nil)
    }

    private func place<Content: View>(_ i: Int, @ViewBuilder content: () -> Content) -> some View {
        content()
            .environment(\.tabShown, tab == i)
            .opacity(tab == i ? 1 : 0)
            .allowsHitTesting(tab == i)
            .accessibilityHidden(tab != i)
            .zIndex(tab == i ? 1 : 0)
    }

    private func stack<Content: View>(_ i: Int, @ViewBuilder content: () -> Content) -> some View {
        NavigationStack(path: $paths[i]) {
            content()
                // The app's own bar (TabBar.swift), floating at the bottom of each place's first screen,
                // part of its layout so lists end above it and it gets its own touches (an overlay
                // over a List loses them to the rows under it). Away on pushed screens (a
                // conversation's composer sits there) and while typing.
                .safeAreaInset(edge: .bottom, spacing: 0) { bar(shown: !keyboard) }
                .navigationDestination(for: Route.self) { route in
                    // On pushed screens too, so another tab (or this one's top) is a tap away, from
                    // anywhere; not on a conversation, where the composer sits.
                    destination(route, i)
                        .safeAreaInset(edge: .bottom, spacing: 0) { bar(shown: !keyboard && !route.isConversation) }
                }
        }
        // [[Wiki]] links, in a reply or a page, open that page in this tab.
        .environment(\.openURL, OpenURLAction { url in
            // A site an agent runs on the server: through the server, signed in.
            if let page = store.reachable(url) { store.page = page; return .handled }
            if url.host == store.server.origin.host { store.page = url; return .handled }
            guard url.scheme == "tucano-wiki" else { return .systemAction }
            open(.wiki(url.absoluteString.dropFirst("tucano-wiki:".count).removingPercentEncoding ?? ""), in: i)
            return .handled
        })
    }

    /// The app's own bar (TabBar.swift), part of each screen's layout so lists end above it and it
    /// gets its own touches (an overlay over a List loses them to the rows under it). The tab you're
    /// in, tapped again: back to its top.
    @ViewBuilder private func bar(shown: Bool) -> some View {
        if shown {
            TabBar(tab: $tab) { t in paths[t] = [] }
                .padding(.top, 6).padding(.bottom, bottomSafe > 0 ? 0 : 10)
                .background(alignment: .bottom) {
                    LinearGradient(colors: [Theme.bg.opacity(0), Theme.bg.opacity(0.92)], startPoint: .top, endPoint: .bottom)
                        .padding(.top, -18).ignoresSafeArea(edges: .bottom).allowsHitTesting(false)
                }
        }
    }

    @ViewBuilder private func destination(_ route: Route, _ i: Int) -> some View {
        switch route {
        case .chat(let id): ChatScreen(conversationId: id)
        case .thread(let id, let root): ChatScreen(conversationId: id, threadRootId: root)
        case .agent(let id): AgentScreen(agentId: id)
        case .wiki(let title): WikiPageScreen(title: title)
        case .org: OrgScreen()
        case .routines: RoutinesScreen()
        case .memory: MemoryScreen()
        case .approvals: ApprovalsScreen()
        case .connectors: ConnectorsScreen()
        case .connector(let id): ConnectorScreen(id: id)
        case .wikiChanges: WikiChangesScreen()
        case .wikiChange(let id): WikiChangeScreen(id: id)
        case .skills: SkillsScreen()
        case .skill(let id): SkillScreen(id: id)
        case .settings: SettingsScreen()
        case .inbox: InboxScreen()
        case .usage: UsageScreen()
        case .wikiReview: WikiReviewScreen()
        case .advanced: AdvancedScreen()
        case .people: PeopleScreen()
        case .wikiSources: WikiSourcesScreen()
        case .wikiSchema: WikiSchemaScreen()
        case .wikiHistory(let t): WikiHistoryScreen(title: t)
        }
    }

    @ViewBuilder private var status: some View {
        switch store.phase {
        case .connecting where store.agents.isEmpty:
            Label("Conectando ao seu Tucano…", systemImage: "antenna.radiowaves.left.and.right").banner()
        case .offline where store.server.pin != nil:
            // A Tucano on a computer at home: only on its Wi-Fi, with the computer on.
            Label("Longe do computador: só no Wi-Fi de casa. Se ele mudou de rede, leia o QR de novo.", systemImage: "wifi.exclamationmark").banner(Theme.warn)
        case .offline:
            Label("Sem conexão: tentando de novo", systemImage: "wifi.exclamationmark").banner(Theme.warn)
        case .signedOut:
            AccessGoneBanner(server: store.server, reconnect: switchServer)
        default: EmptyView()
        }
    }
}

private extension View {
    func banner(_ color: Color? = nil) -> some View {
        self.font(.footnote.weight(.semibold)).foregroundStyle(color ?? Theme.text2)
            .padding(.horizontal, 14).padding(.vertical, 8)
            .background(.regularMaterial, in: Capsule())
            .padding(.top, 4)
            .transition(.move(edge: .top).combined(with: .opacity))
    }
}

/// You: who you are on this Tucano, and the rest of it (people, routines, memory, approvals, the
/// admins' connectors, skills and settings, this phone's look and language, help, the servers).
struct MoreScreen: View {
    @Environment(Store.self) private var store
    let switchServer: () -> Void
    @State private var full = false
    @State private var diagnostics = false
    @State private var themes = false
    @AppStorage("appearance") private var appearance = "system"

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text("Você").font(.display(34, .black)).foregroundStyle(Theme.text).frame(minHeight: 44).accessibilityAddTraits(.isHeader)
                header
                if store.you != nil {
                    group {
                        link(.people, String(localized: "Pessoas"), "person.2.fill", store.isShared ? "\(store.people.count)" : String(localized: "só você"))
                    }
                }
                group {
                    link(.routines, String(localized: "Rotinas"), "clock.arrow.circlepath", String(localized: "\(store.routines.filter(\.enabled).count) ligadas"))
                    link(.memory, String(localized: "Memória"), "brain.head.profile", store.memories.contains { $0.state == "pending" } ? String(localized: "\(store.memories.filter { $0.state == "pending" }.count) esperando") : "\(store.memories.filter { $0.state == "active" }.count)")
                    link(.approvals, String(localized: "Aprovações"), "checkmark.shield.fill", store.pendingApprovals.isEmpty ? "" : String(localized: "\(store.pendingApprovals.count) esperando"))
                }
                // The Tucano itself (its connectors, skills, settings, the wiki's decisions) is the admins'.
                if store.isAdmin {
                    VStack(alignment: .leading, spacing: 8) {
                        GroupLabel(text: String(localized: "O Tucano")).padding(.horizontal, 6)
                        group {
                            link(.connectors, String(localized: "Conectores"), "puzzlepiece.extension.fill", "\(store.connectors.filter { $0.status == "connected" }.count)/\(store.connectors.count)")
                            link(.skills, String(localized: "Skills"), "wand.and.stars", store.skills.contains { $0.state == "pending" } ? String(localized: "\(store.skills.filter { $0.state == "pending" }.count) esperando") : "\(store.skills.filter { $0.state == "active" }.count)")
                            link(.wikiChanges, String(localized: "Mudanças na wiki"), "tray.full.fill", "")
                            link(.usage, String(localized: "Uso"), "chart.bar.fill", "")
                            link(.settings, String(localized: "Configurações"), "gearshape.fill", "")
                            link(.advanced, String(localized: "Contas e integrações"), "key.fill", "")
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 8) {
                    GroupLabel(text: String(localized: "Este iPhone")).padding(.horizontal, 6)
                    group {
                        Menu {
                            Picker(selection: $appearance) {
                                Text("Igual ao iPhone").tag("system")
                                Text("Claro").tag("light")
                                Text("Escuro").tag("dark")
                                Text("Preto OLED").tag("oled")
                            } label: { EmptyView() }
                        } label: {
                            row(String(localized: "Aparência"), "circle.lefthalf.filled", appearanceName, trailing: "chevron.up.chevron.down")
                        }
                        Button { themes = true } label: {
                            row(String(localized: "Tema"), "paintpalette.fill", ThemeSheet.name(of: Theme.appearance.skin), trailing: "chevron.right")
                        }
                        .sheet(isPresented: $themes) { ThemeSheet() }
                        Button { diagnostics = true } label: {
                            row(String(localized: "Notificações"), "bell", store.pushReady ? String(localized: "Registrado") : String(localized: "Sem registro"), trailing: "chevron.right")
                        }.sheet(isPresented: $diagnostics) { PushDetails() }
                        // English or Portuguese: iOS keeps each app's language, in the app's page in Settings.
                        Button {
                            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                        } label: {
                            row(String(localized: "Idioma do app"), "globe", appLanguage, trailing: "arrow.up.forward.app")
                        }
                    }
                    footnote("O idioma muda nos Ajustes do iPhone, na página do Tucano. Os agentes respondem no idioma do Tucano.")
                }
                VStack(alignment: .leading, spacing: 8) {
                    group {
                        Link(destination: Help.support) { row(String(localized: "Ajuda e suporte"), "questionmark.circle.fill", "", trailing: "arrow.up.forward") }
                        Link(destination: Help.privacy) { row(String(localized: "Política de privacidade"), "hand.raised.fill", "", trailing: "arrow.up.forward") }
                        Link(destination: Help.contact) { row(String(localized: "Denunciar um problema"), "flag.fill", "", trailing: "arrow.up.forward") }
                    }
                    footnote("Pra denunciar uma resposta ou mensagem, toque e segure nela. A gente responde em até 24 horas.")
                }
                VStack(alignment: .leading, spacing: 8) {
                    group {
                        Button { full = true } label: { row(String(localized: "Tucano completo"), "macwindow", "", trailing: "chevron.right") }
                        Button(action: switchServer) { row(String(localized: "Trocar de servidor"), "square.stack.fill", "", trailing: "chevron.right") }
                    }
                    footnote("O Tucano completo é a tela do seu Tucano, como no computador.")
                }
            }
            .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 28)
        }
        .background(Theme.bg)
        .navigationTitle("Você")
        .toolbar(.hidden, for: .navigationBar)
        .fullScreenCover(isPresented: $full) {
            NavigationStack {
                FullTucano(server: store.server)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fechar") { full = false } } }
            }
        }
    }

    /// Who you are here: your face, your name, your role, and which Tucano (live or not).
    private var header: some View {
        HStack(spacing: 16) {
            if let me = store.me {
                PersonFace(person: me, size: 64)
            } else {
                Image("Toucan").resizable().frame(width: 64, height: 64).clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(store.me?.name.ifEmpty(String(localized: "Você")) ?? store.settings.workspaceName.ifEmpty("Tucano"))
                    .font(.display(24, .black)).foregroundStyle(Theme.text).lineLimit(2)
                if let me = store.me {
                    Text([role(me.role), me.about.isEmpty ? nil : me.about].compactMap { $0 }.joined(separator: " · "))
                        .font(.system(size: 15)).foregroundStyle(Theme.text2).lineLimit(2)
                }
                HStack(spacing: 6) {
                    Circle().fill(store.phase == .live ? Theme.good : Theme.warn).frame(width: 8, height: 8)
                    Text(tucanoLine).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text3).lineLimit(1)
                }
                .accessibilityElement(children: .combine)
            }
            Spacer(minLength: 0)
        }
        .padding(18)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
    }

    /// The Tucano's name, and the server's when it says something else.
    private var tucanoLine: String {
        let name = store.settings.workspaceName.ifEmpty("Tucano")
        if store.me == nil { return store.server.name.ifEmpty(name) } // the title already says the Tucano's name
        return name == store.server.name || store.server.name.isEmpty ? name : "\(name) · \(store.server.name)"
    }

    private func role(_ r: String) -> String? {
        ["owner": String(localized: "dono"), "admin": String(localized: "admin"), "member": String(localized: "membro")][r] ?? (r.isEmpty ? nil : r)
    }

    private var appearanceName: String {
        appearance == "oled" ? String(localized: "Preto OLED") : appearance == "light" ? String(localized: "Claro") : appearance == "dark" ? String(localized: "Escuro") : String(localized: "Igual ao iPhone")
    }

    /// The language the app is in, in its own words: "Português", "English".
    private var appLanguage: String {
        let code = Bundle.main.preferredLocalizations.first ?? "en"
        return (Locale(identifier: code).localizedString(forLanguageCode: code) ?? code).firstCapitalized
    }

    /// A soft group of rows, on the panel.
    private func group<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(spacing: 0) { content() }
            .padding(.vertical, 6)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
    }

    private func footnote(_ text: LocalizedStringKey) -> some View {
        Text(text).font(.system(size: 13)).foregroundStyle(Theme.text3).padding(.horizontal, 8).fixedSize(horizontal: false, vertical: true)
    }

    private func link(_ r: Route, _ title: String, _ icon: String, _ detail: String) -> some View {
        NavigationLink(value: r) { row(title, icon, detail, trailing: "chevron.right") }.buttonStyle(.plain)
    }

    private func row(_ title: String, _ icon: String, _ detail: String, trailing: String) -> some View {
        HStack(spacing: 14) {
            IconTile(systemImage: icon, tint: Theme.actionText, fill: Theme.accentSoft, size: 34)
            Text(title).font(.system(size: 16, weight: .medium)).foregroundStyle(Theme.text)
            Spacer(minLength: 8)
            if !detail.isEmpty { Text(detail).font(.system(size: 15)).foregroundStyle(Theme.text3).lineLimit(1) }
            Image(systemName: trailing).font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.text3)
        }
        .padding(.horizontal, 14).frame(minHeight: 54)
        .contentShape(Rectangle())
    }
}

/// Two-column grid of the eight looks, previewed in the phone's current light/dark/OLED mode.
struct ThemeSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme
    @State private var saving: Skin? = nil

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    static func name(of skin: Skin) -> String {
        switch skin {
        case .mata: String(localized: "Mata")
        case .praia: String(localized: "Praia")
        case .ipe: String(localized: "Ipê")
        case .sertao: String(localized: "Sertão")
        case .serra: String(localized: "Serra")
        case .cidade: String(localized: "Cidade")
        case .olinda: String(localized: "Olinda")
        case .papel: String(localized: "Papel")
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Vale pra você no celular e no computador. Claro, escuro e Preto OLED continuam só neste aparelho.")
                        .font(.system(size: 14))
                        .foregroundStyle(Theme.text2)
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(Skin.allCases, id: \.self) { id in
                            tile(for: id)
                        }
                    }
                }
                .padding(20)
            }
            .background(Theme.bg)
            .navigationTitle("Tema")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Fechar") { dismiss() }
                }
            }
        }
        .presentationDragIndicator(.visible)
    }

    private func tile(for id: Skin) -> some View {
        let isDark = colorScheme == .dark
        let oled = Theme.appearance.oled
        let c = id.colors(dark: isDark, oled: oled)
        let selected = Theme.appearance.skin == id
        let label = Self.name(of: id)
        return Button {
            pick(id)
        } label: {
            VStack(spacing: 0) {
                if id != .papel {
                    ZStack(alignment: .bottom) {
                        Color(hex: c.bg)
                        LandscapeView(skin: id, dark: isDark, ground: Color(hex: c.bg))
                            .frame(height: 56)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                        HStack {
                            Capsule()
                                .fill(Color(hex: c.ink))
                                .frame(maxWidth: .infinity)
                                .frame(height: 18)
                                .overlay(alignment: .leading) {
                                    HStack(spacing: 4) {
                                        Circle().fill(Color(hex: c.onInk)).frame(width: 5, height: 5)
                                        Circle().fill(Color(hex: c.onInk).opacity(0.55)).frame(width: 5, height: 5)
                                        Circle().fill(Color(hex: c.onInk).opacity(0.55)).frame(width: 5, height: 5)
                                    }
                                    .padding(.leading, 6)
                                }
                            Spacer(minLength: 8)
                            Capsule()
                                .fill(Color(hex: c.action))
                                .frame(width: 28, height: 18)
                                .overlay { Circle().fill(Color(hex: c.onAction)).frame(width: 6, height: 6) }
                        }
                        .padding(.horizontal, 10)
                        .padding(.bottom, 8)
                    }
                    .frame(height: 80)
                } else {
                    VStack(spacing: 0) {
                        HStack {
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(Color(hex: c.panel))
                                .frame(maxWidth: .infinity)
                                .frame(height: 14)
                                .overlay(alignment: .leading) {
                                    Capsule().fill(Color(hex: c.text2)).frame(width: 44, height: 4).padding(.leading, 5)
                                }
                            Spacer(minLength: 8)
                            RoundedRectangle(cornerRadius: 7, style: .continuous)
                                .fill(Color(hex: c.accentSoft))
                                .frame(width: 28, height: 14)
                                .overlay { Circle().fill(Color(hex: c.actionText)).frame(width: 6, height: 6) }
                        }
                        Spacer(minLength: 0)
                        HStack {
                            Capsule()
                                .fill(Color(hex: c.ink))
                                .frame(maxWidth: .infinity)
                                .frame(height: 18)
                                .overlay(alignment: .leading) {
                                    HStack(spacing: 4) {
                                        Circle().fill(Color(hex: c.onInk)).frame(width: 5, height: 5)
                                        Circle().fill(Color(hex: c.onInk).opacity(0.55)).frame(width: 5, height: 5)
                                        Circle().fill(Color(hex: c.onInk).opacity(0.55)).frame(width: 5, height: 5)
                                    }
                                    .padding(.leading, 6)
                                }
                            Spacer(minLength: 8)
                            Capsule()
                                .fill(Color(hex: c.action))
                                .frame(width: 28, height: 18)
                                .overlay { Circle().fill(Color(hex: c.onAction)).frame(width: 6, height: 6) }
                        }
                    }
                    .padding(10)
                    .frame(height: 80)
                    .background(Color(hex: c.bg))
                }

                HStack {
                    Text(label)
                        .font(.system(size: 15, weight: selected ? .bold : .semibold))
                        .foregroundStyle(Theme.text)
                        .lineLimit(1)
                    Spacer(minLength: 4)
                    if selected {
                        Image(systemName: "checkmark")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(Theme.actionText)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(Theme.panel)
            }
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .strokeBorder(selected ? Theme.action : Theme.border, lineWidth: 2)
            )
            .opacity(saving != nil && saving != id ? 0.65 : 1)
        }
        .buttonStyle(.plain)
        .disabled(saving != nil)
        .accessibilityLabel(label)
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
    }

    private func pick(_ id: Skin) {
        guard id != Theme.appearance.skin, saving == nil else { return }
        let previous = Theme.appearance.skin
        Theme.appearance.skin = id
        saving = id
        Task {
            let ok = await store.setSkin(id)
            if ok {
                Theme.cacheSkin(id, for: store.server.id)
            } else {
                Theme.appearance.skin = previous
            }
            saving = nil
        }
    }
}

/// The server's own page, for what the app doesn't draw (ServerWebView: no bridge of the app's).
struct FullTucano: View {
    let server: Server
    @Environment(Servers.self) private var servers
    @State private var preview: URL?
    @State private var shared: URL?

    var body: some View {
        Group {
            if let token = servers.token(for: server) {
                ServerWebView(server: server, token: token, onOpenWindow: { preview = $0 }, onDownloaded: { shared = $0 }).ignoresSafeArea(edges: .bottom)
            }
        }
        .navigationTitle(server.name).navigationBarTitleDisplayMode(.inline)
        .sheet(item: $preview) { url in
            if let token = servers.token(for: server) {
                NavigationStack {
                    ServerWebView(server: server, token: token, start: url)
                        .ignoresSafeArea(edges: .bottom)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fechar") { preview = nil } } }
                }
                .presentationDragIndicator(.visible)
            }
        }
        .sheet(item: $shared) { file in ShareSheet(items: [file]).presentationDetents([.medium, .large]) }
    }
}
