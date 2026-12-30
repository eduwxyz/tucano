import SwiftUI
import TucanoCore
import UIKit

/// An agent's computer: on or off, starting again, erasing it; the sites and apps it runs, to open or stop.
struct ComputerCard: View {
    let agent: Agent
    @Environment(Store.self) private var store
    @State private var erasing = false

    var body: some View {
        let info = store.computers[agent.id]
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("Computador", systemImage: "desktopcomputer").font(.headline)
                Spacer()
                Pill(text: word(info?.state), color: info?.state == "running" ? Theme.good : info?.state == "error" ? Theme.danger : Theme.text3)
            }
            if let d = info?.detail, !d.isEmpty { Text(d).font(.caption).foregroundStyle(Theme.text3) }
            let services = info?.services ?? []
            if !services.isEmpty {
                VStack(spacing: 8) {
                    ForEach(services, id: \.name) { s in
                        HStack(spacing: 10) {
                            Circle().fill(s.running == false ? Theme.text3 : Theme.good).frame(width: 8, height: 8)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(s.name).font(.subheadline.weight(.medium))
                                Text("porta \(s.port)").font(.caption).foregroundStyle(Theme.text3)
                            }
                            Spacer()
                            if s.running != false {
                                Button("Abrir") {
                                    let url = URL(string: s.url ?? "http://127.0.0.1:\(s.port)/")!
                                    store.page = store.reachable(url)
                                }
                                .buttonStyle(.borderedProminent).buttonBorderShape(.capsule).controlSize(.small)
                                Button("Parar") { Task { await store.perform("stopService", ["agentId": .string(agent.id), "name": .string(s.name)], failed: String(localized: "Não consegui parar.")) } }
                                    .buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
                            }
                        }
                    }
                }
            }
            HStack(spacing: 8) {
                if info?.state != "running" { action(String(localized: "Ligar"), "start", "power") }
                action(String(localized: "Reiniciar"), "restart", "arrow.clockwise")
                if agent.computerKind != "mac" {
                    Button("Apagar", systemImage: "trash", role: .destructive) { erasing = true }.buttonStyle(.bordered).controlSize(.small)
                }
            }
        }
        .card()
        .tint(Theme.accent)
        .confirmationDialog("Apagar o computador de \(agent.name)?", isPresented: $erasing, titleVisibility: .visible) {
            Button("Apagar", role: .destructive) { Task { await store.perform("computerAction", ["agentId": .string(agent.id), "action": .string("erase")], failed: String(localized: "Não consegui apagar.")) } }
        } message: { Text("Tudo o que está nele some; ele começa do zero na próxima vez.") }
    }

    private func action(_ title: String, _ id: String, _ icon: String) -> some View {
        Button(title, systemImage: icon) { Task { await store.perform("computerAction", ["agentId": .string(agent.id), "action": .string(id)], failed: String(localized: "Não consegui.")) } }
            .buttonStyle(.bordered).controlSize(.small)
    }

    private func word(_ s: String?) -> String {
        ["running": String(localized: "ligado"), "starting": String(localized: "ligando"), "stopped": String(localized: "desligado"), "error": String(localized: "com erro"), "off": String(localized: "desligado"), "no_docker": String(localized: "sem Docker")][s ?? ""] ?? (s ?? String(localized: "desligado"))
    }
}

/// An agent's browser: what it's looking at now, live; taking it over.
struct BrowserCard: View {
    let agent: Agent
    @Environment(Store.self) private var store
    @State private var driving = false

    var body: some View {
        if let b = store.browsers[agent.id] {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Label("Navegador", systemImage: "safari").font(.headline)
                    Spacer()
                    if b.shown == true { Pill(text: String(localized: "com você"), color: Theme.accent) }
                }
                if let img = BrowserScreen.image(b.frame) {
                    Image(uiImage: img).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Theme.border))
                        .onTapGesture { driving = true }
                }
                Text(b.doing.map { [$0.label, $0.detail].compactMap { $0 }.joined(separator: " ") } ?? b.title ?? b.url ?? "").font(.caption).foregroundStyle(Theme.text2).lineLimit(2)
                Button("Assumir o navegador", systemImage: "hand.point.up.left") { driving = true }.buttonStyle(.bordered).controlSize(.small)
            }
            .card()
            .tint(Theme.accent)
            .fullScreenCover(isPresented: $driving) { BrowserScreen(agent: agent) }
        }
    }
}

/// Driving the agent's browser from its picture: tap where to click, drag what slides, type, scroll; give it back.
struct BrowserScreen: View {
    let agent: Agent
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var error: String? // shown here: the app's alert can't come over this screen
    @State private var clearing = false
    @State private var dragging = false
    @State private var latest: [String: JSON]? // where the finger is, while the move before it is still on its way
    @State private var sending: Task<Void, Never>?

    var body: some View {
        let b = store.browsers[agent.id]
        NavigationStack {
            VStack(spacing: 12) {
                if let img = Self.image(b?.frame) {
                    GeometryReader { g in
                        let fit = Self.fit(img.size, in: g.size)
                        Image(uiImage: img).resizable().scaledToFit().frame(width: g.size.width, height: g.size.height)
                            .contentShape(Rectangle())
                            // A finger that stays is a tap; one that travels presses where it landed and drags.
                            .gesture(DragGesture(minimumDistance: 0)
                                .onChanged { g in
                                    guard fit.contains(g.startLocation) else { return }
                                    if !dragging {
                                        guard hypot(g.translation.width, g.translation.height) > 8 else { return }
                                        dragging = true
                                        inOrder(Self.spot("down", g.startLocation, in: fit, at: g.time))
                                    }
                                    move(Self.spot("move", g.location, in: fit, at: g.time))
                                }
                                .onEnded { g in
                                    guard fit.contains(g.startLocation) else { return }
                                    if dragging {
                                        dragging = false
                                        latest = nil
                                        inOrder(Self.spot("up", g.location, in: fit, at: g.time))
                                    } else {
                                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                                        inOrder(Self.spot("click", g.location, in: fit, at: g.time))
                                    }
                                })
                    }
                } else {
                    ContentUnavailableView("Sem imagem da página ainda", systemImage: "safari")
                }
                Text(b?.title ?? b?.url ?? "").font(.caption).foregroundStyle(Theme.text3).lineLimit(1)
                if let error {
                    Label(error, systemImage: "exclamationmark.triangle.fill").font(.caption).foregroundStyle(Theme.danger)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                HStack(spacing: 8) {
                    TextField("Digitar na página", text: $text).textFieldStyle(.roundedBorder).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .onSubmit { send() }
                    Button("Enviar", systemImage: "return") { send() }.labelStyle(.iconOnly).buttonStyle(.borderedProminent)
                }
                HStack {
                    Button("Subir", systemImage: "arrow.up") { input(["kind": .string("scroll"), "dy": .number(-500)]) }
                    Button("Descer", systemImage: "arrow.down") { input(["kind": .string("scroll"), "dy": .number(500)]) }
                    Button("Tab", systemImage: "arrow.right.to.line") { input(["kind": .string("key"), "key": .string("Tab")]) }
                    Spacer()
                    Menu {
                        Button("Apagar logins e histórico", systemImage: "trash", role: .destructive) { clearing = true }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
                .buttonStyle(.bordered).controlSize(.small)
            }
            .padding(16)
            .background(Theme.bg)
            .navigationTitle("Navegador de \(agent.name)").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Devolver") { dismiss() } } }
            .confirmationDialog("Apagar os logins e o histórico do navegador de \(agent.name)?", isPresented: $clearing, titleVisibility: .visible) {
                Button("Apagar", role: .destructive) { act("clear", failed: String(localized: "Não consegui apagar.")) }
            } message: { Text("Ele sai de todos os sites em que entrou e vai precisar entrar de novo.") }
        }
        .tint(Theme.accent)
        .task { act("show", failed: String(localized: "Não consegui assumir o navegador.")) }
        .onDisappear { Task { await store.perform("browserAction", ["agentId": .string(agent.id), "action": .string("hide")], failed: String(localized: "Não consegui devolver o navegador.")) } }
    }

    private func send() {
        guard !text.isEmpty else { input(["kind": .string("key"), "key": .string("Enter")]); return }
        input(["kind": .string("text"), "text": .string(text)])
        text = ""
    }

    private func input(_ i: [String: JSON]) { inOrder(i) }

    /// One after the other: a move that overtook its press would be no drag.
    private func inOrder(_ i: [String: JSON]) {
        let before = sending
        sending = Task {
            await before?.value
            await deliver(i)
        }
    }

    /// Only the latest place goes: on a slow network the ones in between are skipped, not queued.
    private func move(_ i: [String: JSON]) {
        let going = latest != nil
        latest = i
        guard !going else { return }
        let before = sending
        sending = Task {
            await before?.value
            guard let now = latest else { return } // let go meanwhile: the release says where
            latest = nil
            await deliver(now)
        }
    }

    private func deliver(_ i: [String: JSON]) async {
        do { try await store.request("browserInput", ["agentId": .string(agent.id), "input": .object(i)]); error = nil }
        catch { self.error = String(localized: "O navegador não recebeu. \(error.localizedDescription)") }
    }

    static func spot(_ kind: String, _ p: CGPoint, in fit: CGRect, at: Date) -> [String: JSON] {
        let x = min(1, max(0, (p.x - fit.minX) / max(fit.width, 1))), y = min(1, max(0, (p.y - fit.minY) / max(fit.height, 1)))
        return ["kind": .string(kind), "x": .number(x), "y": .number(y), "at": .number((at.timeIntervalSince1970 * 1000).rounded())]
    }

    private func act(_ action: String, failed: String) {
        Task {
            do { try await store.request("browserAction", ["agentId": .string(agent.id), "action": .string(action)]); error = nil }
            catch { self.error = "\(failed) \(error.localizedDescription)" }
        }
    }

    static func image(_ dataURL: String?) -> UIImage? {
        guard let s = dataURL, let comma = s.firstIndex(of: ","), let d = Data(base64Encoded: String(s[s.index(after: comma)...])) else { return nil }
        return UIImage(data: d)
    }

    /// Where a picture of `size` lands when fit in `box`.
    static func fit(_ size: CGSize, in box: CGSize) -> CGRect {
        let k = min(box.width / max(size.width, 1), box.height / max(size.height, 1))
        let w = size.width * k, h = size.height * k
        return CGRect(x: (box.width - w) / 2, y: (box.height - h) / 2, width: w, height: h)
    }
}

/// A conversation's (or a thread's) summary: what the agents remember of the older part. Edit it, or have it redone now.
struct SummarySheet: View {
    let conversationId: String
    var threadRoot: Message? = nil
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var original = ""
    @State private var busy = false
    @State private var summarizing = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Ainda não tem resumo", text: $text, axis: .vertical).lineLimit(6...20)
                } footer: { Text("É o que os agentes lembram da parte mais antiga da conversa. Corrigir aqui muda o que eles sabem.") }
                Section {
                    Button { Task { await summarize() } } label: {
                        HStack {
                            Label("Resumir agora", systemImage: "sparkles")
                            if summarizing { Spacer(); ProgressView() }
                        }
                    }
                    .disabled(busy || summarizing)
                }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(threadRoot == nil ? "Resumo da conversa" : "Resumo da thread").navigationBarTitleDisplayMode(.inline)
            .discardGuard(dirty: text != original, busy: busy || summarizing)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    SavingButton("Salvar", busy: busy, disabled: summarizing) { Task { await save() } }
                }
            }
        }
        .tint(Theme.accent)
        .onAppear {
            original = threadRoot.map { store.messageById($0.id)?.threadSummary ?? $0.threadSummary ?? "" } ?? store.conversation(conversationId)?.summary ?? ""
            text = original
        }
    }

    /// Closes once the server kept it; a refusal or no connection shows here, with the text still typed.
    private func save() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            if let r = threadRoot { try await store.request("editThreadSummary", ["rootId": .string(r.id), "text": .string(text)]) }
            else { try await store.request("editSummary", ["conversationId": .string(conversationId), "text": .string(text)]) }
            dismiss()
        } catch { self.error = String(localized: "Não consegui salvar. \(error.localizedDescription)") }
    }

    private func summarize() async {
        summarizing = true
        defer { summarizing = false }
        error = nil
        do {
            if let r = threadRoot { try await store.request("summarizeThreadNow", ["rootId": .string(r.id)]) }
            else { try await store.request("summarizeNow", ["conversationId": .string(conversationId)]) }
            store.notice = String(localized: "Resumindo… o novo resumo aparece aqui")
            dismiss()
        } catch { self.error = String(localized: "Não consegui resumir. \(error.localizedDescription)") }
    }
}
