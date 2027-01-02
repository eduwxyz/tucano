import SwiftUI
import TucanoCore
import UIKit

/// What the curator wants to put in the wiki, waiting for a yes: swipe right to apply, left to discard.
struct WikiChangesScreen: View {
    @Environment(Store.self) private var store
    @State private var changes: [WikiChange]?
    @State private var failed: String?
    @State private var state = "pending"

    var body: some View {
        List {
            Picker("", selection: $state) {
                Text("Esperando").tag("pending"); Text("Aplicadas").tag("applied"); Text("Em conflito").tag("conflict")
            }
            .pickerStyle(.segmented).listRowBackground(Color.clear).listRowInsets(EdgeInsets())
            if state != "pending", let changes {
                ForEach(changes) { c in
                    NavigationLink(value: Route.wikiChange(c.id)) { WikiChangeRow(change: c) }
                        .listRowBackground(Theme.panel)
                        .swipeActions {
                            if state == "applied" {
                                Button("Desfazer", systemImage: "arrow.uturn.backward") { Task { await store.perform("wikiUndoChange", ["id": .string(c.id)], failed: String(localized: "Não consegui desfazer.")); await load() } }.tint(Theme.warn)
                            } else {
                                Button("Refazer", systemImage: "arrow.clockwise") {
                                    Task {
                                        do { try await store.request("wikiRedoChange", ["id": .string(c.id)]); await load() } catch { store.problem = error.localizedDescription }
                                    }
                                }.tint(Theme.accent)
                            }
                        }
                }
                if changes.isEmpty { Text("Nada aqui.").foregroundStyle(Theme.text3).listRowBackground(Color.clear) }
            } else if let changes {
                if changes.isEmpty {
                    ContentUnavailableView("Nada esperando", systemImage: "checkmark.seal", description: Text("Quando o curador quiser guardar algo novo na wiki, aparece aqui pra você aprovar.")).listRowBackground(Color.clear)
                } else {
                    Section {
                        ForEach(changes) { c in
                            NavigationLink(value: Route.wikiChange(c.id)) { WikiChangeRow(change: c) }
                                .listRowBackground(Theme.panel)
                                .swipeActions(edge: .leading) {
                                    Button("Aplicar", systemImage: "checkmark") { Task { await apply(c) } }.tint(Theme.good)
                                }
                                .swipeActions(edge: .trailing) {
                                    Button("Descartar", systemImage: "xmark", role: .destructive) { Task { await refuse(c) } }
                                }
                        }
                    } footer: {
                        Text("Arraste pra direita pra aplicar, pra esquerda pra descartar. Toque pra ver o que muda.")
                    }
                }
            } else if let failed {
                ContentUnavailableView("Não consegui abrir", systemImage: "wifi.exclamationmark", description: Text(failed)).listRowBackground(Color.clear)
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear)
            }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Mudanças na wiki")
        .onChange(of: state) { changes = nil; failed = nil; Task { await load() } }
        .task(id: store.wikiRevision) {
            await load()
            #if DEBUG
            if ProcessInfo.processInfo.environment["TUCANO_OPEN_FIRST"] != nil, let c = changes?.first { store.go(.wikiChange(c.id)) }
            #endif
        }
        .refreshable { await load() }
        .animation(.spring(duration: 0.3), value: changes)
    }

    /// A tab's list. Switching tabs fast starts loads that can end out of order: one that ends after
    /// its tab was left is dropped, so a tab never shows (and swipes) another tab's changes.
    private func load() async {
        let asked = state
        do {
            let list = try await store.wikiChanges(state: asked).sorted { $0.at > $1.at }
            guard asked == state else { return }
            changes = list
            failed = nil
        } catch {
            guard asked == state else { return }
            failed = error.localizedDescription
        }
    }

    private func apply(_ c: WikiChange) async {
        do {
            let done = try await store.applyWikiChange(c.id)
            if done.state == "conflict" { store.problem = String(localized: "A página mudou desde que o curador escreveu essa mudança. Abra pra ver.") } else {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                changes?.removeAll { $0.id == c.id }
            }
        } catch { store.problem = error.localizedDescription }
    }

    private func refuse(_ c: WikiChange) async {
        do { try await store.refuseWikiChange(c.id); changes?.removeAll { $0.id == c.id } } catch { store.problem = error.localizedDescription }
    }
}

struct WikiChangeRow: View {
    let change: WikiChange
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                ForEach(Array(Set(change.ops.map(\.op))).sorted(), id: \.self) { op in Pill(text: WikiChangeScreen.word(op), color: WikiChangeScreen.color(op)) }
                Spacer()
                Text(When.ago(change.at)).font(.caption).foregroundStyle(Theme.text3)
            }
            Text(change.pages.joined(separator: ", ")).font(.headline).lineLimit(2)
            if let r = change.reason, !r.isEmpty { Text(r).font(.subheadline).foregroundStyle(Theme.text2).lineLimit(3) }
            if let s = change.sourceTitle { Label(s, systemImage: "quote.bubble").font(.caption).foregroundStyle(Theme.text3).lineLimit(1) }
        }
        .padding(.vertical, 4)
    }
}

/// One change, in full: each page it writes, what it adds, what it swaps (before and after).
struct WikiChangeScreen: View {
    let id: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var change: WikiChange?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            if let c = change {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(c.by == "me" ? "Você" : "O curador").font(.caption.weight(.semibold)).foregroundStyle(Theme.text3)
                        if let r = c.reason, !r.isEmpty { Text(r).font(.body) }
                        if let s = c.sourceTitle { Label("De: \(s)", systemImage: "quote.bubble").font(.footnote).foregroundStyle(Theme.text2) }
                    }
                    ForEach(Array(c.ops.enumerated()), id: \.offset) { _, op in opView(op) }
                    if let error { Text(error).font(.callout).foregroundStyle(Theme.danger) }
                    if c.state == "conflict" {
                        Label("A página mudou desde que essa mudança foi escrita: ela não se aplica mais do jeito que está.", systemImage: "exclamationmark.triangle.fill").font(.callout).foregroundStyle(Theme.warn)
                    }
                }
                .padding(20)
            } else if let error {
                ContentUnavailableView("Não consegui abrir", systemImage: "doc.questionmark", description: Text(error))
            } else {
                ProgressView().padding(.top, 80)
            }
        }
        .background(Theme.bg)
        .navigationTitle(change?.pages.first ?? String(localized: "Mudança"))
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            if change?.state == "pending" {
                HStack(spacing: 12) {
                    Button { Task { await decide(false) } } label: { Text("Descartar").frame(maxWidth: .infinity) }.buttonStyle(.bordered).controlSize(.large)
                    Button { Task { await decide(true) } } label: { Text("Aplicar").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent).controlSize(.large)
                }
                .disabled(busy)
                .tint(Theme.accent)
                .padding(.horizontal, 20).padding(.vertical, 12)
                .background(.bar)
            }
        }
        .task {
            do { change = try await store.request("wikiChange", ["id": .string(id)], as: WikiChange.self) } catch { self.error = error.localizedDescription }
        }
    }

    @ViewBuilder private func opView(_ op: WikiOp) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Pill(text: Self.word(op.op), color: Self.color(op.op))
                Text(op.page).font(.headline)
            }
            switch op.op {
            case "replace":
                Text("Sai").font(.caption.weight(.semibold)).foregroundStyle(Theme.danger)
                Text(op.old ?? "").font(.callout).strikethrough(color: Theme.danger.opacity(0.6)).padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.danger.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                Text("Entra").font(.caption.weight(.semibold)).foregroundStyle(Theme.good)
                added(op.new ?? "")
            case "append":
                if let s = op.section { Text("Em ## \(s)").font(.caption.weight(.semibold)).foregroundStyle(Theme.text2) }
                added(op.text ?? "")
            default:
                if let k = op.kind, !k.isEmpty { Text("Nova página · \(k)").font(.caption.weight(.semibold)).foregroundStyle(Theme.text2) }
                added(op.text ?? "")
            }
        }
        .card()
    }

    private func added(_ text: String) -> some View {
        MarkdownView(text: text, size: 15).padding(10).frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.good.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    private func decide(_ apply: Bool) async {
        busy = true
        defer { busy = false }
        do {
            if apply {
                let done = try await store.applyWikiChange(id)
                change = done
                if done.state == "conflict" { return }
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else {
                try await store.refuseWikiChange(id)
            }
            store.wikiRevision += 1
            dismiss()
        } catch { self.error = error.localizedDescription }
    }

    static func word(_ op: String) -> String { ["create": String(localized: "nova página"), "append": String(localized: "acrescenta"), "replace": String(localized: "troca")][op] ?? op }
    static func color(_ op: String) -> Color { op == "replace" ? Theme.warn : op == "create" ? Theme.good : Theme.accent }
}

/// A page, to write: the whole Markdown. A save on an older copy is refused (someone changed it meanwhile).
struct WikiEditor: View {
    let page: WikiPage
    var saved: (WikiPage) -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var body_ = ""
    @State private var error: String?
    @State private var busy = false
    @State private var visit = 0

    var body: some View {
        NavigationStack {
            TextEditor(text: $body_)
                .font(.system(size: 16, design: .monospaced))
                .scrollContentBackground(.hidden)
                .padding(.horizontal, 12)
                .background(Theme.bg)
                .safeAreaInset(edge: .top) { if let error { Text(error).font(.footnote).foregroundStyle(Theme.danger).padding(8) } }
                .navigationTitle(page.title)
                .navigationBarTitleDisplayMode(.inline)
                .discardGuard(dirty: body_ != page.body, busy: busy)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        SavingButton("Salvar", busy: busy, disabled: body_ == page.body) { Task { await save() } }
                    }
                }
        }
        .tint(Theme.accent)
        .onAppear { body_ = page.body }
        // A notification can close this sheet while the page behind it keeps receiving updates.
        .onDisappear { visit += 1 }
    }

    private func save() async {
        let opened = visit
        busy = true
        defer { busy = false }
        do {
            let p = try await store.saveWikiPage(title: page.title, body: body_, kind: page.kind, expectedHash: page.hash)
            guard visit == opened else { return }
            saved(p)
            dismiss()
        } catch {
            guard visit == opened else { return }
            self.error = error.localizedDescription
        }
    }
}
