import SwiftUI
import TucanoCore
import UIKit

/// The first screen: the Tucano (its tabs), the list to pick one, or how to connect one. Every
/// way in arrives here (the QR code, a paste, a tucano:// link from outside), so one connect runs
/// at a time, with a wait on screen, and a link from outside finds a screen to ask on.
struct Home: View {
    @Environment(Servers.self) private var servers
    @AppStorage("current") private var current = ""
    @State private var picking = false
    @State private var scanning = false
    @State private var scanned: String? // what the scanner read, connected once it's closed
    @State private var pasteAfterScan = false // or "Colar um link" there
    @State private var problem: Problem?
    @State private var inviting: Pairing? // an invite: a name first, then in
    @State private var pending: Pairing? // a link that came from outside: asked about first
    @State private var widgetTab: Int?
    @State private var arrived: URL? // a link from outside while a cover was up: read once it's closed
    @State private var busy = false // a code being traded at the server

    /// What went wrong, for the alert: and, when the fix is there, a way to the iPhone's Settings.
    struct Problem: Equatable {
        var title = String(localized: "Não deu pra conectar")
        var text: String
        var settings = false
    }

    var body: some View {
        Group {
            if let s = active, let token = servers.token(for: s), !picking {
                // A new key for the same Tucano (connected again) starts it over, with the new key.
                RootView(server: s, token: token, widgetTab: $widgetTab) { picking = true }.id("\(s.id.uuidString)|\(s.origin)|\(token)")
            } else if servers.list.isEmpty {
                Welcome(scan: { scanning = true }, paste: paste)
            } else {
                picker
            }
        }
        .overlay { if busy { connecting.transition(.opacity) } }
        .animation(.easeInOut(duration: 0.2), value: busy)
        // Full screen, the camera; what it read is connected after it closes, so an alert or the
        // invite has a screen to come up on.
        .fullScreenCover(isPresented: $scanning, onDismiss: {
            if let text = scanned { scanned = nil; connect(text) }
            if pasteAfterScan { pasteAfterScan = false; paste() }
            openArrived()
        }) {
            Scanner(found: { text in
                scanned = text
                scanning = false
            }, paste: {
                pasteAfterScan = true
                scanning = false
            })
        }
        .fullScreenCover(item: $inviting, onDismiss: openArrived) { p in
            InviteSheet(pairing: p) { s in current = s.id.uuidString; picking = false }.environment(servers)
        }
        // tucano://connect…, from a message, a QR code read by the Camera app, a web page.
        // Any page can ask the system to open one, so it's never paired without asking.
        .onOpenURL(perform: opened)
        .alert(item: $pending) { p in
            Alert(
                title: Text("Conectar ao Tucano em \(p.name)?"),
                message: Text("Esse link dá acesso a um Tucano num servidor: quem tem o link controla os agentes de lá. Conecte só se foi você quem criou esse servidor ou se confia em quem mandou."),
                primaryButton: .default(Text("Conectar")) { pair(p) },
                secondaryButton: .cancel(Text("Cancelar"))
            )
        }
        .alert(problem?.title ?? "", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } }), presenting: problem) { p in
            if p.settings, let url = URL(string: UIApplication.openSettingsURLString) {
                Button("Abrir os Ajustes") { UIApplication.shared.open(url) }
            }
            Button("OK", role: .cancel) {}
        } message: { Text($0.text) }
        #if DEBUG
        // Development only: an invite link's screen, to look at it in the simulator.
        .onAppear { if let link = ProcessInfo.processInfo.environment["TUCANO_INVITE"], let p = Pairing.parse(link), p.invite != nil { picking = true; inviting = p } }
        #endif
        .onChange(of: servers.list) { if active == nil, let only = servers.list.last { current = only.id.uuidString; picking = false } }
        // A tapped notification of another Tucano on this phone: that one opens.
        .onChange(of: PushCenter.shared.opening?.server) { _, id in
            if let id, servers.list.contains(where: { $0.id.uuidString == id }), id != current { current = id; picking = false }
        }
    }

    private var active: Server? { servers.list.first { $0.id.uuidString == current } ?? (servers.list.count == 1 ? servers.list.first : nil) }

    /// While a code is traded (up to 20 s, more for a computer at home): a wait, and nothing to tap under it.
    private var connecting: some View {
        ZStack {
            Color.black.opacity(0.28).ignoresSafeArea()
            VStack(spacing: 14) {
                ProgressView().controlSize(.large).tint(Theme.text2)
                Text("Conectando ao seu Tucano…").font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text)
            }
            .padding(.horizontal, 28).padding(.vertical, 24)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
            .shadow(color: .black.opacity(0.12), radius: 18, y: 10)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isModal)
    }

    /// Several Tucanos on this phone: which one. Swipe one away to forget it here.
    private var picker: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(servers.list) { s in
                        Button { current = s.id.uuidString; picking = false } label: {
                            HStack(spacing: 14) {
                                Image("Toucan").resizable().scaledToFill().frame(width: 44, height: 44)
                                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                                    .accessibilityHidden(true)
                                Text(s.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(1)
                                Spacer()
                                if s.id == active?.id {
                                    Image(systemName: "checkmark.circle.fill").font(.system(size: 20)).foregroundStyle(Theme.actionText)
                                        .accessibilityLabel(String(localized: "Aberto agora"))
                                }
                            }
                            .padding(.vertical, 4)
                        }
                        .listRowBackground(Theme.panel)
                        .listRowSeparator(.hidden)
                    }
                    .onDelete { idx in idx.map { servers.list[$0] }.forEach(forget) }
                } footer: {
                    Text("Deslize pra esquerda pra esquecer um servidor neste iPhone. O Tucano dele continua lá, com tudo.")
                        .foregroundStyle(Theme.text3)
                }
                Section {
                    VStack(spacing: 10) {
                        Button { scanning = true } label: { Label("Ler QR code", systemImage: "qrcode.viewfinder") }
                            .buttonStyle(.soft)
                        Button(action: paste) { Label("Colar link", systemImage: "link") }
                            .buttonStyle(.soft)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.bg)
            .navigationTitle("Seus Tucanos")
            .toolbar { if active != nil { ToolbarItem(placement: .confirmationAction) { Button("Fechar") { picking = false } } } }
        }
        .tint(Theme.actionText)
    }

    /// What was copied: a link (as a link, or as text). Reading it is what asks to paste.
    private static var clipboard: String? {
        UIPasteboard.general.url?.absoluteString ?? UIPasteboard.general.string
    }

    private func paste() {
        // Nothing copied: say what to copy, without asking to paste.
        guard UIPasteboard.general.hasURLs || UIPasteboard.general.hasStrings else {
            problem = Problem(text: String(localized: "Copie o link do convite que te mandaram (ou o de conexão do seu Tucano) e toque aqui de novo."))
            return
        }
        connect(Self.clipboard ?? "")
    }

    // Here the person chose to connect (read the code, pasted the link), with the warning on screen.
    private func connect(_ text: String) {
        guard let p = Pairing.parse(text) else {
            problem = Problem(text: String(localized: "Esse não é um link do Tucano. Leia o QR que o seu Tucano mostra, ou cole o link de convite que te mandaram.") + "\n\n" + Help.whereToConnect)
            return
        }
        if p.invite != nil { inviting = p; return }
        pair(p)
    }

    /// The code traded for this phone's key, once at a time: a second scan of the same code while
    /// the first is on its way would be refused as used, over a Tucano already connected.
    private func pair(_ p: Pairing) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                current = try await servers.add(p).id.uuidString
                picking = false
            } catch {
                problem = Problem(text: (error as? Pairing.RedeemError)?.words ?? error.localizedDescription, settings: error is HomeUnreachable)
            }
        }
    }

    /// A link from outside. Over the camera or an invite (the person gave up there and tapped the
    /// link in Mail), the alert would have no screen to come up on: that closes first.
    private func opened(_ url: URL) {
        guard !busy else { return }
        if scanning || inviting != nil {
            arrived = url
            scanning = false
            inviting = nil
            return
        }
        problem = nil
        if let target = ["today", "chats", "team"].firstIndex(where: { url.absoluteString == "tucano://widget/" + $0 }) {
            widgetTab = target
            return
        }
        guard let p = Pairing.parse(url.absoluteString) else {
            problem = Problem(title: String(localized: "Esse não é um link de conexão do Tucano"), text: Help.whereToConnect)
            return
        }
        if p.invite != nil { inviting = p } else { pending = p }
    }

    private func openArrived() {
        guard let url = arrived else { return }
        arrived = nil
        opened(url)
    }

    private func forget(_ s: Server) {
        servers.forget(s)
        Task { await ServerWebView.forget(s) }
    }
}

/// The very first screen: the toucan and its team, and the ways in (a QR code, an invite, a link
/// already copied).
struct Welcome: View {
    let scan: () -> Void
    let paste: () -> Void
    @State private var copiedLink = false // the clipboard seems to hold a link (seen without reading it)
    @State private var noTucano = false
    @Environment(\.scenePhase) private var scene

    var body: some View {
        GeometryReader { geo in
            let scale = min(1, (geo.size.width - 48) / 342, max(0.6, (geo.size.height - (copiedLink ? 474 : 400)) / 330))
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Spacer()
                    Button(action: scan) {
                        Label("Ler QR", systemImage: "qrcode.viewfinder")
                            .font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                            .padding(.horizontal, 16).frame(height: 44)
                            .background(Theme.panel, in: Capsule())
                            .shadow(color: .black.opacity(0.06), radius: 9, y: 6)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(String(localized: "Ler o QR code do seu Tucano"))
                }

                WelcomeHero()
                    .frame(width: 342, height: 330)
                    .scaleEffect(scale)
                    .frame(maxWidth: .infinity)
                    .frame(height: 330 * scale)
                    .padding(.top, 6)

                Text("Seu time de IA,\nno seu bolso.")
                    .font(.display(38, .black)).tracking(-0.5)
                    .foregroundStyle(Theme.text).fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 8)
                Text("Agentes que pesquisam, escrevem e organizam por você. Você só diz o que precisa.")
                    .font(.system(size: 17)).lineSpacing(3).foregroundStyle(Theme.text2)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 12)

                Spacer(minLength: 16)

                if copiedLink { clipboardCard.padding(.bottom, 14).transition(.move(edge: .bottom).combined(with: .opacity)) }

                Button("Tenho um convite", action: paste).buttonStyle(.big)
                Button("Ainda não tenho um Tucano") { noTucano = true }
                    .buttonStyle(QuietButtonStyle(color: Theme.text))
                    .frame(minHeight: 52)
                    .padding(.top, 6)
            }
            .padding(.horizontal, 24)
            .padding(.top, 10)
            .padding(.bottom, 8)
        }
        .background(Theme.bg.ignoresSafeArea())
        .animation(.spring(duration: 0.4), value: copiedLink)
        .sheet(isPresented: $noTucano) { NoTucanoSheet() }
        .task { await lookAtClipboard() }
        .onChange(of: scene) { if scene == .active { Task { await lookAtClipboard() } } }
        .onReceive(NotificationCenter.default.publisher(for: UIPasteboard.changedNotification)) { _ in Task { await lookAtClipboard() } }
    }

    /// "Link do Tucano copiado": shown when the clipboard looks like it holds a link. Looking
    /// doesn't read it (no paste prompt); it's read only when the person taps.
    private var clipboardCard: some View {
        Button(action: paste) {
            HStack(spacing: 12) {
                IconTile(systemImage: "link", size: 36)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Link do Tucano copiado").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text)
                    Text("Toque pra conectar com ele").font(.system(size: 13)).foregroundStyle(Theme.text3)
                }
                Spacer(minLength: 8)
                Text("Conectar").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.actionText)
            }
            .padding(.horizontal, 14).padding(.vertical, 12)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private func lookAtClipboard() async {
        let board = UIPasteboard.general
        var link = board.hasURLs
        if !link, board.hasStrings {
            let found = try? await board.detectedPatterns(for: [\UIPasteboard.DetectedValues.probableWebURL])
            link = found?.contains(\UIPasteboard.DetectedValues.probableWebURL) == true
        }
        copiedLink = link
    }
}

/// The toucan on the blob, and three of the team floating around it. Drawn at 342×330, the
/// mockup's size; Welcome scales it to the screen.
private struct WelcomeHero: View {
    @State private var float = false
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        ZStack {
            ToucanOnBlob(blob: 250, toucan: 196).position(x: 171, y: 40 + 125)
            face("violet", 62, rotation: -9).position(x: 22 + 31, y: 36 + 31).offset(y: float ? -5 : 3)
            face("amber", 54, rotation: 8).position(x: 342 - 16 - 27, y: 18 + 27).offset(y: float ? 4 : -4)
            face("teal", 66, rotation: -5).position(x: 342 - 30 - 33, y: 330 - 26 - 33).offset(y: float ? -4 : 4)
        }
        .overlay(alignment: .bottomLeading) {
            HStack(spacing: 5) {
                Text("Pesquisei 12 fontes")
                Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.good)
            }
            .font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.text)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(Theme.panel, in: UnevenRoundedRectangle(topLeadingRadius: 16, bottomLeadingRadius: 4, bottomTrailingRadius: 16, topTrailingRadius: 16, style: .continuous))
            .shadow(color: .black.opacity(0.10), radius: 9, y: 6)
            .offset(x: 40, y: float ? -38 : -42)
        }
        .frame(width: 342, height: 330)
        .accessibilityHidden(true)
        .onAppear {
            guard !still else { return }
            withAnimation(.easeInOut(duration: 2.6).repeatForever(autoreverses: true)) { float = true }
        }
    }

    private func face(_ color: String, _ size: CGFloat, rotation: Double) -> some View {
        AgentFace(agent: Agent(id: color, name: "", color: color), size: size)
            .rotationEffect(.degrees(rotation))
            .shadow(color: .black.opacity(0.16), radius: 12, y: 10)
    }
}

/// "Ainda não tenho um Tucano": where one comes from. No prices and no buying here (App Store 3.1.1):
/// what each way is, and the site.
private struct NoTucanoSheet: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Spacer()
                Button { dismiss() } label: {
                    Image(systemName: "xmark").font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.text2)
                        .frame(width: 44, height: 44).background(Theme.chip, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(localized: "Fechar"))
            }
            Headline(title: String(localized: "Ainda não tem um Tucano?"), subtitle: String(localized: "O app conecta num Tucano que já existe. Ele pode vir de dois lugares."), size: 30)
                .padding(.top, 4)
            VStack(alignment: .leading, spacing: 18) {
                row("envelope", tint: Theme.actionText, fill: Theme.accentSoft,
                    String(localized: "Tucano Pro"),
                    String(localized: "A gente hospeda o seu Tucano. Entre nele pelo link do e-mail de boas-vindas, no navegador, e abra Configurações › Pessoas › Conectar um celular. Aí é só ler o QR."))
                row("desktopcomputer", tint: Theme.text2, fill: Theme.sunk,
                    String(localized: "No seu computador ou servidor"),
                    String(localized: "Instale o Tucano e abra Configurações › Celular › Seu iPhone › Conectar meu iPhone. Num servidor, é em Configurações › Pessoas › Conectar um celular. Aí é só ler o QR."))
            }
            .padding(.top, 26)
            Spacer(minLength: 20)
            Link(destination: URL(string: "https://tucano.sh")!) {
                Label("Conhecer o Tucano em tucano.sh", systemImage: "arrow.up.right")
            }
            .buttonStyle(.soft)
        }
        .padding(.horizontal, 24).padding(.top, 14).padding(.bottom, 20)
        .background(Theme.bg.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationCornerRadius(34)
    }

    private func row(_ icon: String, tint: Color, fill: Color, _ title: String, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            IconTile(systemImage: icon, tint: tint, fill: fill, size: 44)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(size: 17, weight: .bold)).foregroundStyle(Theme.text)
                Text(text).font(.system(size: 15)).lineSpacing(2).foregroundStyle(Theme.text2).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// The banner when this phone's key was taken off (RootView, signed out): connect again (the
/// servers, with the QR code and the paste) or forget this Tucano on this phone.
struct AccessGoneBanner: View {
    let server: Server
    let reconnect: () -> Void
    @Environment(Servers.self) private var servers
    @State private var asking = false

    var body: some View {
        VStack(spacing: 8) {
            Label("O acesso a este Tucano não vale mais", systemImage: "key.slash")
                .font(.footnote.weight(.semibold)).foregroundStyle(Theme.danger)
            HStack(spacing: 8) {
                Button("Conectar de novo", action: reconnect).tint(Theme.actionText)
                Button("Esquecer", role: .destructive) { asking = true }
            }
            .font(.footnote.weight(.semibold))
            .buttonStyle(.bordered).controlSize(.small)
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .padding(.top, 4)
        .transition(.move(edge: .top).combined(with: .opacity))
        .confirmationDialog("Esquecer \(server.name) neste iPhone?", isPresented: $asking, titleVisibility: .visible) {
            Button("Esquecer", role: .destructive) {
                servers.forget(server)
                Task { await ServerWebView.forget(server) }
            }
        } message: {
            Text("O Tucano dele continua lá, com tudo.")
        }
    }
}
