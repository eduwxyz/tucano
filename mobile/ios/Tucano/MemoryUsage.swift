import Charts
import SwiftUI
import TucanoCore
import UIKit

/// What the team remembers: what waits for a yes, what's in use (edit, "still valid", forget), and adding one.
struct MemoryScreen: View {
    @Environment(Store.self) private var store
    @State private var editing: Memory?
    @State private var adding = false
    @State private var purging: Memory? // "Apagar de vez", asked first: it can't be undone

    var body: some View {
        let pending = store.memories.filter { $0.state == "pending" }.sorted { $0.createdAt > $1.createdAt }
        let active = store.memories.filter { $0.state == "active" }.sorted { $0.createdAt > $1.createdAt }
        let forgotten = store.memories.filter { $0.state == "forgotten" }.sorted { $0.createdAt > $1.createdAt }
        List {
            Section { Text("Use a memória pessoal para preferências como “responda em português”. Escolha um agente para instruções do trabalho dele. Guarde referências do time na wiki.").font(.footnote).foregroundStyle(Theme.text2) }.listRowBackground(Theme.panel)
            if !pending.isEmpty {
                Section("Querem guardar") {
                    ForEach(pending) { m in
                        VStack(alignment: .leading, spacing: 10) {
                            line(m)
                            if mayChange(m) { HStack(spacing: 10) {
                                Button { Task { await store.perform("decideMemory", ["id": .string(m.id), "accept": .bool(false)], failed: String(localized: "Não consegui recusar.")) } } label: { Text("Não guardar").frame(maxWidth: .infinity) }.buttonStyle(.bordered)
                                Button {
                                    UINotificationFeedbackGenerator().notificationOccurred(.success)
                                    Task { await store.perform("decideMemory", ["id": .string(m.id), "accept": .bool(true)], failed: String(localized: "Não consegui guardar.")) }
                                } label: { Text("Guardar").frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent)
                            }
                            .controlSize(.regular) }
                        }
                        .padding(.vertical, 4)
                        .listRowBackground(Theme.panel)
                    }
                }
            }
            Section(active.isEmpty ? "" : "Em uso") {
                ForEach(active) { m in
                    line(m)
                        .contentShape(Rectangle())
                        .onTapGesture { if mayChange(m) { editing = m } }
                        .swipeActions { if mayChange(m) { Button("Esquecer", role: .destructive) { Task { await store.forget(m) } } } }
                        .swipeActions(edge: .leading) {
                            if mayChange(m) { Button("Ainda vale", systemImage: "checkmark") { Task { await store.perform("confirmMemory", ["id": .string(m.id)], failed: String(localized: "Não consegui confirmar.")) } }.tint(Theme.good) }
                        }
                        .listRowBackground(Theme.panel)
                }
                if active.isEmpty && pending.isEmpty {
                    ContentUnavailableView("Nada guardado ainda", systemImage: "brain.head.profile", description: Text("O que o time aprende sobre você e o trabalho aparece aqui.")).listRowBackground(Color.clear)
                }
            }
            if !forgotten.isEmpty {
                Section {
                    ForEach(forgotten) { m in
                        Text(m.text).font(.subheadline).foregroundStyle(Theme.text3).strikethrough()
                            .swipeActions(allowsFullSwipe: false) { Button("Apagar de vez", role: .destructive) { purging = m } }
                            .listRowBackground(Theme.panel)
                    }
                } header: { Text("Esquecidas") } footer: { Text("Arraste pra apagar até o registro de que existiu.") }
            }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Memória")
        .toolbar { ToolbarItem(placement: .primaryAction) { Button("Adicionar", systemImage: "plus") { adding = true } } }
        .sheet(item: $editing) { m in MemoryEditor(memory: m) }
        .sheet(isPresented: $adding) { MemoryEditor(memory: nil) }
        .confirmationDialog("Apagar de vez?", isPresented: Binding(get: { purging != nil }, set: { if !$0 { purging = nil } }), titleVisibility: .visible, presenting: purging) { m in
            Button("Apagar de vez", role: .destructive) { Task { await store.perform("purgeMemory", ["id": .string(m.id)], failed: String(localized: "Não consegui apagar.")) } }
        } message: { _ in Text("Some até o registro de que existiu. Não dá pra desfazer.") }
    }

    /// One's own memories are theirs alone; an agent's notes are the admins' (src/core/policy-people.ts).
    private func mayChange(_ m: Memory) -> Bool { m.person != nil || m.privateTo != nil || store.isAdmin }

    private func line(_ m: Memory) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(m.text).font(.subheadline)
            Text([m.person != nil ? String(localized: "Sobre você") : store.agent(m.scope).map { String(localized: "De \($0.name)") } ?? (m.privateTo != nil ? String(localized: "Só sua") : nil), m.agentId.flatMap { store.agent($0)?.name }.map { String(localized: "guardado por \($0)") } ?? (m.origin == "me" ? String(localized: "você guardou") : String(localized: "aprendido nas conversas"))].compactMap { $0 }.joined(separator: " · "))
                .font(.caption).foregroundStyle(Theme.text3)
        }
    }
}

/// A memory, written by hand: about you (the whole team knows) or for one agent only.
struct MemoryEditor: View {
    let memory: Memory?
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var scope = "me"
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section { TextField("Ex.: Prefiro respostas curtas, em português.", text: $text, axis: .vertical).lineLimit(3...8) }
                if memory == nil {
                    Picker("Pra quem", selection: $scope) {
                        Text(store.isShared ? "Sobre você" : "O time todo (sobre você)").tag("me")
                        if store.isAdmin { ForEach(store.team) { a in Text(a.name).tag(a.id) } }
                    }
                }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(memory == nil ? "Nova memória" : "Editar memória").navigationBarTitleDisplayMode(.inline)
            .discardGuard(dirty: text != (memory?.text ?? ""), busy: busy)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    SavingButton("Salvar", busy: busy, disabled: text.trimmingCharacters(in: .whitespaces).isEmpty) { Task { await save() } }
                }
            }
        }
        .tint(Theme.accent)
        .presentationDetents([.medium])
        .onAppear { text = memory?.text ?? "" }
    }

    /// Closes once the server kept it; a refusal or no connection shows here, with the text still typed.
    private func save() async {
        busy = true
        defer { busy = false }
        error = nil
        do {
            if let m = memory { try await store.request("editMemory", ["id": .string(m.id), "text": .string(text)]) }
            else { try await store.request("addMemory", ["scope": .string(scope), "text": .string(text)]) }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

/// How much the team spent this month: in all, by day, by agent, by model.
struct UsageScreen: View {
    @Environment(Store.self) private var store
    @State private var report: UsageReport?
    @State private var failed: String?

    var body: some View {
        ScrollView {
            if let r = report {
                VStack(alignment: .leading, spacing: 18) {
                    TimelineView(.periodic(from: .now, by: 30)) { context in
                        PlanWindows(settings: store.settings.raw, now: context.date)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Este mês").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.text3)
                        Text("\(UsageBar.tokens(r.month)) tokens").font(.system(size: 34, weight: .heavy, design: .rounded))
                        if let cache = r.cacheShare { Text("\(cache)% relido do cache").font(.caption).foregroundStyle(Theme.text3) }
                        HStack(spacing: 14) {
                            Label("\(Int(r.replies ?? 0)) respostas", systemImage: "bubble.left")
                            if let ms = r.avgMs, ms > 0 { Label("\(When.duration(ms)) em média", systemImage: "clock") }
                        }
                        .font(.caption).foregroundStyle(Theme.text2)
                        if let usd = r.apiUsd, usd > 0 { Text("Pela API custaria uns US$ \(usd.formatted(.number.precision(.fractionLength(2))))").font(.caption).foregroundStyle(Theme.text3) }
                        if let last = r.monthBefore, last > 0 {
                            let change = (r.month - last) / last * 100
                            Text("\(change >= 0 ? "+" : "")\(Int(change))% em relação ao mesmo período do mês passado").font(.caption).foregroundStyle(change > 0 ? Theme.warn : Theme.good)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .card()
                    if let days = r.days, !days.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Por dia").font(.headline)
                            Chart {
                                ForEach(Array(days.enumerated()), id: \.offset) { i, day in
                                    ForEach(day.sorted { $0.key < $1.key }, id: \.key) { who, tokens in
                                        BarMark(x: .value("Dia", i + 1), y: .value("Tokens", tokens)).foregroundStyle(color(who))
                                    }
                                }
                            }
                            .chartYAxis { AxisMarks { v in AxisValueLabel { if let n = v.as(Double.self) { Text(UsageBar.tokens(n)) } } } }
                            .frame(height: 170)
                        }
                        .card()
                    }
                    if let who = r.who, !who.isEmpty {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Por agente").font(.headline)
                            let top = who.map(\.tokens).max() ?? 1
                            ForEach(who, id: \.id) { w in
                                HStack(spacing: 10) {
                                    AgentFace(agent: store.agent(w.id), size: 28)
                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack { Text(store.agent(w.id)?.name ?? String(localized: "Outro")).font(.subheadline.weight(.medium)); Spacer(); Text(UsageBar.tokens(w.tokens)).font(.caption.monospacedDigit()).foregroundStyle(Theme.text2) }
                                        GeometryReader { g in Capsule().fill(color(w.id)).frame(width: max(4, g.size.width * w.tokens / max(top, 1))) }.frame(height: 6)
                                    }
                                }
                            }
                        }
                        .card()
                    }
                    if let models = r.models, !models.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Por modelo").font(.headline)
                            ForEach(models, id: \.model) { m in
                                HStack { Text(Models.label(m.model)).font(.subheadline); Spacer(); Text(UsageBar.tokens(m.tokens)).font(.caption.monospacedDigit()).foregroundStyle(Theme.text2) }
                            }
                        }
                        .card()
                    }
                }
                .padding(20)
            } else if let failed {
                ContentUnavailableView("Não consegui abrir", systemImage: "chart.bar", description: Text(failed))
            } else {
                VStack(spacing: 10) {
                    ProgressView()
                    Text("Calculando o uso do mês…").font(.subheadline).foregroundStyle(Theme.text3)
                    Text("Pode levar meio minuto.").font(.caption).foregroundStyle(Theme.text3)
                }
                .padding(.top, 80).frame(maxWidth: .infinity)
            }
        }
        .background(Theme.bg)
        .navigationTitle("Uso")
        .task(id: store.phase == .live) { if store.phase == .live { await load() } }
        .refreshable { await load() }
    }

    private func load() async {
        do { report = try await store.request("usage", as: UsageReport.self) } catch { failed = error.localizedDescription }
    }

    private func color(_ who: String) -> Color { store.agent(who).map { Theme.agent($0.color, custom: $0.customColor) } ?? Theme.text3 }
}

private struct PlanWindows: View {
    let settings: [String: JSON]
    let now: Date
    private struct Row {
        let name: String
        let minutes: Double
        let left: Int
        let date: Date
    }
    private var rows: [Row] {
        var result: [Row] = []
        for (key, provider) in [("quota", "Claude"), ("codexQuota", "Codex"), ("opencodeQuota", "OpenCode")] {
            guard case .object(let q)? = settings[key] else { continue }
            var name = provider
            if case .string(let plan)? = q["plan"], !plan.isEmpty { name += " · " + plan }
            func add(_ minutes: Double, _ value: JSON?) {
                guard minutes == 300 || minutes == 10080, case .object(let w)? = value,
                      case .number(let used)? = w["utilization"], used.isFinite,
                      case .number(let reset)? = w["resetsAt"], reset <= 8.64e15,
                      reset > now.timeIntervalSince1970 * 1000 else { return }
                let left = Int(((1 - max(0, min(1, used))) * 100).rounded())
                result.append(Row(name: name, minutes: minutes, left: left, date: Date(timeIntervalSince1970: reset / 1000)))
            }
            if key == "quota" {
                add(300, q["fiveHour"])
                add(10080, q["sevenDay"])
            } else if case .array(let windows)? = q["windows"] {
                for item in windows {
                    if case .object(let w) = item, case .number(let m)? = w["minutes"] { add(m, item) }
                }
            }
        }
        return result
    }
    var body: some View {
        let values = rows
        ForEach(values.indices, id: \.self) { index in
            let row = values[index]
            VStack(alignment: .leading, spacing: 8) {
                Text(row.name + " · " + (row.minutes == 300 ? String(localized: "5 horas") : String(localized: "Semana"))).bold()
                Text(String(row.left) + "% " + String(localized: "disponível"))
                ProgressView(value: Double(row.left), total: 100)
                Text(String(localized: "Renova em") + " " + row.date.formatted()).font(.footnote)
            }
        }
    }
}
