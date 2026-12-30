import SwiftUI
import TucanoCore
import UIKit

/// The team's wiki: what it knows, searchable, by kind. On its own, or inside the Time tab
/// (`embedded`: its own search field, and the add button lives by the tab's title).
struct WikiScreen: View {
    var embedded = false
    @Environment(Store.self) private var store
    @State private var index: WikiIndex?
    @State private var searchError: String?
    @State private var searched = ""
    @State private var attempt = 0
    @State private var hits: [WikiHit] = []
    @State private var query = ""
    @State private var failed = false

    var body: some View {
        if embedded {
            content
        } else {
            content
                .searchable(text: $query, prompt: "Buscar na wiki")
                .navigationTitle("Wiki")
                .toolbar { ToolbarItem(placement: .primaryAction) { WikiAddMenu { Image(systemName: "plus") }.accessibilityLabel("Adicionar à wiki") } }
        }
    }

    private var content: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                if embedded { searchField.padding(.bottom, 16) }
                if !query.isEmpty {
                    if searched != query {
                        ProgressView().frame(maxWidth: .infinity)
                    } else if let searchError {
                        Text(searchError).font(.callout).foregroundStyle(Theme.text2)
                        Button("Tentar novamente") { attempt += 1 }
                    } else if hits.isEmpty {
                        Text("Nada na wiki com isso.").font(.system(size: 15)).foregroundStyle(Theme.text3).frame(maxWidth: .infinity).padding(.top, 30)
                    } else {
                        rows(hits.map { (title: $0.title, line: $0.snippet) }, markdown: true)
                    }
                } else if let index {
                    if index.pending > 0 {
                        NavigationLink(value: Route.wikiChanges) {
                            HStack(spacing: 12) {
                                IconTile(systemImage: "tray.full", size: 36)
                                Text("\(index.pending) mudanças esperando sua aprovação").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.actionText)
                                    .multilineTextAlignment(.leading)
                                Spacer(minLength: 0)
                                Image(systemName: "chevron.right").font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.actionText)
                            }
                            .padding(14)
                            .background(Theme.accentSoft, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .padding(.bottom, 22)
                    }
                    ForEach(groups(index), id: \.0) { kind, pages in
                        VStack(alignment: .leading, spacing: 10) {
                            GroupLabel(text: kind.isEmpty ? String(localized: "Páginas") : kind)
                            rows(pages.map { (title: $0.title, line: $0.summary) }, markdown: false)
                        }
                        .padding(.bottom, 22)
                    }
                    if index.pages.isEmpty {
                        ContentUnavailableView("A wiki está vazia", systemImage: "books.vertical", description: Text("Conforme você conversa com o time, o que vale guardar vira página aqui."))
                            .padding(.top, 20)
                    }
                } else if failed {
                    ContentUnavailableView("Não consegui abrir a wiki", systemImage: "wifi.exclamationmark").padding(.top, 20)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 40)
                }
            }
            .padding(.horizontal, 20).padding(.top, embedded ? 8 : 12).padding(.bottom, 20)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.bg)
        .task(id: [query, String(attempt), String(store.wikiRevision)]) {
            searched = ""
            let term = query
            guard !term.isEmpty else { return }
            do {
                try await Task.sleep(nanoseconds: 250_000_000)
                let found = try await store.wikiSearch(term)
                guard !Task.isCancelled else { return }
                hits = found
                searchError = nil
            } catch {
                guard !Task.isCancelled else { return }
                searchError = String(localized: "Não consegui buscar na wiki.") + " " + error.localizedDescription
            }
            searched = term
        }
        .task(id: store.wikiRevision) { await load() }
        .refreshable { await load() }
    }

    private var searchField: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.text3)
            TextField("Buscar na wiki", text: $query).submitLabel(.search).autocorrectionDisabled()
            if !query.isEmpty {
                Button { query = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.text3).frame(width: 32, height: 32) }
                    .buttonStyle(.plain).accessibilityLabel("Limpar a busca")
            }
        }
        .font(.system(size: 16))
        .padding(.leading, 14).padding(.trailing, 6)
        .frame(minHeight: 44)
        .background(Theme.sunk, in: Capsule())
    }

    /// Pages in a soft card, one under the other: the title, a line of what it says.
    private func rows(_ pages: [(title: String, line: String)], markdown: Bool) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(pages.enumerated()), id: \.offset) { _, p in
                NavigationLink(value: Route.wiki(p.title)) {
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(p.title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text).multilineTextAlignment(.leading)
                            if !p.line.isEmpty {
                                Text(markdown ? ((try? AttributedString(markdown: p.line)) ?? AttributedString(p.line)) : AttributedString(p.line))
                                    .font(.system(size: 14)).foregroundStyle(Theme.text2).lineLimit(2).multilineTextAlignment(.leading)
                            }
                        }
                        Spacer(minLength: 0)
                        Image(systemName: "chevron.right").font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.text3)
                    }
                    .padding(.vertical, 12)
                    .frame(minHeight: 52)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 4)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private func load() async {
        do { index = try await store.wiki(); failed = false } catch { failed = index == nil }
    }

    private func groups(_ i: WikiIndex) -> [(String, [WikiPageInfo])] {
        Dictionary(grouping: i.pages, by: \.kind).map { ($0.key, $0.value.sorted { $0.title.localizedCompare($1.title) == .orderedAscending }) }.sorted { $0.0 < $1.0 }
    }
}

/// What to add to the wiki, and its other places: a note, a link or a file for the curator, the
/// changes waiting, the review, the sources, the wiki's model.
struct WikiAddMenu<Label: View>: View {
    @ViewBuilder var label: () -> Label
    @Environment(Store.self) private var store
    @State private var adding: WikiAddSheet.Kind?
    @State private var addingFile = false

    var body: some View {
        Menu {
            Section("Mandar pro curador") {
                Button("Nota", systemImage: "note.text") { adding = .note }
                Button("Link", systemImage: "link") { adding = .link }
                Button("Arquivo", systemImage: "doc") { addingFile = true }
            }
            NavigationLink(value: Route.wikiChanges) { SwiftUI.Label("Mudanças", systemImage: "tray.full") }
            NavigationLink(value: Route.wikiReview) { SwiftUI.Label("Revisão", systemImage: "sparkle.magnifyingglass") }
            NavigationLink(value: Route.wikiSources) { SwiftUI.Label("Fontes", systemImage: "quote.bubble") }
            NavigationLink(value: Route.wikiSchema) { SwiftUI.Label("Modelo da wiki", systemImage: "list.bullet.rectangle") }
        } label: { label() }
        .sheet(item: $adding) { WikiAddSheet(kind: $0) }
        .fileImporter(isPresented: $addingFile, allowedContentTypes: [.item]) { result in
            guard case .success(let url) = result else { return }
            Task {
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                guard let data = try? Data(contentsOf: url) else { return }
                do {
                    try await store.request("wikiAddFile", ["name": .string(url.lastPathComponent), "data": .string(data.base64EncodedString())])
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                } catch { store.problem = error.localizedDescription }
            }
        }
    }
}

/// A page, to read: its links go to their pages, and who cites it is at the end.
struct WikiPageScreen: View {
    let title: String
    @Environment(Store.self) private var store
    @State private var page: WikiPage?
    @State private var missing = false
    @State private var failed: String? // couldn't ask (no connection) or the server said no: not the same as a page that doesn't exist
    @State private var editing = false
    @State private var removing = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            if let page {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 6) {
                        if !page.kind.isEmpty { Pill(text: page.kind, color: Theme.accent) }
                        Text(page.title).font(.largeTitle.bold())
                        Text("Atualizada \(When.ago(page.updatedAt))").font(.caption).foregroundStyle(Theme.text3)
                    }
                    MarkdownView(text: page.body, size: 17)
                    if !page.backlinks.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Citada em").font(.headline)
                            FlowLinks(titles: page.backlinks)
                        }
                        .card()
                    }
                }
                .padding(20)
            } else if missing {
                ContentUnavailableView("Essa página ainda não existe", systemImage: "doc.questionmark", description: Text("Ela é citada, mas ninguém escreveu ainda."))
            } else if let failed {
                ContentUnavailableView {
                    SwiftUI.Label("Não consegui abrir", systemImage: "wifi.exclamationmark")
                } description: { Text(failed) } actions: {
                    Button("Tentar de novo") { Task { await load() } }.buttonStyle(.borderedProminent).tint(Theme.accent)
                }
            } else {
                ProgressView().padding(.top, 80)
            }
        }
        .background(Theme.bg)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let page {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        Button("Editar", systemImage: "pencil") { editing = true }
                        NavigationLink(value: Route.wikiHistory(page.title)) { Label("Histórico", systemImage: "clock.arrow.circlepath") }
                        Button("Apagar página", systemImage: "trash", role: .destructive) { removing = true }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
            }
        }
        .confirmationDialog("Apagar \(title)?", isPresented: $removing, titleVisibility: .visible) {
            Button("Apagar", role: .destructive) { Task { await store.perform("wikiRemove", ["title": .string(title)], failed: String(localized: "Não consegui apagar.")); store.wikiRevision += 1; dismiss() } }
        } message: { Text("Fica no histórico; dá pra voltar.") }
        .sheet(isPresented: $editing) { if let page { WikiEditor(page: page) { self.page = $0 } } }
        .task(id: "\(store.wikiRevision)\(store.phase == .live)") { await load() }
    }

    private func load() async {
        do {
            page = try await store.wikiPage(title)
            missing = false
            failed = nil
        } catch is DecodingError {
            missing = true // the server answered null: no page by that title
        } catch TucanoCore.Link.Failure.refused(let why) {
            if why == String(localized: "vazio", comment: "the server answered nothing") { missing = true } else if page == nil { failed = why }
        } catch {
            if page == nil { failed = String(localized: "Sem conexão com o seu Tucano.") }
        }
    }
}

struct FlowLinks: View {
    let titles: [String]
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(titles, id: \.self) { t in
                NavigationLink(value: Route.wiki(t)) { Label(t, systemImage: "link").font(.subheadline) }.tint(Theme.accent)
            }
        }
    }
}
