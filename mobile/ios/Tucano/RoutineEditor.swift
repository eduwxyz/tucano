import SwiftUI
import TucanoCore
import UIKit

/// A routine, made or changed: who does it, where it posts, what it's asked, and when:
/// at set times, or when something new shows up in a connector.
struct RoutineEditor: View {
    var existing: Routine?
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var name = ""
    @State private var agentId = ""
    @State private var place = "" // a channel's id, or "dm"
    @State private var prompt = ""
    @State private var enabled = true
    @State private var includeHistory = false
    @State private var when = "time" // time, poll
    @State private var time = Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: .now)!
    @State private var savedID: String?
    @State private var confirmedOffset: Int?
    @State private var days: Set<Int> = [1, 2, 3, 4, 5]
    @State private var once = false
    @State private var connectorId = ""
    @State private var tool = ""
    @State private var args = "{}"
    @State private var every = 5
    @State private var check: String?
    @State private var error: String?
    @State private var busy = false
    @State private var deleting = false
    @State private var start: Fields? // as it opened, to know what changed

    /// Everything the form changes, to compare with how it opened.
    private struct Fields: Equatable {
        var name, agentId, place, prompt, when, connectorId, tool, args: String
        var enabled, once, includeHistory: Bool
        var time: Date
        var days: Set<Int>
        var every: Int
    }

    private var fields: Fields {
        Fields(name: name, agentId: agentId, place: place, prompt: prompt, when: when, connectorId: connectorId, tool: tool, args: args,
               enabled: enabled, once: once, includeHistory: includeHistory, time: time, days: days, every: every)
    }

    private let dayNames = Calendar.current.veryShortWeekdaySymbols // Sunday first, in the app's language

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Nome (ex.: Resumo da manhã)", text: $name).font(.headline)
                    Picker("Quem faz", selection: $agentId) {
                        ForEach(store.team) { a in Text(a.name).tag(a.id) }
                    }
                    Picker("Onde posta", selection: $place) {
                        Text("Conversa direta").tag("dm")
                        ForEach(channels) { c in Text("# \(c.name)").tag(c.id) }
                    }
                }
                Section("O que pedir") {
                    TextEditor(text: $prompt).frame(minHeight: 110)
                        .overlay(alignment: .topLeading) { if prompt.isEmpty { Text("Ex.: Resuma os e-mails importantes de ontem.").foregroundStyle(Theme.text3).padding(.top, 8).padding(.leading, 5).allowsHitTesting(false) } }
                }
                if preserveSchedule {
                    Section("Quando") {
                        Text("Este agendamento avançado será mantido. Para alterar os horários, abra o Tucano completo.").font(.callout)
                        if let at = existing?.nextAt { Text(Date(timeIntervalSince1970: at / 1000).formatted()) }
                    }
                } else {
                    Section {
                        Picker("Quando", selection: $when) {
                            Text("Em horários").tag("time")
                            Text("Quando algo acontecer").tag("poll")
                        }
                        .pickerStyle(.segmented)
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets())
                        if when == "time" {
                            DatePicker("Hora", selection: $time, displayedComponents: .hourAndMinute)
                            HStack(spacing: 6) {
                                ForEach(0..<7, id: \.self) { d in
                                    let on = days.contains(d)
                                    Text(dayNames[d]).font(.subheadline.weight(.semibold))
                                        .frame(maxWidth: .infinity, minHeight: 36)
                                        .foregroundStyle(on ? .white : Theme.text2)
                                        .background(on ? Theme.accent : Theme.bg, in: Circle())
                                        .onTapGesture {
                                            UISelectionFeedbackGenerator().selectionChanged()
                                            if on { days.remove(d) } else { days.insert(d) }
                                        }
                                }
                            }
                            Toggle("Só uma vez", isOn: $once)
                            if enabled && !days.isEmpty {
                                let minutes = Calendar.current.component(.hour, from: time) * 60 + Calendar.current.component(.minute, from: time)
                                VStack(alignment: .leading, spacing: 5) {
                                    Text("Previsão no horário local").font(.subheadline.weight(.semibold))
                                    ForEach(RoutineClock.upcoming(days: days, minutes: minutes, once: once), id: \.self) { date in
                                        Text(date.formatted(.dateTime.weekday().day().month().hour().minute()))
                                    }
                                }.font(.callout).foregroundStyle(Theme.text2)
                            }
                        } else {
                            Picker("Conector", selection: $connectorId) {
                                Text("Escolha").tag("")
                                ForEach(store.connectors) { c in Text(c.name).tag(c.id) }
                            }
                            if let c = store.connectors.first(where: { $0.id == connectorId }) {
                                Picker("Ferramenta de leitura", selection: $tool) {
                                    Text("Escolha").tag("")
                                    ForEach(c.tools.filter { $0.cls == "read" && $0.enabled }) { t in Text(t.name).tag(t.name) }
                                }
                            }
                            Picker("Olhar a cada", selection: $every) { ForEach([1, 5, 15, 60], id: \.self) { Text($0 == 60 ? "1 hora" : "\($0) min").tag($0) } }
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Filtro (JSON)").font(.caption).foregroundStyle(Theme.text3)
                                TextField("{\"label\": \"agente\"}", text: $args, axis: .vertical).font(.system(.callout, design: .monospaced)).textInputAutocapitalization(.never).autocorrectionDisabled()
                                if argsJSON == nil { Text("JSON inválido: use um objeto, ex.: {\"state\": \"Todo\"}").font(.caption).foregroundStyle(Theme.danger) }
                            }
                            Button("Testar agora", systemImage: "magnifyingglass") { Task { await test() } }.disabled(trigger == nil)
                            if let check { Text(check).font(.caption).foregroundStyle(Theme.text2) }
                        }
                    } header: { Text("Quando") } footer: {
                        if when == "poll" { Text("O Tucano olha o conector de tempos em tempos; cada item novo vira um pedido pro agente.") }
                    }
                }
                if when == "poll" || webhook {
                    Section {
                        Toggle("Incluir histórico da conversa", isOn: $includeHistory).disabled(!webhook && !store.isAdmin)
                    } footer: {
                        Text("Ligue se o agente precisar das mensagens anteriores, dos anexos ou do resumo da conversa pra lidar com o evento.")
                    }
                }
                Section { Toggle("Ligada", isOn: $enabled) }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
                if existing != nil {
                    Section { Button("Apagar rotina", role: .destructive) { deleting = true } }
                }
            }
            .scrollContentBackground(.hidden).background(Theme.bg)
            .navigationTitle(existing == nil ? "Nova rotina" : "Rotina").navigationBarTitleDisplayMode(.inline)
            .discardGuard(dirty: start != nil && fields != start, busy: busy)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { SavingButton("Salvar", busy: busy, disabled: !canSave) { Task { await save() } } }
            }
            .confirmationDialog("Apagar \(name)?", isPresented: $deleting, titleVisibility: .visible) {
                Button("Apagar", role: .destructive) {
                    Task {
                        do { if let r = existing { try await store.removeRoutine(r.id) }; dismiss() } catch { self.error = error.localizedDescription }
                    }
                }
            }
        }
        .tint(Theme.accent)
        .onAppear(perform: fill)
        .onChange(of: agentId) { if place != "dm" && !channels.contains(where: { $0.id == place }) { place = "dm" } }
    }

    /// The channels the chosen agent is in: a routine posts only where its agent is.
    private var channels: [Conversation] { store.conversations.filter { $0.isChannel && $0.members.contains(agentId) }.sorted { $0.name < $1.name } }

    private var argsJSON: JSON? {
        guard let data = args.data(using: .utf8), let j = try? JSONDecoder().decode(JSON.self, from: data), case .object = j else { return args.trimmingCharacters(in: .whitespaces).isEmpty ? .object([:]) : nil }
        return j
    }

    private var trigger: JSON? {
        guard when == "poll", !connectorId.isEmpty, !tool.isEmpty, let a = argsJSON else { return nil }
        var t: [String: JSON] = [:]
        if case .object(let old)? = existing?.trigger, old["kind"]?.plain == "poll", old["connectorId"]?.plain == connectorId, old["tool"]?.plain == tool { t = old } // keeps what it already saw
        t["kind"] = .string("poll"); t["connectorId"] = .string(connectorId); t["tool"] = .string(tool); t["args"] = a; t["everyMinutes"] = .number(Double(every))
        return .object(t)
    }

    private var webhook: Bool {
        guard case .object(let t)? = existing?.trigger else { return false }
        return t["kind"]?.plain == "webhook"
    }

    // A single weekly time cannot represent a calendar date, a monthly run or several daily times.
    private var preserveSchedule: Bool {
        if webhook { return true }
        guard case .object(let saved)? = existing?.schedule else { return false }
        return saved["date"] != nil || saved["monthDay"] != nil || saved["times"] != nil
    }

    private var canSave: Bool {
        !name.trimmingCharacters(in: .whitespaces).isEmpty && !agentId.isEmpty && !prompt.trimmingCharacters(in: .whitespaces).isEmpty && (preserveSchedule || (when == "time" ? !days.isEmpty : trigger != nil))
    }

    private func fill() {
        defer { start = fields }
        agentId = store.team.first?.id ?? ""
        place = "dm"
        guard let r = existing else { return }
        name = r.name; agentId = r.agentId; prompt = r.prompt; enabled = r.enabled
        place = store.conversation(r.conversationId)?.isChannel == true ? r.conversationId : "dm"
        if case .object(let s)? = r.schedule {
            var saved: Set<Int> = days
            if case .array(let d)? = s["days"] { saved = Set(d.compactMap { if case .number(let n) = $0 { Int(n) } else { nil } }) }
            if let t = s["time"]?.plain, let m = RoutineClock.minutes(t) {
                // The server's clock, shown on the phone's.
                let here = RoutineClock.shift(days: saved, minutes: m, by: phoneOffset - (serverOffset ?? phoneOffset))
                saved = here.days
                time = Calendar.current.date(bySettingHour: here.minutes / 60, minute: here.minutes % 60, second: 0, of: .now) ?? time
            }
            days = saved
            once = s["once"] == .bool(true)
        }
        if case .object(let t)? = r.trigger, t["kind"]?.plain == "poll" || webhook {
            includeHistory = t["includeHistory"] != .bool(false)
        }
        if case .object(let t)? = r.trigger, t["kind"]?.plain == "poll" {
            when = "poll"
            connectorId = t["connectorId"]?.plain ?? ""
            tool = t["tool"]?.plain ?? ""
            if let n = t["everyMinutes"]?.plain.flatMap(Int.init) { every = n }
            if let a = t["args"], let data = try? JSONEncoder().encode(a) { args = String(data: data, encoding: .utf8) ?? "{}" }
        }
    }

    /// The phone's offset from UTC, in minutes.
    private var phoneOffset: Int { TimeZone.current.secondsFromGMT() / 60 }

    /// The server's, read from a routine's next run: this one's, else any other on the clock. Nil
    /// when none says (no routine on the clock yet): the save finds out.
    private var serverOffset: Int? {
        let clocked = ([existing].compactMap { $0 } + store.routines).filter { $0.enabled && $0.trigger == nil }
        for r in clocked {
            if case .object(let s)? = r.schedule, s["times"] == nil, let t = s["time"]?.plain, let at = r.nextAt, let o = RoutineClock.serverOffset(time: t, nextAt: at) { return o }
        }
        return nil
    }

    /// The days and time as picked, on the server's clock (`offset` minutes from UTC).
    private func schedule(serverOffset offset: Int) -> [String: JSON] {
        let c = Calendar.current.dateComponents([.hour, .minute], from: time)
        let there = RoutineClock.shift(days: days, minutes: (c.hour ?? 9) * 60 + (c.minute ?? 0), by: offset - phoneOffset)
        var s: [String: JSON] = ["days": .array(there.days.sorted().map { .number(Double($0)) }), "time": .string(RoutineClock.time(there.minutes))]
        if once { s["once"] = .bool(true) }
        return s
    }

    private func save() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        error = nil
        do {
            var conversation = place
            if place == "dm" {
                if let r = existing, r.agentId == agentId, store.conversation(r.conversationId)?.isChannel != true {
                    // Its own DM, kept: an admin changing someone else's routine doesn't move it to their own DM.
                    conversation = r.conversationId
                } else {
                    guard let a = store.agent(agentId), let dm = await store.dm(with: a) else { throw Refusal(String(localized: "Não consegui abrir a conversa com esse agente.")) }
                    conversation = dm
                }
            }
            let assumed = confirmedOffset ?? serverOffset ?? phoneOffset
            var r: [String: JSON] = [
                "name": .string(name.trimmingCharacters(in: .whitespaces)), "agentId": .string(agentId), "conversationId": .string(conversation),
                "prompt": .string(prompt), "enabled": .bool(enabled), "schedule": .object(schedule(serverOffset: assumed)),
            ]
            if let id = savedID ?? existing?.id { r["id"] = .string(id) }
            if preserveSchedule {
                r["schedule"] = existing?.schedule
                r["trigger"] = existing?.trigger
            } else if when == "poll" { r["trigger"] = trigger }
            if case .object(var t)? = r["trigger"], webhook || (t["kind"]?.plain == "poll" && store.isAdmin) {
                t["includeHistory"] = .bool(includeHistory)
                r["trigger"] = .object(t)
            }
            let saved = try await store.request("saveRoutine", ["routine": .object(r)])
            // No routine said the server's clock before: this one's next run does. On another
            // clock, it goes again with the time moved, so it runs when it was picked here.
            if !preserveSchedule, case .object(let back)? = saved, r["trigger"] == nil, case .object(let s)? = back["schedule"], let t = s["time"]?.plain,
               case .number(let at)? = back["nextAt"], let actual = RoutineClock.serverOffset(time: t, nextAt: at), actual != assumed, let id = back["id"]?.plain {
                savedID = id
                confirmedOffset = actual
                r["id"] = .string(id)
                r["schedule"] = .object(schedule(serverOffset: actual))
                try await store.saveRoutine(r)
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            dismiss()
        } catch { self.error = savedID == nil ? error.localizedDescription : String(localized: "Rotina salva. Falta ajustar o horário. Salve de novo para concluir.") }
    }

    private func test() async {
        guard let trigger else { return }
        check = String(localized: "Olhando…")
        do { check = try await store.checkTrigger(trigger) } catch { check = error.localizedDescription }
    }
}
