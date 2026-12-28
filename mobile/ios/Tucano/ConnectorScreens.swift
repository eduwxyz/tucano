import SafariServices
import SwiftUI
import TucanoCore
import UIKit

/// The connectors: what each can reach, and whether it's on.
struct ConnectorsScreen: View {
    @Environment(Store.self) private var store
    @State private var adding = false
    @State private var importing = false
    @State private var shopping = false

    var body: some View {
        List {
            ForEach(store.connectors.sorted { $0.name.localizedCompare($1.name) == .orderedAscending }) { c in
                NavigationLink(value: Route.connector(c.id)) {
                    HStack(spacing: 12) {
                        Image(systemName: "puzzlepiece.extension.fill").font(.system(size: 17)).foregroundStyle(ConnectorScreen.color(c.status))
                            .frame(width: 36, height: 36).background(ConnectorScreen.color(c.status).opacity(0.12), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(c.name).font(.body.weight(.medium))
                            Text(c.tools.isEmpty ? ConnectorScreen.word(c.status) : String(localized: "\(ConnectorScreen.word(c.status)) · \(c.tools.filter(\.enabled).count) ferramentas")).font(.caption).foregroundStyle(Theme.text3)
                        }
                        Spacer()
                        let fresh = c.tools.filter(\.isNew).count
                        if fresh > 0 { Pill(text: String(localized: "\(fresh) novas"), color: Theme.accent) }
                    }
                }
                .listRowBackground(Theme.panel)
            }
            if store.connectors.isEmpty {
                ContentUnavailableView {
                    Label("Nenhum conector", systemImage: "puzzlepiece.extension")
                } description: {
                    Text("Conectores dão ao time acesso a outros serviços: Gmail, Agenda, Notion, GitHub…")
                } actions: {
                    Button("Conectar um serviço") { shopping = true }.buttonStyle(.borderedProminent)
                }
                .listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Conectores")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button("Conectar um serviço", systemImage: "square.grid.2x2") { shopping = true }
                    Button("Pelo endereço", systemImage: "link") { adding = true }
                    Button("Trazer do Claude Code ou Codex", systemImage: "square.and.arrow.down") { importing = true }
                } label: { Image(systemName: "plus") } primaryAction: { shopping = true }
                .accessibilityLabel("Conectar um serviço")
            }
        }
        .sheet(isPresented: $adding) { AddConnectorSheet() }
        .sheet(isPresented: $shopping) { ConnectorStoreSheet() }
        .sheet(isPresented: $importing) { HarnessMcpsSheet() }
    }
}

/// One connector: its state, signing in again, its token, its tools (on or off, which ones are risky).
struct ConnectorScreen: View {
    let id: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var token = ""
    @State private var signingIn: ConnectorSignIn?
    @State private var removing = false
    @State private var error: String?
    @State private var info: String?
    @State private var authorizingNow = false

    var body: some View {
        if let c = store.connectors.first(where: { $0.id == id }) {
            List {
                Section {
                    HStack(spacing: 10) {
                        Circle().fill(Self.color(c.status)).frame(width: 10, height: 10)
                        Text(Self.word(c.status)).font(.headline)
                        Spacer()
                        Text(c.kind == "stdio" ? "comando" : "remoto").font(.caption).foregroundStyle(Theme.text3)
                    }
                    if let addr = c.url ?? c.command { Text(addr).font(.caption.monospaced()).foregroundStyle(Theme.text2).textSelection(.enabled) }
                    if let e = c.error { Text(e).font(.callout).foregroundStyle(Theme.danger) }
                    if c.status == "error" || c.status == "needs_auth" {
                        Text(c.auth == "oauth" ? "Entre novamente para renovar o acesso. Depois, reconecte o serviço." : c.auth == "token" ? "Confira o token e reconecte o serviço." : "Confira o endereço ou comando antes de reconectar.")
                            .font(.footnote).foregroundStyle(Theme.text2)
                    }
                    if c.auth == "oauth" {
                        Button(c.status == "needs_auth" ? "Entrar" : "Entrar de novo", systemImage: "person.badge.key") { Task { await authorize(c) } }
                            .disabled(authorizingNow)
                        if let info { Text(info).font(.callout).foregroundStyle(Theme.text2) }
                    }
                    Button("Reconectar", systemImage: "arrow.clockwise") { Task { await store.perform("reconnectConnector", ["id": .string(c.id)], failed: String(localized: "Não consegui reconectar.")) } }
                }
                .listRowBackground(Theme.panel)
                if c.auth == "token" {
                    Section {
                        SecureField("Novo token", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button("Trocar token") {
                            Task {
                                do { try await store.setConnectorToken(c.id, token); token = ""; UINotificationFeedbackGenerator().notificationOccurred(.success) } catch { self.error = error.localizedDescription }
                            }
                        }
                        .disabled(token.isEmpty)
                    } header: { Text("Token") } footer: { Text("O token fica guardado no seu Tucano; o app não mostra o atual.") }
                    .listRowBackground(Theme.panel)
                }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) }.listRowBackground(Theme.panel) }
                if let views = c.views {
                    Section {
                        Toggle("Telas interativas", isOn: Binding(get: { views.on }, set: { on in Task { await store.setConnectorViews(c.id, on) } }))
                    } footer: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Mostra os resultados deste conector como páginas embaixo da resposta, quando ele tem uma. Desligado, as respostas são só texto.")
                            if !views.domains.isEmpty { Text("Pode carregar de: \(views.domains.joined(separator: ", ")).") }
                        }
                    }
                    .listRowBackground(Theme.panel)
                }
                if !c.tools.isEmpty {
                    Section {
                        ForEach(c.tools) { t in toolRow(c, t) }
                    } header: { Text("Ferramentas") } footer: {
                        Text("Desligada, nenhum agente usa. Arriscada: pede pra você segurar o botão pra aprovar, toda vez.")
                    }
                    .listRowBackground(Theme.panel)
                }
                Section { Button("Remover conector", role: .destructive) { removing = true } }.listRowBackground(Theme.panel)
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(c.name)
            .navigationBarTitleDisplayMode(.inline)
            .tint(Theme.accent)
            .sheet(item: $signingIn) { ConnectorSignInSheet(signIn: $0) }
            .confirmationDialog("Remover \(c.name)?", isPresented: $removing, titleVisibility: .visible) {
                Button("Remover", role: .destructive) { Task { await store.perform("removeConnector", ["id": .string(c.id)], failed: String(localized: "Não consegui remover.")); dismiss() } }
            } message: { Text("Os agentes perdem o acesso ao que ele alcança.") }
        }
    }

    private func toolRow(_ c: Connector, _ t: ConnectorTool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Toggle(isOn: Binding(get: { t.enabled }, set: { on in Task { await store.updateTool(c.id, t.name, ["enabled": .bool(on)]) } })) {
                HStack(spacing: 6) {
                    Text(t.name).font(.subheadline.weight(.medium).monospaced())
                    if t.isNew { Pill(text: String(localized: "nova"), color: Theme.accent) }
                }
            }
            if !t.description.isEmpty { Text(t.description).font(.caption).foregroundStyle(Theme.text3).lineLimit(3) }
            HStack {
                Pill(text: ["read": String(localized: "lê"), "write": String(localized: "escreve"), "sensitive": String(localized: "sensível")][t.cls] ?? t.cls, color: t.cls == "read" ? Theme.good : t.cls == "sensitive" ? Theme.danger : Theme.warn)
                Spacer()
                if t.cls != "read" {
                    Button(t.highRisk ? "Arriscada" : "Marcar arriscada", systemImage: t.highRisk ? "exclamationmark.shield.fill" : "shield") {
                        Task { await store.updateTool(c.id, t.name, ["highRisk": .bool(!t.highRisk)]) }
                    }
                    .font(.caption.weight(.semibold)).buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.mini)
                    .tint(t.highRisk ? Theme.danger : Theme.text3)
                }
            }
        }
        .padding(.vertical, 4)
    }

    private func authorize(_ c: Connector) async {
        authorizingNow = true
        defer { authorizingNow = false }
        error = nil
        info = nil
        do {
            if let url = try await store.authorizeConnector(c.id) { signingIn = ConnectorSignIn(id: c.id, url: url) }
            else { info = ConnectorSignIn.noPage(store, c.id) }
        } catch { self.error = error.localizedDescription }
    }

    static func word(_ s: String) -> String {
        ["connected": String(localized: "Conectado"), "connecting": String(localized: "Conectando…"), "needs_auth": String(localized: "Precisa entrar"), "error": String(localized: "Com erro"), "disconnected": String(localized: "Desconectado")][s] ?? s
    }
    static func color(_ s: String) -> Color { s == "connected" ? Theme.good : s == "error" ? Theme.danger : Theme.warn }
}

/// A new connector: an address (or a command on the server), and how it signs in.
struct AddConnectorSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var kind = "remote"
    @State private var url = ""
    @State private var command = ""
    @State private var auth = "none"
    @State private var token = ""
    @State private var error: String?
    @State private var info: String?
    @State private var busy = false
    @State private var added: String? // already on the server: a retry only signs in, it doesn't add a second one
    @State private var signingIn: ConnectorSignIn?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Nome (ex.: Linear)", text: $name)
                    Picker("Tipo", selection: $kind) { Text("Endereço (remoto)").tag("remote"); Text("Comando no servidor").tag("stdio") }
                }
                .disabled(added != nil)
                if kind == "remote" {
                    Section {
                        TextField("https://mcp.exemplo.com/mcp", text: $url).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Picker("Login", selection: $auth) { Text("Nenhum").tag("none"); Text("Token").tag("token"); Text("Entrar com a conta (OAuth)").tag("oauth") }
                        if auth == "token" { SecureField("Token", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled() }
                    } header: { Text("Endereço") } footer: {
                        if auth == "oauth" { Text("Depois de adicionar, abre a página do serviço pra você entrar.") }
                    }
                    .disabled(added != nil)
                } else {
                    Section {
                        TextField("npx -y @exemplo/mcp", text: $command).font(.callout.monospaced()).textInputAutocapitalization(.never).autocorrectionDisabled()
                    } header: { Text("Comando") } footer: { Text("Roda no seu servidor. Variáveis com segredos se ajustam no Tucano completo.") }
                }
                if let info { Section { Text(info).foregroundStyle(Theme.text2) } }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle("Novo conector").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if added == nil {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() }.disabled(busy) }
                    ToolbarItem(placement: .confirmationAction) { SavingButton("Adicionar", busy: busy, disabled: !canAdd) { Task { await add() } } }
                } else {
                    // Added; the sign-in failed or happens elsewhere: try it again, or leave it for later.
                    ToolbarItem(placement: .cancellationAction) { Button("Fechar") { dismiss() }.disabled(busy) }
                    if info == nil { ToolbarItem(placement: .confirmationAction) { SavingButton("Entrar", busy: busy) { Task { await add() } } } }
                }
            }
            .interactiveDismissDisabled(busy)
            .sheet(item: $signingIn, onDismiss: { dismiss() }) { ConnectorSignInSheet(signIn: $0) }
        }
        .tint(Theme.accent)
    }

    private var canAdd: Bool {
        !name.trimmingCharacters(in: .whitespaces).isEmpty && (kind == "remote" ? URL(string: url)?.scheme?.hasPrefix("http") == true && (auth != "token" || !token.isEmpty) : !command.trimmingCharacters(in: .whitespaces).isEmpty)
    }

    private func add() async {
        busy = true
        defer { busy = false }
        var input: [String: JSON] = ["name": .string(name.trimmingCharacters(in: .whitespaces)), "kind": .string(kind)]
        if kind == "remote" {
            input["url"] = .string(url.trimmingCharacters(in: .whitespaces))
            input["auth"] = .string(auth)
            if auth == "token" { input["token"] = .string(token) }
        } else {
            let parts = command.split(separator: " ").map(String.init)
            input["command"] = .string(parts.first ?? "")
            input["args"] = .array(parts.dropFirst().map(JSON.string))
        }
        error = nil
        do {
            if added == nil {
                added = try await store.addConnector(input) ?? ""
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            }
            guard auth == "oauth", kind == "remote", let id = added, !id.isEmpty else { dismiss(); return }
            if let page = try await store.authorizeConnector(id) { signingIn = ConnectorSignIn(id: id, url: page) }
            else if let words = ConnectorSignIn.noPage(store, id) { info = words }
            else { dismiss() }
        } catch {
            self.error = added == nil ? error.localizedDescription : String(localized: "O conector foi adicionado, mas não consegui abrir a página pra entrar. \(error.localizedDescription)")
        }
    }
}

/// A connector to sign in, and the service's page for it.
struct ConnectorSignIn: Identifiable {
    let id: String // the connector's
    let url: URL

    /// What to say when authorizeConnector brought no page: a Tucano on a computer opens it there,
    /// in that computer's browser; a connector that renewed its sign-in needs nothing. Nil: it's on.
    @MainActor static func noPage(_ store: Store, _ id: String) -> String? {
        let c = store.connectors.first { $0.id == id }
        if c?.status == "connected" { return nil }
        if c?.status == "error", let e = c?.error, !e.isEmpty { return e }
        return String(localized: "A página pra entrar abriu no computador onde o Tucano está. Entre por lá: o conector liga sozinho.")
    }
}

/// Signing a connector in from the phone (as the web page's OAuthDialog). On a server with its https
/// address, the service sends the person back to the server, and this closes once the connector is on.
/// Otherwise the service ends on the server's own 127.0.0.1, which the phone can't open: that address
/// is copied from Safari and pasted here (finishConnectorAuth).
struct ConnectorSignInSheet: View {
    let signIn: ConnectorSignIn
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var page = false
    @State private var pasted = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        let c = store.connectors.first { $0.id == signIn.id }
        NavigationStack {
            Form {
                Section {
                    Text("1. Abra a página de autorização e permita o acesso.")
                    Button("Abrir a página de autorização", systemImage: "safari") {
                        // Safari itself when the address has to be copied: its bar shows it whole.
                        if automatic { page = true } else { openURL(signIn.url) }
                    }
                }
                if automatic {
                    Section { Text("2. Depois de permitir, volte pra cá: o Tucano conecta sozinho e esta tela fecha.") }
                } else {
                    Section {
                        TextField("http://127.0.0.1:…/oauth/callback?code=…", text: $pasted, axis: .vertical)
                            .font(.callout.monospaced()).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                        PasteButton(payloadType: String.self) { strings in
                            Task { @MainActor in pasted = strings.first ?? pasted }
                        }
                    } header: { Text("2. Cole aqui o endereço em que ela terminou") } footer: {
                        Text("Depois de permitir, o Safari vai pra um endereço que começa com http://127.0.0.1 e diz que não consegue abrir a página. É normal: o Tucano está no servidor. Toque na barra de endereço, copie o endereço inteiro e cole aqui.")
                    }
                }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(String(localized: "Conectar \(c?.name ?? String(localized: "o conector"))")).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() }.disabled(busy) }
                if !automatic {
                    ToolbarItem(placement: .confirmationAction) {
                        SavingButton("Concluir", busy: busy, disabled: pasted.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) { Task { await finish() } }
                    }
                }
            }
            .interactiveDismissDisabled(busy)
            .sheet(isPresented: $page) { SafariView(url: signIn.url).ignoresSafeArea() }
        }
        .tint(Theme.accent)
        // Connected some other way (the server got the answer itself): nothing left to paste.
        .onChange(of: c?.status) { if $1 == "connected" { UINotificationFeedbackGenerator().notificationOccurred(.success); page = false; dismiss() } }
    }

    /// The service sends the person back to the server itself: its https address, not 127.0.0.1.
    private var automatic: Bool {
        guard let redirect = URLComponents(url: signIn.url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "redirect_uri" })?.value,
              let host = URL(string: redirect)?.host else { return false }
        return !["127.0.0.1", "localhost", "::1", "[::1]"].contains(host)
    }

    private func finish() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            if try await store.request("finishConnectorAuth", ["url": .string(pasted.trimmingCharacters(in: .whitespacesAndNewlines))]) == .bool(true) {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                dismiss()
            } else {
                error = String(localized: "Esse pedido de autorização expirou. Feche e toque em Entrar de novo.")
            }
        } catch { self.error = error.localizedDescription }
    }
}

/// A web page inside the app, with Safari's own sign-in (its cookies, its passwords).
struct SafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController {
        let s = SFSafariViewController(url: url)
        s.preferredControlTintColor = UIColor(Theme.accent)
        return s
    }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}
