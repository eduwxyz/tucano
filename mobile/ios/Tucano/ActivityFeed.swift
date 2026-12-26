import SwiftUI
import TucanoCore

private enum WorkState: String, Identifiable, CaseIterable {
    case all, active, blocked, done, failed
    var id: String { rawValue }
    var label: String {
        switch self {
        case .all: String(localized: "Tudo")
        case .active: String(localized: "Em andamento")
        case .blocked: String(localized: "Aguardando")
        case .done: String(localized: "Concluído")
        case .failed: String(localized: "Interrompido")
        }
    }
    @MainActor var tint: Color {
        switch self {
        case .all: Theme.text
        case .active: Theme.accent
        case .blocked: Theme.warn
        case .done: Theme.good
        case .failed: Theme.danger
        }
    }
    static func of(_ m: Message) -> Self {
        guard let r = m.run else { return .all }
        if r.isWorking { return .active }
        if r.status == "done" { return .done }
        if r.wasCut { return .failed }
        return .blocked
    }
}

struct WorkSummary: View {
    @Environment(Store.self) private var store
    @State private var filter: WorkState?
    var body: some View {
        let start = Calendar.current.startOfDay(for: .now).timeIntervalSince1970 * 1000
        let delivered = store.messages.values.filter { $0.at >= start && $0.run?.status == "done" }.count
        HStack(spacing: 0) {
            metric(store.waitingCount, "Pendências", "tray.fill", Theme.actionText) { store.go(.inbox) }
            Divider().frame(height: 34)
            metric(store.working.count, "Em curso", "waveform", Theme.text) { filter = .active }
            Divider().frame(height: 34)
            metric(delivered, "Feitas hoje", "checkmark.circle.fill", Theme.good) { filter = .done }
        }
        .padding(.vertical, 14).background(Theme.panel, in: RoundedRectangle(cornerRadius: 22))
        .sheet(item: $filter) { ActivityList(initial: $0) }
    }
    private func metric(_ number: Int, _ title: LocalizedStringKey, _ icon: String, _ color: Color, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                HStack(spacing: 6) {
                    Image(systemName: icon).font(.subheadline).foregroundStyle(color)
                    Text(verbatim: String(number)).font(.display(23,.black)).foregroundStyle(Theme.text)
                }
                Text(title).font(.caption.weight(.semibold)).foregroundStyle(Theme.text2).multilineTextAlignment(.center)
            }.frame(maxWidth: .infinity).contentShape(Rectangle())
        }.buttonStyle(.plain)
    }
}

struct ActivityFeed: View {
    @Environment(Store.self) private var store
    @State private var showing = false
    var body: some View {
        let latest = store.recentWork
        if !latest.isEmpty {
            VStack(spacing: 12) {
                HStack {
                    Text("Atividade").font(.display(22,.black))
                    Spacer()
                    Button("Ver tudo") { showing = true }.font(.subheadline.weight(.semibold)).foregroundStyle(Theme.actionText)
                }
                VStack(spacing: 0) {
                    ForEach(latest.prefix(3)) { m in
                        if m.id != latest.first?.id { Divider() }
                        ActivityRow(message: m)
                    }
                }.padding(.horizontal, 15).background(Theme.panel, in: RoundedRectangle(cornerRadius: 22))
            }
            .sheet(isPresented: $showing) { ActivityList(initial: .all) }
        }
        if let r = store.upcomingRoutines.first, let next = r.nextAt {
            Button { store.go(.routines) } label: {
                HStack {
                    Image(systemName: "clock.arrow.circlepath").foregroundStyle(Theme.accent)
                    Text(r.name).lineLimit(1)
                    Spacer()
                    Text(Date(timeIntervalSince1970: next/1000), format: .dateTime.day().month().hour().minute()).foregroundStyle(Theme.text2)
                }.font(.subheadline.weight(.semibold))
            }.buttonStyle(.plain)
        }
    }
}

private extension Store {
    var recentWork: [Message] {
        messages.values.filter { $0.run != nil && $0.author.agentId != nil }.sorted { $0.at > $1.at }
    }
}

private struct ActivityList: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var selected: WorkState
    let today: Bool
    init(initial: WorkState) { _selected = State(initialValue: initial); today = initial == .done }
    var body: some View {
        let rows = store.recentWork.filter {
            (selected == .all || WorkState.of($0) == selected) &&
            (!today || Calendar.current.isDateInToday(Date(timeIntervalSince1970: $0.at / 1000)))
        }
        NavigationStack {
            ScrollView {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        ForEach(WorkState.allCases) { f in
                            Chip(title: f.label, selected: f == selected) { selected = f }
                        }
                    }.padding(.horizontal,20)
                }
                LazyVStack(spacing: 0) {
                    ForEach(rows) { m in
                        ActivityRow(message: m) { dismiss() }
                        Divider()
                    }
                    if rows.isEmpty { Text("Nenhuma atividade nesse filtro.").foregroundStyle(Theme.text2).padding(.top,40) }
                }.padding(20)
            }.background(Theme.bg)
                .navigationTitle(today ? "Atividade de hoje" : "Atividade")
                .toolbar { Button("Fechar") { dismiss() } }
        }
    }
}

private struct ActivityRow: View {
    @Environment(Store.self) private var store
    let message: Message
    var close: (() -> Void)? = nil
    var body: some View {
        let m = message, state = WorkState.of(m)
        let agent = store.agent(m.author.agentId)
        let step = m.run?.steps.last?.label
        Button {
            close?()
            store.openResult(m)
        } label: {
            HStack(spacing: 11) {
                AgentFace(agent: agent, size: 36)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 5) {
                        Text(agent?.name ?? "Tucano").font(.subheadline.weight(.bold))
                        Circle().fill(state.tint).frame(width: 6,height: 6)
                        Text(state.label).font(.caption.weight(.medium)).foregroundStyle(Theme.text2)
                        Spacer()
                        Text(Date(timeIntervalSince1970: m.at / 1000), style: .relative).font(.caption2).foregroundStyle(Theme.text3)
                    }.lineLimit(1)
                    Text((state == .active ? step : nil) ?? (m.text.isEmpty ? step ?? state.label : m.text))
                        .font(.subheadline).foregroundStyle(Theme.text2).lineLimit(2).multilineTextAlignment(.leading)
                }
            }.padding(.vertical,14).contentShape(Rectangle())
        }.buttonStyle(.plain)
    }
}
