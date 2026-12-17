import SwiftUI
import TucanoCore

struct DocumentReview: View {
    @Environment(Store.self) private var store
    let item: WaitingDocument
    @State private var asking = false
    @State private var note = ""
    @State private var busy = false
    @State private var reviewed: Int?
    @State private var versions: [History.Revision] = []
    @State private var expanded = false
    @State private var historyError = false
    @State private var attempt = 0
    private struct History: Decodable, Sendable {
        struct Revision: Decodable, Sendable {
            let n: Int
            let note: String
            let size: Int
            let at: Double
        }
        let versions: [Revision]
    }
    private func open(_ number: Int) {
        reviewed = number
        store.page = store.server.origin.appendingPathComponent("doc").appendingPathComponent(item.id)
            .appendingPathComponent(item.doc.name).appending(queryItems: [URLQueryItem(name: "v", value: String(number))])
    }
    private var author: String {
        let who = item.doc.updatedBy ?? ""
        if who.hasPrefix("agent:"), let a = store.agent(String(who.dropFirst(6))) { return a.name }
        if who.hasPrefix("person:") { return store.name(ofPerson: String(who.dropFirst(7))) }
        return String(localized: "Seu time")
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: "doc.text.fill").foregroundStyle(Theme.accent)
                Text(author).font(.subheadline.weight(.semibold))
                Spacer()
                Text("v\(item.doc.version)").font(.caption.monospacedDigit())
            }.foregroundStyle(Theme.text2)
            Text(item.doc.name).font(.display(20, .bold)).lineLimit(3)
            if let path = item.folderPath, !path.isEmpty {
                Text(path.joined(separator: " › ")).font(.footnote).foregroundStyle(Theme.text3)
            }
            if let summary = item.doc.summary, !summary.isEmpty { Text(summary).font(.callout).foregroundStyle(Theme.text2).lineLimit(4) }
            HStack {
                Button { open(item.doc.version) } label: { Label("Abrir documento", systemImage: "arrow.up.right.square") }
                Spacer()
                if item.doc.version > 1 { Button("Versões") { expanded.toggle() } }
            }.font(.subheadline.weight(.semibold))
            if expanded {
                VStack(alignment: .leading, spacing: 8) {
                    if historyError {
                        Button("Não consegui carregar as versões. Tentar novamente") { attempt += 1 }
                    } else if versions.isEmpty { ProgressView() }
                    ForEach(versions, id: \.n) { v in
                        Button { open(v.n) } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                Text("v\(v.n) · \(ByteCountFormatter.string(fromByteCount: Int64(v.size), countStyle: .file)) · \(When.ago(v.at))")
                                Text(v.note).foregroundStyle(Theme.text2).multilineTextAlignment(.leading)
                            }
                        }
                    }
                }.font(.footnote).task(id: [attempt, item.doc.version]) {
                    historyError = false
                    do {
                        let response = try await store.request("docHistory", ["id": .string(item.id)], as: History.self)
                        guard !Task.isCancelled else { return }
                        versions = response.versions.sorted { $0.n > $1.n }
                        historyError = versions.isEmpty
                    } catch { if !Task.isCancelled { historyError = true } }
                }
            }
            if let reviewed, reviewed != item.doc.version {
                Text("Confira a versão mais recente.").font(.footnote).foregroundStyle(Theme.danger)
            }
            if asking {
                TextField("O que precisa mudar?", text: $note, axis: .vertical).textFieldStyle(.roundedBorder)
            }
            HStack {
                Button(asking ? "Cancelar" : "Pedir ajustes") { asking.toggle() }.buttonStyle(.bordered)
                Spacer()
                Button(asking ? "Enviar" : "Aprovar") { decide() }.buttonStyle(.borderedProminent)
                    .disabled(asking && note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }.tint(Theme.ink).font(.subheadline.weight(.semibold))
        }
        .disabled(busy)
        .onChange(of: item.doc.version) {
            reviewed = -1
            versions = []
            asking = false
            note = ""
            store.problem = String(localized: "Chegou uma nova versão. Confira o documento antes de decidir.")
        }
    }
    private func decide() {
        guard !busy, let current = store.waitingDocuments.first(where: { $0.id == item.id }),
              current.doc.version == item.doc.version, reviewed == nil || reviewed == item.doc.version else {
            store.problem = String(localized: "Confira a versão mais recente."); return
        }
        busy = true
        Task {
            defer { busy = false }
            do {
                var params: [String: JSON] = ["id": .string(item.id), "version": .number(Double(item.doc.version)), "ok": .bool(!asking)]
                if asking { params["note"] = .string(note.trimmingCharacters(in: .whitespacesAndNewlines)) }
                try await store.request("docDecide", params)
                store.notice = asking ? String(localized: "Ajustes solicitados") : String(localized: "Documento aprovado")
                await store.reload()
            } catch { store.problem = error.localizedDescription }
        }
    }
}
