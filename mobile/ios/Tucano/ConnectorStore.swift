import SwiftUI
import TucanoCore
import UIKit

/// The connector store, as on the computer: Gmail, Agenda, Notion, Linear… found by name or by what
/// they do, and connected with a tap: the service's own sign-in opens here (in Safari, in the app).
/// The list comes from the Tucano (connectorCatalog), so it's always the one it can connect.
struct ConnectorStoreSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var catalog: Catalog?
    @State private var failed = false // an older Tucano, without the store
    @State private var offline: String? // the store wasn't reached: not the same as no store
    @State private var query = ""
    @State private var setup: CatalogItem? // asks something (or says something) first
    @State private var ownApp: CatalogItem? // needs the person's Google or Slack app first
    @State private var busy: String?
    @State private var error: String?
    @State private var info: String?
    @State private var signingIn: ConnectorSignIn?
    @State private var afterSetup: (item: CatalogItem, id: String?)? // added in the form: signs in once the form is gone
    @State private var byAddress = false

    var body: some View {
        NavigationStack {
            List {
                if let error { Section { Text(error).foregroundStyle(Theme.danger) }.listRowBackground(Theme.panel) }
                if let info { Section { Text(info).foregroundStyle(Theme.text2) }.listRowBackground(Theme.panel) }
                if let catalog {
                    ForEach(catalog.categories, id: \.id) { cat in
                        let items = found(catalog).filter { $0.category == cat.id }
                        if !items.isEmpty {
                            Section(cat.name) { ForEach(items) { row($0, added: catalog.added.contains($0.id)) } }
                                .listRowBackground(Theme.panel)
                        }
                    }
                    if found(catalog).isEmpty {
                        ContentUnavailableView.search(text: query).listRowBackground(Color.clear)
                    }
                    Section {
                        Button("Outro serviço, pelo endereço", systemImage: "link") { byAddress = true }
                    } footer: { Text("Um servidor MCP que não está na loja: o endereço dele e como entra.") }
                    .listRowBackground(Theme.panel)
                }
            }
            .overlay {
                if catalog == nil {
                    if let offline {
                        ContentUnavailableView {
                            Label("Não consegui abrir a loja", systemImage: "wifi.exclamationmark")
                        } description: {
                            Text(offline)
                        } actions: {
                            Button("Tentar de novo") { Task { await load() } }.buttonStyle(.borderedProminent)
                        }
                    } else if failed {
                        ContentUnavailableView {
                            Label("Sem loja neste Tucano", systemImage: "puzzlepiece.extension")
                        } description: {
                            Text("Ele é de uma versão anterior. Dá pra adicionar pelo endereço.")
                        } actions: {
                            Button("Adicionar pelo endereço") { byAddress = true }.buttonStyle(.borderedProminent)
                        }
                    } else { ProgressView() }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Buscar: Gmail, agenda, tarefas…"))
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle("Conectar um serviço").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("OK") { dismiss() } } }
            .task { await load() }
            // The sign-in's sheet waits for the form's to be gone: two at once, the second one is dropped.
            .sheet(item: $setup, onDismiss: {
                guard let done = afterSetup else { return }
                afterSetup = nil
                Task { await connected(done.item, done.id) }
            }) { item in CatalogSetupSheet(item: item) { id in afterSetup = (item, id); setup = nil } }
            .sheet(item: $ownApp) { item in
                OwnAppSheet(provider: item.app ?? "google") {
                    ownApp = nil
                    // Once that sheet is gone: the next one (the form or the sign-in) needs the screen.
                    Task { try? await Task.sleep(for: .milliseconds(700)); await connect(item, skipApp: true) }
                }
            }
            .sheet(item: $signingIn, onDismiss: { Task { await load() } }) { ConnectorSignInSheet(signIn: $0) }
            .sheet(isPresented: $byAddress) { AddConnectorSheet() }
        }
        .tint(Theme.accent)
    }

    private func row(_ item: CatalogItem, added: Bool) -> some View {
        // Added, but not signed in yet (the sign-in was left halfway): it says so, and a tap signs in.
        let mine = added ? store.connectors.first { $0.name == item.name } : nil
        let unsigned = mine?.status == "needs_auth"
        return Button { Task { if let mine, unsigned { await signIn(mine.id) } else { await connect(item) } } } label: {
            HStack(spacing: 12) {
                CatalogMark(name: item.name, category: item.category)
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.name).font(.body.weight(.medium)).foregroundStyle(Theme.text)
                    Text(item.about).font(.caption).foregroundStyle(Theme.text3).lineLimit(2)
                }
                Spacer(minLength: 6)
                if busy == item.id || (mine != nil && busy == mine?.id) { ProgressView() }
                else if unsigned { Text("Entrar").font(.caption.weight(.semibold)).foregroundStyle(Theme.warn) }
                else if added { Label("Conectado", systemImage: "checkmark.circle.fill").labelStyle(.iconOnly).foregroundStyle(Theme.good) }
                else { Text("Conectar").font(.caption.weight(.semibold)).foregroundStyle(Theme.actionText) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled((added && !unsigned) || busy != nil)
        .accessibilityHint(unsigned ? Text("Precisa entrar") : added ? Text("Já conectado") : Text(item.about))
    }

    private func found(_ c: Catalog) -> [CatalogItem] {
        let words = query.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).split(separator: " ").map(String.init)
        guard !words.isEmpty else { return c.entries }
        return c.entries.filter { e in
            let cat = c.categories.first { $0.id == e.category }?.name ?? ""
            let text = "\(e.name) \(e.about) \(cat)".folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
            return words.allSatisfy { text.contains($0) }
        }
    }

    private func load() async {
        offline = nil
        do {
            guard let r = try await store.request("connectorCatalog") else { failed = true; return }
            catalog = try r.decode(Catalog.self)
        } catch let r as Refusal where r.offline {
            if catalog == nil { offline = r.why }
        } catch { failed = true }
    }

    /// Straight in when nothing is asked; else the person's app first (Google, Slack), or the form.
    private func connect(_ item: CatalogItem, skipApp: Bool = false) async {
        error = nil
        info = nil
        if let provider = item.app, !skipApp {
            let has = (try? await store.request("ownApp", ["provider": .string(provider)]))
                .flatMap { if case .object(let o) = $0 { o["clientId"]?.plain } else { nil } }
            if has == nil { ownApp = item; return }
        }
        if !(item.fields ?? []).isEmpty || item.warning != nil || item.note != nil || item.runs != nil { setup = item; return }
        busy = item.id
        defer { busy = nil }
        do {
            let id = try await store.request("addCatalogConnector", ["id": .string(item.id)])?.plain
            await connected(item, id)
        } catch { self.error = error.localizedDescription }
    }

    /// Added: a service that signs in with its account opens its page here.
    private func connected(_ item: CatalogItem, _ id: String?) async {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        if item.auth == "oauth", let id, await signIn(id) { return }
        await load()
    }

    /// The service's page to sign in, here; on a Tucano on a computer it opens there instead.
    /// True when the page is up (it reloads the store when it closes).
    @discardableResult
    private func signIn(_ id: String) async -> Bool {
        error = nil
        info = nil
        busy = id
        defer { busy = nil }
        do {
            if let page = try await store.authorizeConnector(id) { signingIn = ConnectorSignIn(id: id, url: page); return true }
            info = ConnectorSignIn.noPage(store, id)
        } catch { self.error = String(localized: "Não consegui abrir a página pra entrar. \(error.localizedDescription)") }
        return false
    }
}

/// A service's mark: its initial, in a color of its kind.
struct CatalogMark: View {
    let name: String
    let category: String
    var body: some View {
        let color: Color = ["google": .blue, "dev": .indigo, "work": .orange, "business": .teal, "design": .pink, "research": .purple, "finance": .green][category] ?? Theme.accent
        Text(String(name.prefix(1)))
            .font(.system(size: 17, weight: .bold, design: .rounded)).foregroundStyle(color)
            .frame(width: 36, height: 36).background(color.opacity(0.13), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// What a service asks before connecting (the address of your own instance, a token, an account),
/// and what it warns about: as the computer's form.
struct CatalogSetupSheet: View {
    let item: CatalogItem
    let done: (String?) async -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var values: [String: String] = [:]
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section { Text(item.about).foregroundStyle(Theme.text2) }
                if let n = item.note {
                    Section { Text(n).font(.callout).foregroundStyle(Theme.text2) }
                }
                if let w = item.warning {
                    Section { Label { Text(w) } icon: { Image(systemName: "globe") }.font(.callout) } header: { Text("Seus dados passam por terceiros") }
                }
                if let runs = item.runs {
                    Section { Text(runs).font(.callout.monospaced()) } footer: { Text("Roda o servidor oficial do serviço no seu Tucano.") }
                }
                ForEach(item.fields ?? [], id: \.id) { f in
                    Section {
                        if f.secret == true { SecureField(f.placeholder, text: binding(f.id)).textInputAutocapitalization(.never).autocorrectionDisabled() }
                        else { TextField(f.placeholder, text: binding(f.id)).textInputAutocapitalization(.never).autocorrectionDisabled() }
                    } header: { Text(f.label) } footer: { if let h = f.hint { Text(h) } }
                }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(item.name).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(item.warning != nil ? String(localized: "Entendi, conectar") : String(localized: "Conectar")) { Task { await add() } }
                        .disabled(busy || (item.fields ?? []).contains { (values[$0.id] ?? "").trimmingCharacters(in: .whitespaces).isEmpty })
                        .fontWeight(.semibold)
                }
            }
        }
        .tint(Theme.accent)
    }

    private func binding(_ id: String) -> Binding<String> { Binding(get: { values[id] ?? "" }, set: { values[id] = $0 }) }

    private func add() async {
        busy = true
        defer { busy = false }
        do {
            let id = try await store.request("addCatalogConnector", ["id": .string(item.id), "values": .object(values.mapValues(JSON.string))])?.plain
            await done(id)
        } catch { self.error = error.localizedDescription }
    }
}

/// The person's own Google or Slack app, step by step (the Tucano's ownAppGuide): Google and Slack
/// sign in only apps registered with them. Made once, it serves all of that provider's connectors.
struct OwnAppSheet: View {
    let provider: String
    let saved: () -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var guide: OwnAppGuide?
    @State private var clientId = ""
    @State private var secret = ""
    @State private var busy = false
    @State private var error: String?
    @State private var page: URL?

    var body: some View {
        NavigationStack {
            Form {
                if let g = guide {
                    Section { Text(g.lead).font(.callout).foregroundStyle(Theme.text2) }
                    Section {
                        ForEach(Array(g.steps.enumerated()), id: \.offset) { i, st in
                            HStack(alignment: .firstTextBaseline, spacing: 10) {
                                Text("\(i + 1)").font(.caption.weight(.bold)).foregroundStyle(Theme.actionText).frame(width: 18)
                                VStack(alignment: .leading, spacing: 4) {
                                    if let link = st.link.flatMap(URL.init(string:)), let words = st.linkText {
                                        Button(words) { page = link }.font(.callout.weight(.semibold))
                                    }
                                    Text(st.text.trimmingCharacters(in: CharacterSet(charactersIn: ":, ")).firstCapitalized).font(.callout)
                                }
                            }
                        }
                    }
                    Section {
                        TextField(g.idPlaceholder, text: $clientId).textInputAutocapitalization(.never).autocorrectionDisabled()
                    } header: { Text(g.idLabel) }
                    Section {
                        SecureField(g.secretPlaceholder.isEmpty ? g.secretLabel : g.secretPlaceholder, text: $secret).textInputAutocapitalization(.never).autocorrectionDisabled()
                    } header: { Text(g.secretLabel) } footer: {
                        VStack(alignment: .leading, spacing: 8) { ForEach(g.notes, id: \.self) { Text($0) } }
                    }
                    if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
                }
            }
            .overlay { if guide == nil && error == nil { ProgressView() } }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(guide?.title ?? "").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Salvar e conectar") { Task { await save() } }
                        .disabled(busy || clientId.trimmingCharacters(in: .whitespaces).isEmpty || secret.trimmingCharacters(in: .whitespaces).isEmpty)
                        .fontWeight(.semibold)
                }
            }
            .sheet(item: $page) { SafariView(url: $0).ignoresSafeArea() }
            .task { await load() }
        }
        .tint(Theme.accent)
    }

    private func load() async {
        do {
            guard case .object(let o)? = try await store.request("ownAppGuide", ["provider": .string(provider)]) else { return }
            guide = try o["guide"]?.decode(OwnAppGuide.self)
            clientId = o["clientId"]?.plain ?? ""
        } catch { self.error = error.localizedDescription }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        do {
            try await store.request("setOwnApp", ["provider": .string(provider), "clientId": .string(clientId), "clientSecret": .string(secret)])
            saved()
        } catch { self.error = error.localizedDescription }
    }
}

struct Catalog: Decodable {
    struct Category: Decodable { let id: String; let name: String }
    let categories: [Category]
    let entries: [CatalogItem]
    let added: [String]
}

struct CatalogItem: Decodable, Identifiable, Hashable {
    struct Field: Decodable, Hashable { let id: String; let label: String; let placeholder: String; let hint: String?; let secret: Bool? }
    let id: String
    let name: String
    let category: String
    let about: String
    let auth: String
    let fields: [Field]?
    let app: String?
    let warning: String?
    let note: String?
    let runs: String?
}

struct OwnAppGuide: Decodable {
    struct Step: Decodable { let text: String; let link: String?; let linkText: String? }
    let title: String
    let lead: String
    let steps: [Step]
    let idLabel: String
    let idPlaceholder: String
    let secretLabel: String
    let secretPlaceholder: String
    let notes: [String]
}
