import SwiftUI
import TucanoCore

extension Proposal {
    @MainActor func title(in store: Store) -> String {
        switch kind {
        case .agent:
            let name = store.agent(agentId)?.name ?? agentId ?? String(localized: "Agente")
            return String(localized: "Ajustar \(name)")
        case .channel: return String(localized: "Criar o canal #\(name)")
        case .archive: return String(localized: "Arquivar agentes")
        case .team: return String(localized: "Criar time")
        case .routine: return replaces == nil ? String(localized: "Rotina nova") : String(localized: "Mudar a rotina")
        case .routines:
            if action == "delete" { return String(localized: "Apagar rotinas") }
            return action == "enable" ? String(localized: "Ligar rotinas") : String(localized: "Desligar rotinas")
        case .unknown: return String(localized: "Proposta")
        }
    }

    var icon: String {
        switch kind {
        case .agent: "person.crop.circle"
        case .channel: "number"
        case .archive: "archivebox"
        case .team: "person.3"
        case .routine, .routines: "calendar"
        case .unknown: "doc.text"
        }
    }
}

/// All proposed permissions and limits are readable before applying, including changed values
/// a newer server supplies inside an agent change. Resolve ids only against this person's snapshot.
struct ProposalDetails: View {
    let proposal: Proposal
    @Environment(Store.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let reason = proposal.reason, !reason.isEmpty { Text(reason).foregroundStyle(Theme.text2) }
            switch proposal.kind {
            case .agent: agentChanges
            case .team: team
            case .channel:
                channel(proposal.topic, threaded: proposal.threads)
                field(String(localized: "Participantes"), (proposal.members.map(agentName) + proposal.needs).joined(separator: ", "))
            case .archive:
                Text("Os agentes param de trabalhar e suas rotinas são desligadas.").foregroundStyle(Theme.text2)
                ForEach(proposal.agentIds.indices, id: \.self) { i in
                    let id = proposal.agentIds[i]
                    Text(store.agent(id)?.name ?? savedName(i, fallback: id))
                }
            case .routine: routine
            case .routines:
                ForEach(proposal.ids.indices, id: \.self) { i in
                    Text(savedName(i, fallback: proposal.ids[i]))
                }
            case .unknown: Text("Use o Tucano completo pra revisar esta proposta.").foregroundStyle(Theme.text2)
            }
            if !proposal.needs.isEmpty {
                Text("Depende de \(proposal.needs.joined(separator: ", "))").font(.caption.weight(.semibold)).foregroundStyle(Theme.text2)
            }
        }
        .font(.callout).textSelection(.enabled)
    }

    private func savedName(_ index: Int, fallback: String) -> String {
        proposal.names.indices.contains(index) ? proposal.names[index] : fallback
    }

    private func agentName(_ id: String) -> String { store.agent(id)?.name ?? id }

    private var agentChanges: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(proposal.changes.keys.sorted(), id: \.self) { key in
                if let value = proposal.changes[key] {
                    let prior = proposal.before[key] ?? (proposal.pending ? store.agent(proposal.agentId)?.raw[key] : nil)
                    let was = prior.map { display($0, for: key) } ?? (proposal.pending ? "—" : nil)
                    field(label(key), display(value, for: key), was: was)
                }
            }
            ForEach(proposal.skills.indices, id: \.self) { i in
                let change = proposal.skills[i]
                let skill = store.skills.first { $0.id == change.skillId }?.name ?? change.skillId
                field(skill, change.on ? String(localized: "Passa a seguir a skill") : String(localized: "Deixa de seguir a skill"))
            }
        }
    }

    private var team: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(proposal.agents.indices, id: \.self) { i in
                ProposalDraftDetails(draft: proposal.agents[i])
                if i < proposal.agents.count - 1 { Divider() }
            }
            if let c = proposal.channel {
                if let name = c["name"]?.plain { Text(verbatim: "#\(name)").font(.headline) }
                channel(c["topic"]?.plain, threaded: c["threads"] == .bool(true))
            }
        }
    }

    @ViewBuilder private func channel(_ topic: String?, threaded: Bool) -> some View {
        if let topic, !topic.isEmpty { Text(topic) }
        Text(threaded ? "Em threads, uma por mensagem" : "Na conversa, como um chat").font(.caption).foregroundStyle(Theme.text2)
    }

    private var routine: some View {
        let keys = ["name", "agentId", "conversationId", "prompt", "when", "enabled", "scope"]
        return VStack(alignment: .leading, spacing: 10) {
            ForEach(keys, id: \.self) { key in
                let next = routineValue(key, proposal.routine)
                let prior = routineValue(key, proposal.was)
                if next != nil || prior != nil { field(label(key), next ?? "—", was: prior) }
            }
        }
    }

    private func routineValue(_ field: String, _ input: [String: JSON]) -> String? {
        guard !input.isEmpty else { return nil }
        // A change from a schedule to a trigger is one change, with both values shown.
        let key = field == "when" ? (input["trigger"] == nil ? "schedule" : "trigger") : field
        if key == "scope" { return input[key] == .string("channel") ? String(localized: "Do canal") : String(localized: "Só pra mim") }
        if key == "agentId" {
            if let id = input[key]?.plain, !id.isEmpty { return agentName(id) }
            return proposal.needs.first
        }
        guard let value = input[key] else { return nil }
        if key == "conversationId", let id = value.plain {
            guard let c = store.conversation(id) else { return id.isEmpty ? String(localized: "Conversa direta") : id }
            return c.isChannel ? "#\(c.name)" : store.title(of: c)
        }
        if key == "schedule", case .object(let s) = value {
            let times = s["times"]?.plain ?? s["time"]?.plain ?? ""
            var when = [String]()
            if let date = s["date"]?.plain { when.append(date) }
            else if let day = s["monthDay"]?.plain { when.append(String(localized: "Dia \(day) de cada mês")) }
            else if case .array(let list)? = s["days"] {
                let names = Calendar.current.shortWeekdaySymbols
                when += list.compactMap { day in
                    guard case .number(let n) = day, let index = Int(exactly: n), names.indices.contains(index) else { return nil }
                    return names[index]
                }
            }
            if s["once"] == .bool(true) { when.append(String(localized: "Só uma vez")) }
            return (when + [times]).joined(separator: " · ")
        }
        if key == "trigger" {
            guard case .object(let trigger) = value else { return nil }
            let kind = trigger["kind"]?.plain ?? ""
            if kind == "quiet", case .number(let n)? = trigger["minutes"], let minutes = Int(exactly: n) {
                return String(localized: "Após \(minutes) min de silêncio")
            }
            let webhook = trigger["outside"] == .bool(true) ? String(localized: "Webhook externo") : String(localized: "Webhook local")
            var parts = [kind == "webhook" ? webhook : (trigger["tool"]?.plain ?? kind)]
            if let id = trigger["connectorId"]?.plain { parts.append(store.connectors.first { $0.id == id }?.name ?? id) }
            if case .number(let n)? = trigger["everyMinutes"], let minutes = Int(exactly: n) {
                parts.append(String(localized: "A cada \(minutes) min"))
            }
            if kind == "poll", let args = trigger["args"] { parts.append(display(args, for: "args")) }
            if case .bool(let history)? = trigger["includeHistory"] {
                parts.append(history ? String(localized: "Com histórico da conversa") : String(localized: "Sem histórico da conversa"))
            }
            return parts.joined(separator: " · ")
        }
        return display(value, for: key)
    }

    private func field(_ label: String, _ value: String, was: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption.weight(.semibold)).foregroundStyle(Theme.text2)
            if let was, was != value {
                Text("Antes").font(.caption).foregroundStyle(Theme.text3)
                Text(was.ifEmpty("—")).foregroundStyle(Theme.text2)
                Text("Depois").font(.caption).foregroundStyle(Theme.text3)
            }
            Text(value.ifEmpty("—")).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func display(_ value: JSON, for key: String) -> String {
        if key == "limit", case .number(let limit) = value {
            return limit == 0 ? String(localized: "Sem limite") : String(localized: "\(limit.formatted()) tokens")
        }
        if key == "grants", let access = try? value.decode([String: String].self) { return store.proposedAccess(access) }
        if key == "modelId" || key == "fallbackModelId", let model = value.plain { return Models.label(model) }
        if key == "folders", case .array(let list) = value {
            return list.compactMap { entry -> String? in
                guard case .object(let folder) = entry, let path = folder["path"]?.plain else { return nil }
                let access = folder["readOnly"] == .bool(true) ? String(localized: "leitura") : String(localized: "leitura e escrita")
                return "\(path) (\(access))"
            }.joined(separator: "\n").ifEmpty(String(localized: "Nenhuma"))
        }
        if key == "delegationLimits", case .object(let limits) = value, limits.isEmpty { return String(localized: "Restaurar padrões") }
        if let plain = value.plain { return plain }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .prettyPrinted, .withoutEscapingSlashes]
        return (try? encoder.encode(value)).map { String(decoding: $0, as: UTF8.self) } ?? "—"
    }

    private func label(_ key: String) -> String {
        switch key {
        case "name": String(localized: "Nome")
        case "role": String(localized: "Função")
        case "handle": "@"
        case "instructions": String(localized: "Instruções")
        case "color": String(localized: "Cor")
        case "modelId": String(localized: "Modelo")
        case "effort": String(localized: "Esforço")
        case "web": "Web"
        case "limit": String(localized: "Limite do mês")
        case "grants": String(localized: "Conectores")
        case "folders": String(localized: "Pastas")
        case "computer", "computerKind": String(localized: "Computador")
        case "browser": String(localized: "Navegador")
        case "fallbackModelId": String(localized: "Modelo reserva")
        case "delegationLimits": String(localized: "Limites de delegação")
        case "prompt": String(localized: "O que pedir")
        case "when": String(localized: "Quando")
        case "agentId": String(localized: "Agente")
        case "conversationId": String(localized: "Onde posta")
        case "enabled": String(localized: "Ligada")
        case "scope": String(localized: "De quem é")
        default: key
        }
    }
}

extension Store {
    func proposedAccess(_ grants: [String: String]) -> String {
        grants.keys.sorted().map { id in
            let name = connectors.first { $0.id == id }?.name ?? id
            let level = grants[id] ?? ""
            let access = level == "read_write" ? String(localized: "leitura e escrita") : level == "read" ? String(localized: "leitura") : level
            return "\(name) (\(access))"
        }.joined(separator: ", ").ifEmpty(String(localized: "Sem conectores"))
    }
}

/// The same fields for a proposed team and a standalone draft in a batch.
struct ProposalDraftDetails: View {
    let draft: AgentDraft
    @Environment(Store.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(draft.name).font(.headline)
            if !draft.role.isEmpty { Text(draft.role).foregroundStyle(Theme.text2) }
            Text(draft.instructions)
            Text(verbatim: "\(Models.label(draft.modelId)) · \(draft.effort) · \(draft.color)").font(.caption)
            Text(draft.web ? "Web ligada" : "Sem web").font(.caption)
            Text(store.proposedAccess(draft.grants)).font(.caption)
            if let max = draft.maxRoutines { Text("Máximo de rotinas: \(max)").font(.caption) }
            if let task = draft.task { Text("Primeira tarefa: “\(task)”").font(.caption) }
            if let rehearsal = draft.rehearsal {
                Text("Ensaio (nada foi enviado)").font(.caption.weight(.semibold)).foregroundStyle(Theme.text2)
                Text(rehearsal)
            }
            if let reason = draft.reason { Text(reason).font(.caption).foregroundStyle(Theme.text2) }
        }
        .font(.callout).textSelection(.enabled)
    }
}
