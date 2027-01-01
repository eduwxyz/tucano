import SwiftUI
import TucanoCore
import UIKit

/// The models the app lists (types.ts MODELS); an agent on another one keeps it.
enum Models {
    static let all: [(id: String, label: String, hint: String)] = [
        ("sonnet", "Claude Sonnet", String(localized: "Bom pra maioria")),
        ("opus", "Claude Opus", String(localized: "Tarefas longas e difíceis")),
        ("haiku", "Claude Haiku", String(localized: "Rápido, gasta pouco do plano")),
        ("gpt-5.6-luna", "GPT-5.6 Luna", String(localized: "Bom pra maioria")),
        ("gpt-5.6-terra", "GPT-5.6 Terra", String(localized: "Problemas difíceis")),
        ("gpt-5.6-sol", "GPT-5.6 Sol", String(localized: "O mais capaz, mais lento")),
    ]
    static func label(_ id: String) -> String { all.first { $0.id == id }?.label ?? (id.isEmpty ? String(localized: "padrão") : id.components(separatedBy: ":").last ?? id) }
    static let efforts: [(id: String, label: String)] = [("low", String(localized: "Baixo")), ("medium", String(localized: "Médio")), ("high", String(localized: "Alto")), ("xhigh", String(localized: "Máximo"))]
    static let colors = ["sky", "indigo", "violet", "rose", "amber", "green", "teal", "graphite"]
}

/// The drawn characters an agent can take (Open Bot Avatar's starters and gallery, MIT), as the desktop offers them.
enum Characters {
    static let all: [JSON] = {
        guard let url = Bundle.main.url(forResource: "avatars", withExtension: "json"), let data = try? Data(contentsOf: url),
              case .array(let list)? = try? JSONDecoder().decode(JSON.self, from: data) else { return [] }
        return list
    }()
    static func id(_ def: JSON?) -> String? { if case .object(let o)? = def { return o["id"]?.plain } else { return nil } }
    static func name(_ def: JSON) -> String { if case .object(let o) = def { return o["name"]?.plain ?? "" } else { return "" } }
}

/// Making an agent, or changing one: who it is, how it looks, what it runs on, what it may use, where it talks.
struct AgentEditor: View {
    var existing: Agent?
    var created: (String) -> Void = { _ in }
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var name = ""
    @State private var handle = ""
    @State private var handleTyped = false
    @State private var role = ""
    @State private var color = "teal"
    @State private var avatar: JSON? = Plush.defaultFace
    @State private var avatarFinish: AvatarFinish? = .felt
    @State private var instructions = ""
    @State private var modelId = "sonnet"
    @State private var effort = "medium"
    @State private var computer = "none"
    @State private var web = true
    @State private var browser = false
    @State private var limit = "20" // millions of tokens, as typed: read on every keystroke, not only on Return
    @State private var channels = Set<String>()
    @State private var boss = "" // the agent it answers to; empty: no one
    @State private var grants: [String: String] = [:] // connector → none, read, read_write
    @State private var picking = false
    @State private var busy = false
    @State private var error: String?
    @State private var archiving = false
    @State private var start: Fields? // as it opened, to know what changed

    /// Everything the form changes, to compare with how it opened.
    private struct Fields: Equatable {
        var name, handle, role, color, instructions, modelId, effort, computer, limit, boss: String
        var avatar: JSON?
        var avatarFinish: AvatarFinish?
        var web, browser: Bool
        var channels: Set<String>
        var grants: [String: String]
    }

    private var fields: Fields {
        Fields(name: name, handle: handle, role: role, color: color, instructions: instructions, modelId: modelId, effort: effort, computer: computer, limit: limit, boss: boss,
               avatar: avatar, avatarFinish: avatarFinish, web: web, browser: browser, channels: channels, grants: grants.filter { $0.value != "none" })
    }

    // Keep the original swatch selectable, even when it overrides the same named preset.
    private var custom: String? {
        guard let hex = existing?.customColor, hex.hasPrefix("#"), hex.count == 7,
              UInt32(hex.dropFirst(), radix: 16) != nil else { return nil }
        return hex
    }

    private var colors: [String] { (custom.map { [$0] } ?? []) + Models.colors }
    private var tint: String { color == custom ? color : Theme.hex(color) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(spacing: 10) {
                        Button { picking = true } label: { preview }.buttonStyle(.plain)
                        Text("Toque pra escolher o personagem").font(.caption).foregroundStyle(Theme.text3)
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 10) {
                                ForEach(colors, id: \.self) { c in
                                    Circle().fill(Theme.agent(c, custom: c == custom ? c : nil)).frame(width: 30, height: 30)
                                        .overlay { if c == color { Circle().strokeBorder(Theme.text, lineWidth: 2.5).padding(-4) } }
                                        .padding(4)
                                        .onTapGesture { withAnimation(.spring(duration: 0.25)) { color = c }; UISelectionFeedbackGenerator().selectionChanged() }
                                }
                            }
                            .padding(.horizontal, 4)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .listRowBackground(Color.clear)
                }
                Section {
                    TextField("Nome", text: $name).font(.headline)
                        .onChange(of: name) { if !handleTyped && existing == nil { handle = Self.slug(name) } }
                    HStack(spacing: 2) {
                        Text("@").foregroundStyle(Theme.text3)
                        TextField("apelido", text: Binding(get: { handle }, set: { handle = $0.lowercased(); handleTyped = true }))
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                    TextField("Papel (ex.: Revisora e QA)", text: $role)
                } footer: {
                    if let e = handleError { Text(e).foregroundStyle(Theme.danger) }
                }
                Section("Como trabalha") {
                    TextEditor(text: $instructions).frame(minHeight: 140)
                        .overlay(alignment: .topLeading) { if instructions.isEmpty { Text("O que ele faz, como, o que evita…").foregroundStyle(Theme.text3).padding(.top, 8).padding(.leading, 5).allowsHitTesting(false) } }
                }
                Section("Modelo") {
                    Picker("Modelo", selection: $modelId) {
                        ForEach(Models.all.filter { store.settings.raw["managedLlm"] != .bool(true) || !$0.id.hasPrefix("gpt") }, id: \.id) { m in Text(m.label).tag(m.id) }
                        if !Models.all.contains(where: { $0.id == modelId }) { Text(Models.label(modelId)).tag(modelId) }
                    }
                    Picker("Esforço", selection: $effort) { ForEach(Models.efforts, id: \.id) { Text($0.label).tag($0.id) } }
                    HStack {
                        Text("Limite do mês")
                        Spacer()
                        TextField("20", text: $limit).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 80)
                        Text("mi de tokens").foregroundStyle(Theme.text3)
                    }
                    if limitMi == nil { Text("Use um número, ou 0 pra não ter limite.").font(.caption).foregroundStyle(Theme.danger) }
                }
                Section {
                    Picker("Computador", selection: $computer) {
                        Text("Nenhum").tag("none")
                        Text("Este computador").tag("mac")
                        if store.isolatedComputers || computer == "linux" { Text("Linux isolado").tag("linux") }
                    }
                    Toggle("Pesquisa na web", isOn: $web)
                    Toggle("Navegador próprio", isOn: $browser)
                } header: { Text("O que pode usar") } footer: {
                    Text("Os conectores que ele pode usar e as pastas emprestadas se ajustam no Tucano completo.")
                }
                if !store.connectors.isEmpty {
                    Section {
                        ForEach(store.connectors) { c in
                            Picker(c.name, selection: Binding(get: { grants[c.id] ?? "none" }, set: { grants[c.id] = $0 })) {
                                Text("Não usa").tag("none"); Text("Só lê").tag("read"); Text("Lê e escreve").tag("read_write")
                            }
                        }
                    } header: { Text("Conectores") } footer: { Text("O que pede sua aprovação depende da autonomia do agente.") }
                }
                let all = store.conversations.filter(\.isChannel).sorted { $0.name < $1.name }
                if !all.isEmpty {
                    Section("Canais") {
                        ForEach(all) { c in
                            Toggle("# \(c.name)", isOn: Binding(get: { channels.contains(c.id) }, set: { on in if on { channels.insert(c.id) } else { channels.remove(c.id) } }))
                        }
                    }
                }
                if store.org, !bosses.isEmpty || !boss.isEmpty {
                    Section {
                        Picker("Responde a", selection: $boss) {
                            Text("Ninguém").tag("")
                            ForEach(bosses) { b in Text(b.role.isEmpty ? b.name : "\(b.name) · \(b.role)").tag(b.id) }
                            if !boss.isEmpty, !bosses.contains(where: { $0.id == boss }) { Text(store.agent(boss)?.name ?? String(localized: "Agente")).tag(boss) }
                        }
                    } header: { Text("Time") } footer: {
                        Text("Quem está acima passa trabalho a ele e recebe a resposta de volta.")
                    }
                }
                if let a = existing {
                    Section {
                        Button(a.archived ? "Trazer de volta pro time" : "Arquivar \(a.name)", role: a.archived ? nil : .destructive) { archiving = true }
                    } footer: {
                        if !a.archived { Text("Sai do time: as respostas em andamento param e as rotinas desligam. Dá pra trazer de volta.") }
                    }
                }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(existing == nil ? "Novo agente" : "Editar \(existing!.name)")
            .navigationBarTitleDisplayMode(.inline)
            .discardGuard(dirty: start != nil && fields != start, busy: busy)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { SavingButton(existing == nil ? "Criar" : "Salvar", busy: busy, disabled: !canSave) { Task { await save() } } }
            }
            // Here, not at the bottom of a long form: a save that didn't go through has to be seen.
            .alert("Não deu certo", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button("OK", role: .cancel) {}
            } message: { Text(error ?? "") }
            .sheet(isPresented: $picking) { CharacterPicker(color: tint, selected: $avatar, finish: $avatarFinish) }
            .confirmationDialog("", isPresented: $archiving) {
                if let a = existing {
                    Button(a.archived ? "Trazer de volta" : "Arquivar", role: a.archived ? nil : .destructive) {
                        Task {
                            do { try await store.archiveAgent(a.id, !a.archived); dismiss() } catch { self.error = error.localizedDescription }
                        }
                    }
                }
            }
        }
        .tint(Theme.accent)
        .onAppear(perform: fill)
        #if DEBUG
        .task { if ProcessInfo.processInfo.environment["TUCANO_EDIT"] == "pick" { try? await Task.sleep(nanoseconds: 800_000_000); picking = true } }
        #endif
    }

    private var preview: some View {
        let id = Plush.avatarId(avatar)
        let inPlush = avatarFinish == .felt && Plush.has(id ?? "tucano-face")
        let drawn = avatar ?? (inPlush ? Plush.defaultFace : nil)
        return ZStack {
            Circle().fill(LinearGradient(colors: [Theme.agent(color, custom: tint).opacity(0.35), Theme.agent(color, custom: tint).opacity(0.1)], startPoint: .top, endPoint: .bottom))
            if let drawn, avatarFinish != nil || Plush.avatarId(drawn) != "tucano-face" {
                LiveAvatar(definition: drawn, color: tint, finish: avatarFinish)
                    .padding(inPlush ? 6 : 14)
                    .allowsHitTesting(false)
                    .id((Characters.id(drawn) ?? "face") + color + (avatarFinish?.rawValue ?? ""))
            } else {
                RoundedRectangle(cornerRadius: 21, style: .continuous).fill(Theme.agent(color, custom: tint)).frame(width: 70, height: 70).overlay { HStack(spacing: 11) { eye; eye }.offset(y: -3) }
            }
        }
        .frame(width: 130, height: 130)
        .overlay(alignment: .bottomTrailing) {
            Image(systemName: "paintbrush.pointed.fill").font(.system(size: 13, weight: .bold)).foregroundStyle(.white).frame(width: 34, height: 34).background(Theme.accent, in: Circle()).overlay(Circle().strokeBorder(Theme.bg, lineWidth: 3))
        }
    }

    private var eye: some View { RoundedRectangle(cornerRadius: 4, style: .continuous).fill(.white).frame(width: 9, height: 15) }

    private var handleError: String? {
        if handle.isEmpty { return nil }
        if handle.range(of: #"^[a-z0-9][a-z0-9_-]{1,31}$"#, options: .regularExpression) == nil { return String(localized: "Use 2 a 32 letras minúsculas, números, - ou _.") }
        if store.agents.contains(where: { $0.handle == handle && $0.id != existing?.id }) { return String(localized: "@\(handle) já existe.") }
        return nil
    }

    /// Whom it may answer to: not itself, nor anyone below it, nor the Tuca.
    private var bosses: [Agent] {
        if let a = existing { return Org.bosses(for: a.id, in: store.agents) }
        return store.team
    }

    private var canSave: Bool { !name.trimmingCharacters(in: .whitespaces).isEmpty && !handle.isEmpty && handleError == nil && limitMi != nil }

    /// The monthly limit typed, in millions of tokens; nil when it isn't a number. 0 is no limit, as everywhere else.
    private var limitMi: Double? {
        let typed = limit.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
        guard let n = Double(typed), n.isFinite, n >= 0 else { return nil }
        return n
    }

    private static func shown(_ tokens: Double) -> String { ((tokens / 1_000_000 * 10).rounded() / 10).formatted(.number.grouping(.never)) }

    private func fill() {
        defer { start = fields }
        limit = Self.shown(store.settings.defaultLimit)
        guard let a = existing else {
            // A new one runs on what this Tucano has signed in, not always Claude.
            Task {
                let m = await store.everydayModel()
                if modelId == "sonnet" { modelId = m; start = fields }
            }
            return
        }
        name = a.name; handle = a.handle; handleTyped = true; role = a.role; color = custom ?? a.color; avatar = a.avatar; avatarFinish = a.avatarFinish
        instructions = a.raw["instructions"]?.plain ?? ""
        modelId = a.modelId.isEmpty ? "sonnet" : a.modelId
        effort = a.raw["effort"]?.plain ?? "medium"
        computer = a.computer ? (a.computerKind == "linux" ? "linux" : "mac") : "none"
        web = a.raw["web"].map { $0 != .bool(false) } ?? true
        browser = a.browser
        limit = Self.shown(a.limit)
        channels = Set(store.conversations.filter { $0.isChannel && $0.members.contains(a.id) }.map(\.id))
        if case .object(let g)? = a.raw["grants"] { grants = g.compactMapValues(\.plain) }
        boss = a.reportsTo ?? ""
    }

    private func save() async {
        busy = true
        defer { busy = false }
        var r = existing?.raw ?? [
            "id": .string(UUID().uuidString.lowercased()), "used": .number(0), "grants": .object([:]), "memory": .string("auto"),
            "maxRoutines": .number(10), "archived": .bool(false),
        ]
        r["name"] = .string(name.trimmingCharacters(in: .whitespaces))
        r["handle"] = .string(handle)
        r["role"] = .string(role)
        if color != custom {
            r["color"] = .string(color)
            r["customColor"] = nil
        }
        let id = Plush.avatarId(avatar)
        if avatarFinish == .felt && avatar == nil {
            r["avatar"] = Plush.defaultFace
            r["avatarFinish"] = .string(AvatarFinish.felt.rawValue)
        } else if avatar == nil || (id == "tucano-face" && avatarFinish == nil) {
            r["avatar"] = nil
            r["avatarFinish"] = nil
        } else {
            r["avatar"] = avatar
            r["avatarFinish"] = avatarFinish.map { .string($0.rawValue) }
        }
        r["instructions"] = .string(instructions)
        r["modelId"] = .string(modelId)
        r["effort"] = .string(effort)
        r["limit"] = .number(((limitMi ?? 0) * 1_000_000).rounded())
        r["computer"] = .bool(computer != "none")
        if computer != "none" { r["computerKind"] = .string(computer) }
        r["web"] = .bool(web)
        r["browser"] = .bool(browser)
        r["grants"] = .object(grants.filter { $0.value != "none" }.mapValues(JSON.string))
        r["reportsTo"] = boss.isEmpty ? nil : .string(boss)
        do {
            try await store.saveAgent(r, channels: Array(channels))
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            if existing == nil, let id = r["id"]?.plain { created(id) }
            dismiss()
        } catch { self.error = error.localizedDescription }
    }

    static func slug(_ s: String) -> String {
        let plain = s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .current).lowercased()
        let kept = plain.map { $0.isLetter || $0.isNumber ? String($0) : "-" }.joined()
        return String(kept.replacingOccurrences(of: #"-+"#, with: "-", options: .regularExpression).trimmingCharacters(in: CharacterSet(charactersIn: "-")).prefix(32))
    }
}

/// The characters, in the agent's color: tap one to take it, and pick Pelúcia or Liso.
struct CharacterPicker: View {
    let color: String
    @Binding var selected: JSON?
    @Binding var finish: AvatarFinish?
    @Environment(\.dismiss) private var dismiss
    @State private var art = AvatarArt.shared
    private let columns = [GridItem(.adaptive(minimum: 92), spacing: 12)]

    var body: some View {
        let isPlush = finish == .felt
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    HStack(spacing: 8) {
                        finishTab(String(localized: "Pelúcia"), active: isPlush) { finish = .felt }
                        finishTab(String(localized: "Liso"), active: finish == nil) { finish = nil }
                    }
                    .padding(4)
                    .background(Theme.sunk, in: Capsule())

                    LazyVGrid(columns: columns, spacing: 12) {
                        tile(isPlush ? Plush.defaultFace : nil, label: String(localized: "Rosto simples"), isDefault: true)
                        ForEach(Array(Characters.all.enumerated()), id: \.offset) { _, def in tile(def, label: nil, isDefault: false) }
                    }
                }
                .padding(16)
            }
            .background(Theme.bg)
            .navigationTitle("Personagem")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Pronto") { dismiss() } } }
        }
        .tint(Theme.accent)
        .presentationDetents([.medium, .large])
    }

    private func finishTab(_ title: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button {
            UISelectionFeedbackGenerator().selectionChanged()
            action()
        } label: {
            Text(title)
                .font(.system(size: 14, weight: active ? .bold : .semibold))
                .foregroundStyle(active ? Theme.onInk : Theme.text2)
                .frame(maxWidth: .infinity, minHeight: 36)
                .background(active ? Theme.ink : .clear, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? [.isSelected, .isButton] : .isButton)
    }

    private func tile(_ def: JSON?, label: String?, isDefault: Bool) -> some View {
        let isPlush = finish == .felt
        let on = isDefault ? (selected == nil || Characters.id(selected) == "tucano-face") : (Characters.id(def) == Characters.id(selected))
        let tileFinish: AvatarFinish? = isDefault ? (isPlush ? .felt : nil) : finish
        return Button {
            UISelectionFeedbackGenerator().selectionChanged()
            selected = isDefault ? (isPlush ? Plush.defaultFace : nil) : def
        } label: {
            VStack(spacing: 4) {
                Group {
                    if let def, let img = art.image(def, color: color, finish: tileFinish) { Image(uiImage: img).resizable().scaledToFit() }
                    else if def == nil { Image(systemName: "face.smiling").font(.system(size: 34)).foregroundStyle(Theme.text3) }
                    else { ProgressView() }
                }
                .frame(width: 64, height: 64)
                Text(label ?? def.map(Characters.name) ?? String(localized: "Rosto simples")).font(.caption2).foregroundStyle(Theme.text2).lineLimit(1)
            }
            .frame(maxWidth: .infinity).padding(.vertical, 10)
            .background(on ? Theme.accentSoft : Theme.panel, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(on ? Theme.accent : Theme.border, lineWidth: on ? 2 : 1))
        }
        .buttonStyle(.plain)
    }
}

/// An agent the Tuca proposes, as a card in its conversation: create it, or let it go.
struct DraftCard: View {
    let message: Message
    let draft: AgentDraft
    let replaced: Bool
    @Environment(Store.self) private var store
    @State private var open = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        let created = draft.agentId.flatMap(store.agent)
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 13, style: .continuous).fill(Theme.agent(draft.color)).frame(width: 44, height: 44)
                    .overlay { HStack(spacing: 7) { eye; eye }.offset(y: -2) }
                VStack(alignment: .leading, spacing: 2) {
                    Text(draft.name).font(.headline)
                    Text(draft.role.ifEmpty(String(localized: "Agente"))).font(.subheadline).foregroundStyle(Theme.text2)
                }
                Spacer()
                Pill(text: String(localized: "proposta da Tuca"), color: Theme.accent)
            }
            Text(draft.instructions).font(.callout).lineLimit(open ? nil : 4).onTapGesture { withAnimation { open.toggle() } }
            VStack(alignment: .leading, spacing: 5) {
                Label("\(Models.label(draft.modelId)) · \(Models.efforts.first { $0.id == draft.effort }?.label ?? draft.effort)", systemImage: "sparkles")
                Label(draft.web ? "Web ligada" : "Sem web", systemImage: "globe")
                Label(store.proposedAccess(draft.grants), systemImage: "puzzlepiece.extension")
            }
            .font(.caption).foregroundStyle(Theme.text2)
            if let r = draft.reason, !r.isEmpty { Text(r).font(.caption).foregroundStyle(Theme.text3) }
            if let max = draft.maxRoutines { Text("Máximo de rotinas: \(max)").font(.caption) }
            if let rehearsal = draft.rehearsal {
                DisclosureGroup("Ensaio (nada foi enviado)") { Text(rehearsal).font(.callout) }
            }
            if let t = draft.task, !t.isEmpty { Text("Primeira tarefa: “\(t)”").font(.caption).foregroundStyle(Theme.text3) }
            if let error { Text(error).font(.caption).foregroundStyle(Theme.danger) }
            if !draft.supported {
                FullAppDecision()
            } else if draft.state == "created" {
                HStack {
                    Pill(text: created.map { String(localized: "\($0.name) entrou no time") } ?? String(localized: "criado"), color: Theme.good)
                    Spacer()
                    if let created { Button("Abrir conversa") { Task { if let c = await store.dm(with: created) { store.go(.chat(c)) } } }.font(.subheadline.weight(.semibold)) }
                }
                if draft.auto { Text("Aplicado automaticamente").font(.caption).foregroundStyle(Theme.text2) }
                if store.isAdmin && draft.undo?.available() == true {
                    Button("Desfazer", systemImage: "arrow.uturn.backward") { Task { await settle(undo: true) } }.buttonStyle(.bordered)
                }
            } else if draft.state == "undone" {
                Pill(text: String(localized: "Desfeito"))
            } else if draft.state == "dismissed" {
                Pill(text: String(localized: "descartado"))
            } else if draft.state != nil {
                FullAppDecision()
            } else if replaced {
                Text("Trocada por uma proposta mais nova.").font(.caption).foregroundStyle(Theme.text3)
            } else if message.run?.isWorking != true {
                if !store.isAdmin { Text("Só um admin pode criar este agente.").font(.caption).foregroundStyle(Theme.text2) }
                HStack(spacing: 10) {
                    Button { Task { await settle(undo: false) } } label: { Text("Descartar").frame(maxWidth: .infinity) }.buttonStyle(.bordered)
                    if store.isAdmin {
                        Button { Task { await create() } } label: { Text("Criar \(draft.name)").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent)
                    }
                }
                .controlSize(.large)
            }
        }
        .disabled(busy || store.decidingProposals.contains(message.id))
        .padding(16)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.accent.opacity(0.5), lineWidth: 1.5))
        .tint(Theme.accent)
    }

    private var eye: some View { RoundedRectangle(cornerRadius: 3, style: .continuous).fill(.white).frame(width: 6, height: 10) }

    private func settle(undo: Bool) async {
        guard !busy, let run = message.run else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            if undo { try await store.changeProposal(message.id, .undoDraft, reviewed: .reply(run)) }
            else { try await store.dismissDraft(message.id, reviewed: run) }
        } catch { self.error = error.localizedDescription }
    }

    private func create() async {
        guard !busy, store.isAdmin, let run = message.run else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            guard let c = try await store.createFromDraft(message.id, reviewed: run) else { return }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            if let t = draft.task, !t.isEmpty { await store.send(t, to: c) }
            store.go(.chat(c))
        } catch { self.error = error.localizedDescription }
    }
}
