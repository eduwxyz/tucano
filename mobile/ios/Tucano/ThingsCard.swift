import SwiftUI
import TucanoCore

extension Store {
    /// The things a message asked for, once whoever leads split them (Thing, in TucanoCore): none otherwise.
    func things(askedBy id: String) -> [Thing] {
        let replies = job(id)
        guard replies.contains(where: { $0.run?.asks.isEmpty == false }) else { return [] }
        return Thing.of(replies, asks: asks) { m in approvals.contains { $0.isPending && $0.messageId == m.id } }
    }

    /// What is told by a card of things and needn't be read again message by message: each request, what came of it, and
    /// the lead saying whom it asked. What waits on the person stays in sight.
    func backstage(_ messages: [Message]) -> Set<String> {
        // Only beside the card: where a colleague works, in a conversation of its own, its messages are all there is.
        let here = Set(messages.map(\.id))
        let jobs = Set(messages.compactMap { $0.run?.job }).filter { here.contains($0) && !things(askedBy: $0).isEmpty }
        guard !jobs.isEmpty else { return [] }
        let requests = Set(jobs.flatMap { job($0) }.flatMap { $0.run?.asks.map(\.id) ?? [] })
        return Set(messages.filter { m in
            guard let run = m.run, !run.needsMe else { return false }
            if let ask = run.ask, requests.contains(ask.id) { return true }
            if let handed = run.handed, requests.contains(handed) { return true }
            guard let job = run.job, jobs.contains(job) else { return false }
            return !run.asks.isEmpty && run.status == "done" && run.question == nil && run.questions.isEmpty
        }.map(\.id))
    }
}

/// Several things asked at once ("four videos"), followed on one card under the message that asked: a line each, with
/// who is on it and which of its parts are ready. A line opens what was made for that one alone.
struct ThingsCard: View {
    let message: Message
    let things: [Thing]
    var openThread: (() -> Void)?
    @Environment(Store.self) private var store
    @State private var opened: Opened?

    private struct Opened: Identifiable { let id: String }
    private var done: Int { things.filter { $0.state == .done }.count }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if things.count > 1 {
                HStack(spacing: 8) {
                    Text(done == things.count ? String(localized: "\(done) prontos") : String(localized: "\(done) de \(things.count) prontos"))
                        .font(.system(size: 15, weight: .bold, design: .rounded)).foregroundStyle(Theme.text2).monospacedDigit()
                        .contentTransition(.numericText())
                    Spacer()
                    progress
                }
                .padding(.horizontal, 16).padding(.top, 14).padding(.bottom, 4)
            }
            ForEach(things) { t in
                Button { UISelectionFeedbackGenerator().selectionChanged(); opened = Opened(id: t.id) } label: { ThingRow(thing: t, title: title(t)) }
                    .buttonStyle(RowPress())
                if t.id != things.last?.id { Rectangle().fill(Theme.border).frame(height: 0.5).padding(.leading, 60) }
            }
            if let openThread, let last = store.lastReply(to: message.id) {
                Rectangle().fill(Theme.border).frame(height: 0.5)
                Button(action: openThread) { conversation(last) }.buttonStyle(RowPress())
            }
        }
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .animation(.spring(duration: 0.35), value: things)
        .sheet(item: $opened) { o in
            ThingSheet(message: message, name: o.id, title: title(things.first { $0.id == o.id }))
        }
    }

    /// A segment per thing: filled once it is whole, half lit while someone is on it.
    private var progress: some View {
        HStack(spacing: 3) {
            ForEach(things) { t in
                Capsule().fill(t.state == .done ? Theme.good : t.state == .you ? Theme.warn : t.state == .failed ? Theme.danger : t.parts.contains { $0.isOver } ? Theme.good.opacity(0.35) : Theme.track)
                    .frame(width: things.count > 6 ? 8 : 16, height: 5)
            }
        }
        .accessibilityHidden(true)
    }

    private func title(_ t: Thing?) -> String {
        if let t, !t.name.isEmpty { return t.name }
        // The one thing the work is about goes by what was asked, without the name it was called by.
        let asked = message.text.replacingOccurrences(of: #"@\S+\s*"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        return asked.prefix(1).uppercased() + String(asked.dropFirst())
    }

    /// The conversation about it: whoever leads, and the last thing said.
    private func conversation(_ last: Message) -> some View {
        let words = store.thread(message.id).last { m in m.run?.handed == nil && m.run?.ask == nil && !m.text.isEmpty && !(m.run.map { !$0.asks.isEmpty } ?? false) }
        let who = store.agent(words?.author.agentId)
        return HStack(spacing: 10) {
            if let words {
                if let who { AgentFace(agent: who, size: 22) }
                Text(words.text.replacingOccurrences(of: #"(?m)^\s*[-•]\s+|[*_`#>]"#, with: "", options: .regularExpression).replacingOccurrences(of: "\n", with: " "))
                    .font(.system(size: 14)).foregroundStyle(Theme.text2).lineLimit(2).multilineTextAlignment(.leading)
            } else {
                Text("Abrir a conversa").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.actionText)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold)).foregroundStyle(Theme.text3)
        }
        .padding(.horizontal, 16).padding(.vertical, 12).frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// A row that dims while it is pressed, as a list's does.
private struct RowPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Theme.chip.opacity(0.6) : .clear)
    }
}

private struct ThingRow: View {
    let thing: Thing
    let title: String
    @Environment(Store.self) private var store

    var body: some View {
        HStack(spacing: 14) {
            mark.frame(width: 30, height: 30)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.text).lineLimit(1)
                line.font(.system(size: 13)).lineLimit(2).multilineTextAlignment(.leading)
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold)).foregroundStyle(Theme.text3)
        }
        .padding(.horizontal, 16).padding(.vertical, 12)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre o que foi feito")
    }

    /// Who has it right now; once whole, a mark.
    @ViewBuilder private var mark: some View {
        switch thing.state {
        case .done: badge("checkmark", Theme.good)
        case .failed: badge("xmark", Theme.danger)
        case .stopped: badge("pause.fill", Theme.text3)
        default:
            let on = thing.parts.first { $0.state == .you || $0.state == .now }
            AgentFace(agent: store.agent(on?.agentId ?? (thing.state == .now ? thing.parts.last?.agentId : thing.leadId)), size: 30, working: on?.state == .now)
        }
    }

    private func badge(_ icon: String, _ color: Color) -> some View {
        Image(systemName: icon).font(.system(size: 13, weight: .heavy)).foregroundStyle(color)
            .frame(width: 30, height: 30).background(color.opacity(0.14), in: Circle())
            .transition(.scale.combined(with: .opacity))
    }

    /// Its parts as they stand: the ready ones ticked, the ones being made in the color of work.
    private var line: Text {
        thing.parts.enumerated().reduce(Text(verbatim: "")) { all, x in
            let (i, p) = x
            let name = p.name.isEmpty ? store.agent(p.agentId)?.name ?? String(localized: "Agente") : p.name
            let part: Text = switch p.state {
            case .done: (thing.state == .done ? Text(verbatim: "") : Text(Image(systemName: "checkmark")).font(.system(size: 10, weight: .heavy)).foregroundStyle(Theme.good) + Text(verbatim: " ")) + Text(verbatim: name).foregroundStyle(Theme.text2)
            case .now: Text(verbatim: name).fontWeight(.semibold).foregroundStyle(Theme.actionText)
            case .queued: Text(verbatim: name).foregroundStyle(Theme.text3)
            case .you: Text("\(name): esperando você").fontWeight(.semibold).foregroundStyle(Theme.warn)
            case .failed: Text("\(name): não terminou").foregroundStyle(Theme.danger)
            case .stopped: Text("\(name): parado").foregroundStyle(Theme.text3)
            }
            return i == 0 ? all + part : all + Text(verbatim: "  ·  ").foregroundStyle(Theme.text3) + part
        }
    }
}

/// What was made for one of the things, part by part.
private struct ThingSheet: View {
    let message: Message
    let name: String
    let title: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var picked: String?

    var body: some View {
        let thing = store.things(askedBy: message.id).first { $0.name == name }
        let parts = thing?.parts ?? []
        // The part to look at first: one that waits on the person, or the newest that is ready.
        let part = parts.first { $0.id == picked } ?? parts.first { $0.state == .you } ?? parts.last { $0.state == .done } ?? parts.first
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                Text(title).font(.display(24)).foregroundStyle(Theme.text).lineLimit(3)
                Spacer(minLength: 12)
                Button { dismiss() } label: {
                    Image(systemName: "xmark").font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.text2).frame(width: 30, height: 30).background(Theme.chip, in: Circle())
                }
                .buttonStyle(.plain).accessibilityLabel("Fechar")
            }
            .padding(.horizontal, 20).padding(.top, 24)
            if parts.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) { ForEach(parts) { p in tab(p, on: p.id == part?.id) } }.padding(.horizontal, 20)
                }
                .padding(.top, 16)
            }
            if let part { ScrollView { content(part).padding(20) }.id(part.id) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Theme.bg)
        .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }

    private func label(_ p: Thing.Part) -> String { p.name.isEmpty ? store.agent(p.agentId)?.name ?? String(localized: "Agente") : p.name }

    private func tab(_ p: Thing.Part, on: Bool) -> some View {
        Button { UISelectionFeedbackGenerator().selectionChanged(); picked = p.id } label: {
            HStack(spacing: 6) {
                if p.state == .done { Image(systemName: "checkmark").font(.system(size: 10, weight: .heavy)) } else if p.state == .now { Circle().fill(on ? Theme.onInk : Theme.accent).frame(width: 6, height: 6) } else if p.state == .you { Circle().fill(Theme.warn).frame(width: 6, height: 6) }
                Text(label(p)).font(.system(size: 14, weight: .semibold))
            }
            .foregroundStyle(on ? Theme.onInk : Theme.text2)
            .padding(.horizontal, 14).frame(minHeight: 36)
            .background(on ? Theme.ink : Theme.chip, in: Capsule())
        }
        .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
    }

    @ViewBuilder private func content(_ p: Thing.Part) -> some View {
        let agent = store.agent(p.agentId)
        let replies = store.job(message.id).filter { $0.run?.handed == p.id }
        let reply = replies.last
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 10) {
                AgentFace(agent: agent, size: 32, working: p.state == .now)
                VStack(alignment: .leading, spacing: 1) {
                    Text(agent?.name ?? String(localized: "Agente")).font(.system(size: 15, weight: .bold)).foregroundStyle(Theme.text)
                    Text(says(p, reply)).font(.system(size: 13)).foregroundStyle(p.state == .you ? Theme.warn : p.state == .failed ? Theme.danger : Theme.text3).lineLimit(1)
                }
            }
            ForEach(replies) { m in
                let made = store.artifacts(of: m.id)
                if !made.isEmpty { ArtifactStrip(artifacts: made) }
            }
            if let reply {
                let text = store.live(reply).text
                if !text.isEmpty { MarkdownView(text: text, size: 16).foregroundStyle(Theme.text) }
                if let e = reply.run?.error { Text(e).font(.callout).foregroundStyle(Theme.danger) }
                if let a = store.approvals.first(where: { $0.isPending && $0.messageId == reply.id }) { ApprovalCard(approval: a) }
            }
            if reply != nil, store.place(p.ref.conversationId) != nil {
                Button { dismiss(); store.open(p.ref) } label: {
                    Label("Abrir a conversa", systemImage: "bubble.left.and.bubble.right").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.actionText).frame(minHeight: 44)
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func says(_ p: Thing.Part, _ reply: Message?) -> String {
        switch p.state {
        case .queued: String(localized: "Na fila")
        case .now: reply?.run?.steps.last { $0.status == "running" }.map { [$0.label, $0.detail].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ") } ?? String(localized: "Trabalhando")
        case .you: String(localized: "Esperando você")
        case .done: String(localized: "Pronto")
        case .failed: String(localized: "Não terminou")
        case .stopped: String(localized: "Parado")
        }
    }
}
