import SwiftUI
import TucanoCore

/// The Tucano's own settings (not this phone's): the workspace, pausing everything, quiet hours,
/// memory, the wiki, limits. Each change goes to the server as it's made.
struct SettingsScreen: View {
    @Environment(Store.self) private var store
    @State private var name = ""
    @State private var context = ""
    @State private var quietFrom = Calendar.current.date(bySettingHour: 22, minute: 0, second: 0, of: .now)!
    @State private var quietTo = Calendar.current.date(bySettingHour: 7, minute: 0, second: 0, of: .now)!
    @State private var limitMi: Double = 20
    @State private var loaded = false

    var body: some View {
        Form {
            Section {
                Toggle(isOn: bool("paused", false)) {
                    Label { VStack(alignment: .leading, spacing: 1) { Text("Pausar tudo"); Text("Nenhum agente começa a trabalhar, nenhuma rotina roda.").font(.caption).foregroundStyle(Theme.text3) } } icon: { Image(systemName: "pause.circle.fill").foregroundStyle(Theme.warn) }
                }
            }
            Section {
                NavigationLink { AutonomyScreen() } label: {
                    LabeledContent("Autonomia", value: Autonomy.label(raw("autonomy") ?? "normal"))
                }
            } header: { Text("Agentes") } footer: { Text("Quanto os agentes fazem por conta própria, e o que pede a sua aprovação antes.") }
            Section("Seu espaço") {
                TextField("Nome do espaço", text: $name).onSubmit { patch("workspaceName", .string(name)) }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Sobre você e o trabalho").font(.caption).foregroundStyle(Theme.text3)
                    TextEditor(text: $context).frame(minHeight: 100)
                }
                if name != (raw("workspaceName") ?? "") || context != (raw("context") ?? "") {
                    Button("Salvar") { patch("workspaceName", .string(name)); patch("context", .string(context)) }.fontWeight(.semibold)
                }
                Toggle("Decoração de Natal", isOn: bool("holidayDecor", true))
                Picker("Idioma do Tucano", selection: string("language", "pt")) { Text("Português").tag("pt"); Text("English").tag("en") }
            }
            Section {
                Toggle("Horário de silêncio", isOn: Binding(get: { quiet != nil }, set: { on in patch("quietHours", on ? quietJSON : .null) }))
                if quiet != nil {
                    DatePicker("Das", selection: $quietFrom, displayedComponents: .hourAndMinute).onChange(of: quietFrom) { patch("quietHours", quietJSON) }
                    DatePicker("Até", selection: $quietTo, displayedComponents: .hourAndMinute).onChange(of: quietTo) { patch("quietHours", quietJSON) }
                }
            } footer: { Text("Rotinas e gatilhos esperam, e rodam quando o silêncio acaba.") }
            Section("Memória") {
                Picker("O que aprendem sobre você", selection: string("memoryLearning", "approve")) {
                    Text("Pergunta antes").tag("approve"); Text("Guarda sozinho").tag("auto"); Text("Não guarda").tag("off")
                }
            }
            Section("Wiki") {
                Toggle("O curador lê as conversas", isOn: bool("wikiCapture", true))
                Picker("Mudar uma página", selection: string("wikiEdits", "approve")) { Text("Espera por mim").tag("approve"); Text("Entra direto").tag("auto") }
                Picker("Revisão da wiki", selection: string("wikiReview", "off")) { Text("Toda semana").tag("weekly"); Text("Só quando eu pedir").tag("off") }
            }
            Section {
                HStack {
                    Text("Limite de um agente novo")
                    Spacer()
                    TextField("20", value: $limitMi, format: .number).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(width: 70)
                        .onSubmit { patch("defaultLimit", .number((limitMi * 1_000_000).rounded())) }
                    Text("mi").foregroundStyle(Theme.text3)
                }
                Stepper("Aprovação vence em \(Int(number("approvalTtlHours", 24))) h", value: Binding(get: { number("approvalTtlHours", 24) }, set: { patch("approvalTtlHours", .number($0)) }), in: 1...168)
            } header: { Text("Limites") }
        }
        .scrollContentBackground(.hidden).background(Theme.bg)
        .navigationTitle("Configurações")
        .tint(Theme.accent)
        .onAppear(perform: fill)
        .onChange(of: store.settings) { fill() } // it may arrive after the screen opens
    }

    private func fill() {
        guard !loaded, !store.settings.raw.isEmpty else { return }
        loaded = true
        name = raw("workspaceName") ?? ""
        context = raw("context") ?? ""
        limitMi = (store.settings.defaultLimit / 1_000_000 * 10).rounded() / 10
        if let q = quiet {
            quietFrom = Self.date(q.from) ?? quietFrom
            quietTo = Self.date(q.to) ?? quietTo
        }
    }

    private var settings: [String: JSON] { store.settings.raw }
    private func raw(_ k: String) -> String? { settings[k]?.plain }
    private func number(_ k: String, _ d: Double) -> Double { if case .number(let n)? = settings[k] { n } else { d } }

    private func patch(_ k: String, _ v: JSON) { Task { await store.updateSettings([k: v]) } }

    private func bool(_ k: String, _ d: Bool) -> Binding<Bool> {
        Binding(get: { if case .bool(let b)? = settings[k] { b } else { d } }, set: { patch(k, .bool($0)) })
    }

    private func string(_ k: String, _ d: String) -> Binding<String> {
        Binding(get: { raw(k) ?? d }, set: { patch(k, .string($0)) })
    }

    private var quiet: (from: String, to: String)? {
        guard case .object(let o)? = settings["quietHours"], let f = o["from"]?.plain, let t = o["to"]?.plain else { return nil }
        return (f, t)
    }

    private var quietJSON: JSON { .object(["from": .string(Self.hhmm(quietFrom)), "to": .string(Self.hhmm(quietTo))]) }

    static func hhmm(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }

    static func date(_ s: String) -> Date? {
        guard let h = Int(s.prefix(2)), let m = Int(s.suffix(2)) else { return nil }
        return Calendar.current.date(bySettingHour: h, minute: m, second: 0, of: .now)
    }
}
