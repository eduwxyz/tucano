import SwiftUI
import TucanoCore
import UIKit
import UniformTypeIdentifiers

/// Giving the curator something to read: a note, a link, a file. It turns them into changes to approve.
struct WikiAddSheet: View {
    enum Kind: String, Identifiable { case note, link; var id: String { rawValue } }
    let kind: Kind
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var text = ""
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                if kind == .note {
                    TextField("Título (opcional)", text: $title)
                    TextField("O que vale guardar", text: $text, axis: .vertical).lineLimit(5...14)
                } else {
                    TextField("https://", text: $text).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                if let error { Text(error).foregroundStyle(Theme.danger) }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(kind == .note ? "Nota pra wiki" : "Link pra wiki").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Mandar") { Task { await send() } }.disabled(busy || text.trimmingCharacters(in: .whitespaces).isEmpty).fontWeight(.semibold)
                }
            }
        }
        .tint(Theme.accent)
        .presentationDetents([.medium, .large])
    }

    private func send() async {
        busy = true
        defer { busy = false }
        do {
            if kind == .note {
                var p: [String: JSON] = ["text": .string(text)]
                if !title.isEmpty { p["title"] = .string(title) }
                try await store.request("wikiAddNote", p)
            } else {
                try await store.request("wikiAddLink", ["url": .string(text.trimmingCharacters(in: .whitespaces))])
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            store.problem = nil
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

/// What the curator read: conversations, notes, links, files, and how many changes each became.
struct WikiSourcesScreen: View {
    @Environment(Store.self) private var store
    @State private var sources: [WikiSource]?
    @State private var reading: (title: String, text: String)?

    var body: some View {
        List {
            ForEach(sources ?? []) { s in
                Button { Task { await open(s) } } label: {
                    HStack(spacing: 12) {
                        Image(systemName: ["conversation": "bubble.left.and.bubble.right", "message": "text.bubble", "note": "note.text", "file": "doc", "link": "link"][s.kind ?? ""] ?? "doc")
                            .foregroundStyle(Theme.accent).frame(width: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.title ?? String(localized: "Fonte")).font(.subheadline.weight(.medium)).foregroundStyle(Theme.text).lineLimit(2)
                            Text(status(s)).font(.caption).foregroundStyle(s.status == "failed" ? Theme.danger : Theme.text3)
                        }
                    }
                }
                .swipeActions { Button("Ler de novo", systemImage: "arrow.clockwise") { Task { await store.perform("wikiIngestAgain", ["id": .string(s.id)], failed: String(localized: "Não consegui.")) } }.tint(Theme.accent) }
                .listRowBackground(Theme.panel)
            }
            if sources?.isEmpty == true { ContentUnavailableView("Nenhuma fonte ainda", systemImage: "tray").listRowBackground(Color.clear) }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .overlay { if sources == nil { ProgressView() } }
        .navigationTitle("Fontes")
        .task(id: "\(store.wikiRevision)\(store.phase == .live)") { guard store.phase == .live else { return }; sources = ((try? await store.request("wikiSources", as: [WikiSource].self)) ?? []).sorted { ($0.addedAt ?? 0) > ($1.addedAt ?? 0) } }
        .sheet(isPresented: Binding(get: { reading != nil }, set: { if !$0 { reading = nil } })) {
            NavigationStack {
                ScrollView { MarkdownView(text: reading?.text ?? "", size: 15).padding(20) }.background(Theme.bg)
                    .navigationTitle(reading?.title ?? "").navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fechar") { reading = nil } } }
            }
        }
    }

    private func status(_ s: WikiSource) -> String {
        switch s.status {
        case "reading": return String(localized: "Lendo…")
        case "failed": return s.error ?? String(localized: "Falhou")
        default: return [s.addedAt.map { When.ago($0) }, s.changes.map { $0 == 1 ? String(localized: "\($0) mudança") : String(localized: "\($0) mudanças") }].compactMap { $0 }.joined(separator: " · ")
        }
    }

    private func open(_ s: WikiSource) async {
        guard case .object(let o)? = try? await store.request("wikiSource", ["id": .string(s.id)]) else { return }
        reading = (s.title ?? "", o["text"]?.plain ?? "")
    }
}

/// The wiki's review: what it found broken, missing or not adding up, each with a fix to approve.
struct WikiReviewScreen: View {
    @Environment(Store.self) private var store
    @State private var review: WikiReview?

    var body: some View {
        List {
            Section {
                Button(review?.running == true ? "Revisando…" : "Revisar agora", systemImage: "sparkle.magnifyingglass") {
                    Task { await store.perform("wikiRunReview", failed: String(localized: "Não consegui começar a revisão.")); await load() }
                }
                .disabled(review?.running == true)
                if let at = review?.at { Text("Última revisão: \(When.ago(at))").font(.caption).foregroundStyle(Theme.text3) }
                if let e = review?.error { Text(e).font(.caption).foregroundStyle(Theme.danger) }
            }
            .listRowBackground(Theme.panel)
            Section(review?.findings?.isEmpty == false ? "O que achou" : "") {
                ForEach(review?.findings ?? []) { f in
                    VStack(alignment: .leading, spacing: 8) {
                        Pill(text: word(f.kind), color: Theme.warn)
                        MarkdownView(text: f.text ?? "", size: 15)
                        HStack {
                            Button("Ignorar") { Task { await store.perform("wikiDismissFinding", ["id": .string(f.id)], failed: String(localized: "Não consegui.")); await load() } }.buttonStyle(.bordered)
                            if let c = f.change {
                                NavigationLink(value: Route.wikiChange(c.id)) { Text("Ver o conserto") }.buttonStyle(.borderedProminent)
                            }
                        }
                        .controlSize(.small)
                    }
                    .padding(.vertical, 4)
                    .listRowBackground(Theme.panel)
                }
                if review?.findings?.isEmpty == true { Text("Nada pendente.").foregroundStyle(Theme.text3).listRowBackground(Color.clear) }
            }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .tint(Theme.accent)
        .navigationTitle("Revisão da wiki")
        .task(id: "\(store.wikiRevision)\(store.phase == .live)") { if store.phase == .live { await load() } }
        .refreshable { await load() }
    }

    private func load() async { review = try? await store.request("wikiReview", as: WikiReview.self) }

    private func word(_ k: String?) -> String {
        ["broken": String(localized: "link quebrado"), "missing": String(localized: "página faltando"), "orphan": String(localized: "página solta"), "contradiction": String(localized: "contradição"), "stale": String(localized: "desatualizada"), "duplicate": String(localized: "repetida"), "link": String(localized: "falta um link"), "log": String(localized: "parece um registro")][k ?? ""] ?? (k ?? "")
    }
}

/// The wiki's model: the rules the curator follows (what each kind of page has, how it's named).
struct WikiSchemaScreen: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var original: String? // nil until it loaded: an editor over nothing would save nothing over the model
    @State private var failed: String?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        Group {
            if original != nil {
                TextEditor(text: $text).font(.system(size: 15, design: .monospaced)).scrollContentBackground(.hidden).padding(.horizontal, 12)
                    .safeAreaInset(edge: .top) { if let error { Text(error).font(.footnote).foregroundStyle(Theme.danger).padding(8) } }
            } else if let failed {
                ContentUnavailableView {
                    Label("Não consegui abrir", systemImage: "wifi.exclamationmark")
                } description: { Text(failed) } actions: {
                    Button("Tentar de novo") { Task { await load() } }.buttonStyle(.borderedProminent)
                }
            } else {
                ProgressView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.bg)
        .tint(Theme.accent)
        .navigationTitle("Modelo da wiki").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let original {
                ToolbarItem(placement: .confirmationAction) {
                    SavingButton("Salvar", busy: busy, disabled: text == original) { Task { await save() } }
                }
            }
        }
        .task { await load() }
    }

    private func load() async {
        failed = nil
        do {
            let t = try await store.request("wikiSchema")?.plain ?? ""
            original = t
            text = t
        } catch { failed = error.localizedDescription }
    }

    /// Back to the wiki once the server kept it; a refusal or no connection shows here, with the text still there.
    private func save() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            try await store.request("wikiSaveSchema", ["text": .string(text)])
            original = text
            dismiss()
        } catch { self.error = String(localized: "Não consegui salvar. \(error.localizedDescription)") }
    }
}

/// A page's history: who changed it when, and going back to a version.
struct WikiHistoryScreen: View {
    let title: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var versions: [WikiVersion] = []
    @State private var open: WikiVersion?

    var body: some View {
        List(versions) { v in
            Button { open = v } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(["create": String(localized: "Criada"), "edit": String(localized: "Editada"), "delete": String(localized: "Apagada")][v.action ?? ""] ?? String(localized: "Mudou")) \(When.ago(v.at))").font(.subheadline.weight(.medium)).foregroundStyle(Theme.text)
                    Text(by(v.by) + (v.reason.map { " · \($0)" } ?? "")).font(.caption).foregroundStyle(Theme.text3).lineLimit(2)
                }
            }
            .listRowBackground(Theme.panel)
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Histórico")
        .task { versions = ((try? await store.request("wikiHistory", ["title": .string(title)], as: [WikiVersion].self)) ?? []).sorted { $0.at > $1.at } }
        .sheet(item: $open) { v in
            WikiVersionSheet(version: v) {
                store.wikiRevision += 1
                open = nil
                dismiss()
            }
        }
    }

    private func by(_ who: String?) -> String {
        switch who { case "me": String(localized: "Você"); case "outside": String(localized: "Em outro app"); case "auto": String(localized: "O curador"); case let id?: store.agent(id)?.name ?? String(localized: "Um agente"); default: "" }
    }
}

/// One version of a page, to read and go back to. A refusal shows here: the app's alert can't come over a sheet.
struct WikiVersionSheet: View {
    let version: WikiVersion
    let restored: () -> Void
    @Environment(Store.self) private var store
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            ScrollView { MarkdownView(text: version.after ?? String(localized: "(apagada)"), size: 15).padding(20) }.background(Theme.bg)
                .safeAreaInset(edge: .top) { if let error { Text(error).font(.footnote).foregroundStyle(Theme.danger).padding(8).frame(maxWidth: .infinity).background(Theme.bg) } }
                .navigationTitle(When.ago(version.at)).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    if version.after != nil {
                        ToolbarItem(placement: .confirmationAction) {
                            SavingButton("Voltar a esta", busy: busy) { Task { await restore() } }
                        }
                    }
                }
                .interactiveDismissDisabled(busy)
        }
        .tint(Theme.accent)
    }

    private func restore() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            try await store.request("wikiRestore", ["id": .number(Double(version.id))])
            restored()
        } catch { self.error = String(localized: "Não consegui voltar a esta versão. \(error.localizedDescription)") }
    }
}
