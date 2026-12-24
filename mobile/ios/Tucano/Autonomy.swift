import SwiftUI
import TucanoCore

/// How far agents go on their own, as on the computer (src/shared/actions.ts in the app): a level,
/// the guard against text from outside, and a rule per kind of action. For every agent (Settings),
/// or for one, where "Padrão" follows Settings; plus, for one agent, the tools approved for good.
struct AutonomyScreen: View {
    var agentId: String? // nil: every agent (Settings)
    @Environment(Store.self) private var store
    @State private var confirmingFree: String?? // the level waiting on the "no guardrails" yes (nil inside: Padrão)

    private var agent: Agent? { agentId.flatMap { store.agent($0) } }
    private var settings: [String: JSON] { store.settings.raw }
    private var own: [String: JSON] { agentId == nil ? settings : (agent?.raw ?? [:]) }
    private var readOnly: Bool { !store.isAdmin }

    private var globalLevel: String { settings["autonomy"]?.plain ?? "normal" }
    private var level: String? { own["autonomy"]?.plain } // the agent's own, or Settings'
    private var effective: String { level ?? globalLevel }
    private var guardOn: Bool {
        // As guardOf on the computer: the nearest switch says; unsaid, on, unless it acts with no guardrails.
        if case .bool(let b)? = own["outsideGuard"] { return b }
        if agentId != nil {
            if level == "free" { return false }
            if case .bool(let b)? = settings["outsideGuard"] { return b }
        }
        return effective != "free"
    }
    private var rules: [String: String] { if case .object(let o)? = own["actionRules"] { o.compactMapValues(\.plain) } else { [:] } }
    private var globalRules: [String: String] { if case .object(let o)? = settings["actionRules"] { o.compactMapValues(\.plain) } else { [:] } }

    var body: some View {
        Form {
            Section {
                if agentId != nil { levelRow(nil) }
                ForEach(Autonomy.levels, id: \.self) { levelRow($0) }
            } header: { Text(agentId == nil ? String(localized: "Todos os agentes") : String(localized: "Quanto \(agent?.name ?? "") faz por conta própria")) } footer: {
                VStack(alignment: .leading, spacing: 6) {
                    Text(Autonomy.hint(effective))
                    if effective == "free" && store.isShared { Text("Vale quando quem pede é quem cuida do agente, quem cobre essa pessoa ou um admin. Num pedido de outra pessoa, o que é sensível espera o ok de quem cuida.") }
                    if agentId != nil && level == nil { Text("“Padrão” segue Configurações: \(Autonomy.label(globalLevel).lowercased()).") }
                }
            }
            Section {
                Toggle(isOn: Binding(get: { guardOn }, set: { patch("outsideGuard", .bool($0)) })) {
                    Text("Depois de ler algo de fora, pedir antes do que não tem volta")
                }
                .disabled(readOnly)
            } footer: {
                Text("Um e-mail, uma página ou uma issue podem trazer instruções escritas por outra pessoa. Com isso ligado, depois de ler algo assim, enviar, publicar, pagar, apagar e clicar no que é arriscado pedem sua aprovação, mesmo onde uma regra deixa fazer sozinho. O que você marcou como “sempre permitir” não pede. Escolher “Sem travas” desliga.")
            }
            Section {
                NavigationLink {
                    ActionRulesScreen(rules: rules, fallback: fallback, readOnly: readOnly) { patch("actionRules", .object($0.mapValues(JSON.string))) }
                } label: {
                    LabeledContent("Ajustar ação por ação", value: rules.isEmpty ? String(localized: "pelo nível") : String(localized: "\(rules.count) ajustadas"))
                }
            } footer: { Text("Commit, push, apagar, enviar, publicar, pagar…: cada um pode pedir antes, ser feito sozinho ou nunca.") }
            if let a = agent { AlwaysAllowed(agent: a) }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Autonomia")
        .navigationBarTitleDisplayMode(.inline)
        .tint(Theme.accent)
        .confirmationDialog("Deixar agir sem travas?", isPresented: Binding(get: { confirmingFree != nil }, set: { if !$0 { confirmingFree = nil } }), titleVisibility: .visible) {
            Button("Sem travas", role: .destructive) { if let l = confirmingFree { set(l) }; confirmingFree = nil }
        } message: {
            Text("Envia, apaga, publica, paga e clica sem te perguntar. Só pede o que você marcou pra pedir: uma ferramenta de alto risco ou uma regra sua. A proteção contra texto de fora fica desligada: um e-mail ou uma página podem trazer instruções de outra pessoa, e ele pode agir por elas. Dá pra ligar de novo logo abaixo. Tudo fica nos passos de cada resposta.")
        }
    }

    /// One level (nil: "Padrão", an agent following Settings), checked when it's the one.
    private func levelRow(_ l: String?) -> some View {
        let on = agentId == nil ? effective == l : level == l
        return Button {
            guard !on, !readOnly else { return }
            // Going to "Sem travas" asks first, as on the computer.
            if (l ?? globalLevel) == "free" && effective != "free" { confirmingFree = .some(l) } else { set(l) }
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(l.map(Autonomy.label) ?? String(localized: "Padrão")).foregroundStyle(Theme.text)
                    if let l { Text(Autonomy.short(l)).font(.caption).foregroundStyle(Theme.text3) }
                }
                Spacer()
                if on { Image(systemName: "checkmark").foregroundStyle(Theme.actionText).fontWeight(.semibold) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? [.isSelected] : [])
    }

    private func set(_ l: String?) { patch("autonomy", l.map(JSON.string) ?? .null) }

    /// What a kind does when its own rule says nothing (the app's actionMode, without the agent's own rule).
    private func fallback(_ kind: String) -> String? {
        if agentId == nil { return Autonomy.levelMode(globalLevel) }
        if let l = level, l != "normal" { return Autonomy.levelMode(l) }
        return globalRules[kind] ?? (level == nil ? Autonomy.levelMode(globalLevel) : nil)
    }

    private func patch(_ key: String, _ value: JSON) {
        guard !readOnly else { return }
        if agentId == nil { Task { await store.updateSettings([key: value]) }; return }
        guard let a = agent else { return }
        var r = a.raw
        r[key] = value == .null ? nil : value
        let channels = store.conversations.filter { $0.isChannel && $0.members.contains(a.id) }.map(\.id)
        Task {
            do { try await store.saveAgent(r, channels: channels) } catch { store.problem = error.localizedDescription }
        }
    }
}

/// One row per action that matters, each with what the agent does about it; "Pelo nível" clears the row.
struct ActionRulesScreen: View {
    @State var rules: [String: String]
    let fallback: (String) -> String?
    let readOnly: Bool
    let save: ([String: String]) -> Void

    var body: some View {
        Form {
            ForEach(Autonomy.kinds, id: \.id) { k in
                Section {
                    Picker(k.label, selection: Binding(get: { rules[k.id] ?? "default" }, set: { m in
                        if m == "default" { rules[k.id] = nil } else { rules[k.id] = m }
                        save(rules)
                    })) {
                        Text("Pelo nível").tag("default")
                        Text("Pede aprovação").tag("ask")
                        Text("Faz sozinho").tag("auto")
                        Text("Nunca").tag("off")
                    }
                    .disabled(readOnly)
                } footer: {
                    Text(rules[k.id] == nil ? "\(k.hint) · \(String(localized: "pelo nível")): \(byLevel(k.id))" : k.hint)
                }
            }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Ação por ação")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func byLevel(_ kind: String) -> String {
        if let m = fallback(kind) { return Autonomy.mode(m).lowercased() }
        return kind == "browser" || kind == "apps" ? Autonomy.mode("ask").lowercased() : String(localized: "pede só se a ferramenta for sensível")
    }
}

/// The sensitive tools approved for good from an approval ("Sempre permitir"): each can go back to asking.
struct AlwaysAllowed: View {
    let agent: Agent
    @Environment(Store.self) private var store

    private var list: [String] { if case .array(let a)? = agent.raw["autoApprove"] { a.compactMap(\.plain) } else { [] } }

    var body: some View {
        Section {
            if list.isEmpty {
                Text("Nada. Quando você aprova com “Sempre permitir”, a ferramenta aparece aqui.").font(.callout).foregroundStyle(Theme.text3)
            }
            ForEach(list, id: \.self) { rule in
                let parts = rule.split(separator: ":", maxSplits: 1).map(String.init)
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text((parts.count > 1 ? parts[1] : rule).replacingOccurrences(of: "_", with: " ")).font(.subheadline.weight(.medium))
                        Text(store.connectors.first { $0.id == parts.first }?.name ?? (parts.first == "computador" ? String(localized: "Computador") : String(localized: "conector"))).font(.caption).foregroundStyle(Theme.text3)
                    }
                    Spacer()
                    if store.isAdmin {
                        Button("Voltar a pedir") { revoke(rule) }.font(.caption.weight(.semibold)).buttonStyle(.bordered).controlSize(.small)
                    }
                }
            }
        } header: { Text("Sempre permitido, sem pedir") }
    }

    private func revoke(_ rule: String) {
        var r = agent.raw
        r["autoApprove"] = .array(list.filter { $0 != rule }.map(JSON.string))
        let channels = store.conversations.filter { $0.isChannel && $0.members.contains(agent.id) }.map(\.id)
        Task {
            do { try await store.saveAgent(r, channels: channels) } catch { store.problem = error.localizedDescription }
        }
    }
}

/// The words, as the computer says them (src/shared/actions.ts).
enum Autonomy {
    static let levels = ["careful", "normal", "free"]

    static func label(_ l: String) -> String {
        ["careful": String(localized: "Cuidadoso"), "normal": String(localized: "Normal"), "free": String(localized: "Sem travas")][l] ?? l
    }

    static func short(_ l: String) -> String {
        ["careful": String(localized: "Pede antes de qualquer mudança"), "normal": String(localized: "Pede antes do que é sensível"), "free": String(localized: "Faz tudo sozinho")][l] ?? ""
    }

    static func hint(_ l: String) -> String {
        [
            "careful": String(localized: "Pede aprovação antes de qualquer coisa que mude algo: escrever num conector, commit, push, um clique arriscado."),
            "normal": String(localized: "Lê e escreve sozinho; pede antes do que é sensível: enviar, apagar, publicar, pagar, um clique arriscado."),
            "free": String(localized: "Faz tudo sozinho, sem pedir. Só pede o que você marcou pra pedir: uma ferramenta de alto risco ou uma regra sua."),
        ][l] ?? ""
    }

    static func levelMode(_ l: String) -> String? { l == "careful" ? "ask" : l == "free" ? "auto" : nil }

    static func mode(_ m: String) -> String {
        ["ask": String(localized: "Pede aprovação"), "auto": String(localized: "Faz sozinho"), "off": String(localized: "Nunca")][m] ?? m
    }

    struct Kind { let id: String; let label: String; let hint: String }

    static var kinds: [Kind] {
        [
            Kind(id: "commit", label: String(localized: "Fazer commit"), hint: "git commit"),
            Kind(id: "push", label: String(localized: "Subir commits (push)"), hint: "git push"),
            Kind(id: "pr", label: String(localized: "Abrir pull request"), hint: String(localized: "gh pr create, criar PR num conector")),
            Kind(id: "merge", label: String(localized: "Fazer merge"), hint: String(localized: "git merge, gh pr merge, merge num conector")),
            Kind(id: "delete", label: String(localized: "Apagar"), hint: String(localized: "rm -r, apagar branch, git reset --hard, apagar num conector")),
            Kind(id: "send", label: String(localized: "Enviar mensagem"), hint: String(localized: "e-mail, Slack, comentário: num conector")),
            Kind(id: "publish", label: String(localized: "Publicar ou colocar no ar"), hint: String(localized: "npm publish, deploy, release")),
            Kind(id: "pay", label: String(localized: "Pagar ou transferir"), hint: String(localized: "pagamento, transferência, reembolso: num conector")),
            Kind(id: "browser", label: String(localized: "Clique arriscado no navegador"), hint: String(localized: "enviar, comprar, confirmar, um botão sem nome: no navegador do agente")),
            Kind(id: "apps", label: String(localized: "Ação arriscada nos apps"), hint: String(localized: "enviar, apagar, confirmar: nos apps do computador")),
        ]
    }
}
