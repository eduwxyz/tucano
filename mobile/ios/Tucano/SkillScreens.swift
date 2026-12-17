import SwiftUI
import TucanoCore
import UIKit

/// The skills: recipes the team follows. The ones an agent proposed wait here for a yes.
struct SkillsScreen: View {
    @Environment(Store.self) private var store
    @State private var adding = false
    @State private var linking = false

    var body: some View {
        let pending = store.skills.filter { $0.state == "pending" }
        let active = store.skills.filter { $0.state == "active" }.sorted { $0.name < $1.name }
        let archived = store.skills.filter { $0.state == "archived" }.sorted { $0.name < $1.name }
        List {
            if !pending.isEmpty {
                Section("Propostas pelos agentes") {
                    ForEach(pending) { s in ProposedSkill(skill: s).listRowBackground(Theme.panel) }
                }
            }
            Section(active.isEmpty ? "" : "Em uso") {
                ForEach(active) { s in row(s) }
                if active.isEmpty && pending.isEmpty {
                    ContentUnavailableView("Nenhuma skill", systemImage: "wand.and.stars", description: Text("Uma skill é uma receita pra um tipo de tarefa (\"como rodar os testes\"). Os agentes leem quando precisam.")).listRowBackground(Color.clear)
                }
            }
            if !archived.isEmpty { Section("Arquivadas") { ForEach(archived) { s in row(s) } } }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Skills")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button("Escrever uma", systemImage: "square.and.pencil") { adding = true }
                    Button("Ligar do Claude Code ou Codex", systemImage: "link") { linking = true }
                } label: { Image(systemName: "plus") }
            }
        }
        .sheet(isPresented: $adding) { SkillEditor(existing: nil) }
        .sheet(isPresented: $linking) { LocalSkillsSheet() }
    }

    private func row(_ s: Skill) -> some View {
        NavigationLink(value: Route.skill(s.id)) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(s.name).font(.body.weight(.semibold).monospaced())
                    if s.source != nil { Image(systemName: "link").font(.caption).foregroundStyle(Theme.text3) }
                }
                Text(s.description).font(.caption).foregroundStyle(Theme.text2).lineLimit(2)
                Text(who(s)).font(.caption2).foregroundStyle(Theme.text3)
            }
            .padding(.vertical, 2)
        }
        .listRowBackground(Theme.panel)
    }

    private func who(_ s: Skill) -> String {
        s.agents.isEmpty ? String(localized: "Todo o time") : s.agents.compactMap { store.agent($0)?.name }.joined(separator: ", ")
    }
}

/// A skill an agent wrote or changed: what, why, and the decision.
struct ProposedSkill: View {
    let skill: Skill
    @Environment(Store.self) private var store
    @State private var open = false

    var body: some View {
        let by = store.agent(skill.proposedBy)
        let old = skill.replaces.flatMap { id in store.skills.first { $0.id == id } }
        let name = by?.name ?? String(localized: "Um agente")
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                AgentFace(agent: by, size: 26)
                Text(old == nil ? "\(name) propôs" : "\(name) quer mudar").font(.subheadline.weight(.semibold))
                Spacer()
            }
            Text(skill.name).font(.headline.monospaced())
            if let r = skill.reason, !r.isEmpty { Text(r).font(.callout).foregroundStyle(Theme.text2) }
            DisclosureGroup(isExpanded: $open) {
                VStack(alignment: .leading, spacing: 8) {
                    if let old, old.body != skill.body {
                        Text("Antes").font(.caption.weight(.semibold)).foregroundStyle(Theme.danger)
                        Text(old.body).font(.caption.monospaced()).foregroundStyle(Theme.text2).padding(8).frame(maxWidth: .infinity, alignment: .leading).background(Theme.danger.opacity(0.07), in: RoundedRectangle(cornerRadius: 8))
                        Text("Depois").font(.caption.weight(.semibold)).foregroundStyle(Theme.good)
                    }
                    Text(skill.body).font(.caption.monospaced()).padding(8).frame(maxWidth: .infinity, alignment: .leading).background(Theme.good.opacity(0.07), in: RoundedRectangle(cornerRadius: 8))
                }
                .padding(.top, 6)
            } label: { Text("Ver a receita").font(.caption.weight(.semibold)) }
            HStack(spacing: 10) {
                Button { Task { await store.perform("decideSkill", ["id": .string(skill.id), "approve": .bool(false)], failed: String(localized: "Não consegui recusar.")) } } label: { Text("Recusar").frame(maxWidth: .infinity) }.buttonStyle(.bordered)
                Button {
                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                    Task { await store.perform("decideSkill", ["id": .string(skill.id), "approve": .bool(true)], failed: String(localized: "Não consegui aprovar.")) }
                } label: { Text("Aprovar").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent)
            }
            .controlSize(.large)
        }
        .padding(.vertical, 6)
        .tint(Theme.accent)
    }
}

/// One skill: when to use it, who uses it, the recipe; its versions.
struct SkillScreen: View {
    let id: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var editing = false
    @State private var retry = 0
    @State private var failed = false
    @State private var versions: [SkillVersion] = []
    @State private var removing = false

    var body: some View {
        if let s = store.skills.first(where: { $0.id == id }) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(s.name).font(.title2.bold().monospaced())
                        Text(s.description).font(.body).foregroundStyle(Theme.text2)
                        Text(s.agents.isEmpty ? "Todo o time usa" : "Usam: \(s.agents.compactMap { store.agent($0)?.name }.joined(separator: ", "))").font(.caption).foregroundStyle(Theme.text3)
                        if s.source != nil { Label("Ligada a uma skill do Claude Code ou do Codex: muda lá, não aqui.", systemImage: "link").font(.caption).foregroundStyle(Theme.text3) }
                    }
                    MarkdownView(text: s.body, size: 15).card()
                    if failed {
                        Button("Não consegui carregar as versões. Tentar novamente") { retry += 1 }
                    }
                    if !versions.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Versões").font(.headline)
                            ForEach(versions) { v in
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(When.ago(v.at)).font(.subheadline.weight(.medium))
                                        Text(v.by == "me" ? String(localized: "Você") : store.agent(v.by)?.name ?? String(localized: "Um agente")).font(.caption).foregroundStyle(Theme.text3)
                                    }
                                    Spacer()
                                    if v.body != s.body {
                                        Button("Voltar a esta") { Task { await store.perform("restoreSkill", ["skillId": .string(s.id), "versionId": .number(Double(v.id))], failed: String(localized: "Não consegui voltar.")) } }
                                            .font(.caption.weight(.semibold)).buttonStyle(.bordered).buttonBorderShape(.capsule).controlSize(.small)
                                    }
                                }
                                .padding(.vertical, 4)
                                if v.body != s.body {
                                    DisclosureGroup("Comparar com a atual") {
                                        Text("Versão anterior").font(.caption.bold())
                                        Text(v.body).font(.callout).textSelection(.enabled)
                                        Text("Versão atual").font(.caption.bold())
                                        Text(s.body).font(.callout).textSelection(.enabled)
                                    }
                                }
                            }
                        }
                        .card()
                    }
                }
                .padding(20)
            }
            .background(Theme.bg)
            .navigationBarTitleDisplayMode(.inline)
            .tint(Theme.accent)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Menu {
                        if s.source == nil { Button("Editar", systemImage: "pencil") { editing = true } }
                        Button(s.state == "archived" ? "Desarquivar" : "Arquivar", systemImage: "archivebox") {
                            Task { await store.perform("archiveSkill", ["id": .string(s.id), "archived": .bool(s.state != "archived")], failed: String(localized: "Não consegui arquivar.")) }
                        }
                        Button("Apagar", systemImage: "trash", role: .destructive) { removing = true }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
            }
            .sheet(isPresented: $editing) { SkillEditor(existing: s) }
            .confirmationDialog("Apagar \(s.name)?", isPresented: $removing, titleVisibility: .visible) {
                Button("Apagar", role: .destructive) { Task { await store.perform("removeSkill", ["id": .string(s.id)], failed: String(localized: "Não consegui apagar.")); dismiss() } }
            }
            .task(id: "\(s.updatedAt)-\(retry)") {
                do {
                    let list = try await store.skillVersions(s.id)
                    guard !Task.isCancelled else { return }
                    versions = list.sorted { $0.at > $1.at }
                    failed = false
                } catch { if !Task.isCancelled { failed = true; versions = [] } }
            }
        }
    }
}

/// A skill, written: its name, when to use it, the recipe, and who follows it.
struct SkillEditor: View {
    let existing: Skill?
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var description = ""
    @State private var body_ = ""
    @State private var agents = Set<String>()
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("nome-curto", text: $name).font(.body.monospaced()).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("Quando usar, numa linha", text: $description, axis: .vertical)
                }
                Section("A receita (Markdown)") { TextEditor(text: $body_).font(.callout.monospaced()).frame(minHeight: 220) }
                Section {
                    ForEach(store.team) { a in
                        Toggle(a.name, isOn: Binding(get: { agents.contains(a.id) }, set: { on in if on { agents.insert(a.id) } else { agents.remove(a.id) } }))
                    }
                } header: { Text("Quem usa") } footer: { Text("Ninguém marcado: o time todo.") }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(existing == nil ? "Nova skill" : "Editar skill").navigationBarTitleDisplayMode(.inline)
            .discardGuard(dirty: dirty, busy: busy)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    SavingButton("Salvar", busy: busy, disabled: name.trimmingCharacters(in: .whitespaces).isEmpty || description.trimmingCharacters(in: .whitespaces).isEmpty || body_.trimmingCharacters(in: .whitespaces).isEmpty) { Task { await save() } }
                }
            }
        }
        .tint(Theme.accent)
        .onAppear {
            guard let s = existing else { return }
            name = s.name; description = s.description; body_ = s.body; agents = Set(s.agents)
        }
    }

    /// Changed since it opened: Cancel asks, and the swipe down waits.
    private var dirty: Bool {
        name != (existing?.name ?? "") || description != (existing?.description ?? "") || body_ != (existing?.body ?? "") || agents != Set(existing?.agents ?? [])
    }

    private func save() async {
        busy = true
        defer { busy = false }
        error = nil
        var skill: [String: JSON] = ["name": .string(name.trimmingCharacters(in: .whitespaces)), "description": .string(description), "body": .string(body_), "agents": .array(agents.sorted().map(JSON.string))]
        if let id = existing?.id { skill["id"] = .string(id) }
        do { try await store.saveSkill(skill); dismiss() } catch { self.error = error.localizedDescription }
    }
}
