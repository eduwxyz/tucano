import SwiftUI
import TucanoCore
import UIKit

/// An agent's face: the Tuca's toucan, its picture, its drawn character on a wash of its color, or
/// Tucano's own face (two eyes on its color). While it works, the character thinks and a ring turns.
struct AgentFace: View {
    let agent: Agent?
    var size: CGFloat = 36
    var working = false
    var asks = false

    var body: some View {
        let id = Plush.avatarId(agent?.avatar)
        let inPlush = agent != nil && picture == nil && agent?.kind != "tuca" && agent?.avatarFinish == .felt && Plush.has(id)
        let isDrawn = agent != nil && picture == nil && agent?.kind != "tuca" && agent?.avatar != nil && (agent?.avatarFinish != nil || id != "tucano-face")
        Group {
            if inPlush, let a = agent {
                DrawnAgent(agent: a, live: (working || asks) && size >= 28, mood: working ? "thinking" : "idle", asks: asks)
                    .padding(-size * 0.09)
                    .frame(width: size, height: size)
                    .overlay { if working { WorkingRing(color: tint, corner: size * 0.36).padding(-4) } }
            } else {
                ZStack {
                    if agent?.kind == "tuca" {
                        Image("Toucan").resizable().scaledToFill().scaleEffect(1.24)
                    } else if let image = picture {
                        Image(uiImage: image).resizable().scaledToFill()
                    } else if isDrawn, let a = agent {
                        LinearGradient(colors: [tint.opacity(0.30), tint.opacity(0.10)], startPoint: .topLeading, endPoint: .bottomTrailing)
                        DrawnAgent(agent: a, live: working && size >= 28, mood: working ? "thinking" : "idle").padding(size * 0.09)
                    } else {
                        LinearGradient(colors: [tint, tint.opacity(0.78)], startPoint: .topLeading, endPoint: .bottomTrailing)
                        HStack(spacing: size * 0.16) { eye; eye }.offset(y: -size * 0.04)
                    }
                }
                .frame(width: size, height: size)
                .clipShape(RoundedRectangle(cornerRadius: size * 0.3, style: .continuous))
                .overlay { if working { WorkingRing(color: tint, corner: size * 0.36).padding(-4) } }
            }
        }
        .accessibilityLabel(agent?.name ?? String(localized: "Agente"))
    }

    private var tint: Color { Theme.agent(agent?.color ?? "graphite", custom: agent?.customColor) }

    private var eye: some View {
        RoundedRectangle(cornerRadius: size * 0.06, style: .continuous).fill(.white).frame(width: size * 0.13, height: size * 0.22)
    }

    private var picture: UIImage? {
        guard let p = agent?.picture, let comma = p.firstIndex(of: ","), let data = Data(base64Encoded: String(p[p.index(after: comma)...])) else { return nil }
        return UIImage(data: data)
    }
}

/// A ring that turns around whoever's working: the toucan's orange chasing the agent's color.
struct WorkingRing: View {
    var color: Color? = nil
    var corner: CGFloat = 14
    var width: CGFloat = 2.5
    @State private var turn = false

    var body: some View {
        let tint = color ?? Theme.accent
        RoundedRectangle(cornerRadius: corner, style: .continuous)
            .strokeBorder(AngularGradient(colors: [Theme.accent, tint, Theme.accent.opacity(0.1), Theme.accent], center: .center, angle: .degrees(turn ? 360 : 0)), lineWidth: width)
            .onAppear { withAnimation(.linear(duration: 1.6).repeatForever(autoreverses: false)) { turn = true } }
    }
}

/// Several faces, overlapping, as a group shows: a channel's members.
struct FaceStack: View {
    let agents: [Agent]
    var size: CGFloat = 26
    var max = 3
    var ring: Color? = nil

    var body: some View {
        let edge = ring ?? Theme.panel
        HStack(spacing: -size * 0.38) {
            ForEach(agents.prefix(max)) { a in
                AgentFace(agent: a, size: size)
                    .overlay(RoundedRectangle(cornerRadius: size * 0.3, style: .continuous).strokeBorder(edge, lineWidth: 2).padding(-1))
            }
            if agents.count > max {
                Text("+\(agents.count - max)").font(.system(size: size * 0.36, weight: .bold)).foregroundStyle(Theme.text2)
                    .frame(width: size, height: size).background(Theme.border, in: RoundedRectangle(cornerRadius: size * 0.3, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: size * 0.3, style: .continuous).strokeBorder(edge, lineWidth: 2).padding(-1))
            }
        }
    }
}

/// A reply or a page, in blocks: headings, lists, quotes, code, tables. [[Wiki]] links open the wiki.
struct MarkdownView: View {
    let text: String
    var size: CGFloat = 16
    var links: Color? = nil
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(Markdown.blocks(text).enumerated()), id: \.offset) { _, block in
                view(for: block)
            }
        }
        .textSelection(.enabled)
        .tint(links ?? Theme.accent)
    }

    @ViewBuilder private func view(for block: Block) -> some View {
        switch block {
        case .heading(let level, let t):
            inline(t).font(.system(size: size + (level == 1 ? 6 : level == 2 ? 3 : 1), weight: .bold)).padding(.top, 4)
        case .paragraph(let t):
            inline(t).font(.system(size: size)).lineSpacing(3)
        case .bullet(let t, let n):
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(n.map { "\($0)." } ?? "•").foregroundStyle(Theme.text3).monospacedDigit()
                inline(t).font(.system(size: size)).lineSpacing(3)
            }
        case .quote(let t):
            inline(t).font(.system(size: size)).foregroundStyle(Theme.text2)
                .padding(.leading, 12).overlay(alignment: .leading) { Capsule().fill(Theme.border).frame(width: 3) }
        case .code(let t, _):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(t).font(.system(size: size - 3, design: .monospaced)).padding(12)
            }
            .background(Theme.bg, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        case .table(let rows):
            ScrollView(.horizontal, showsIndicators: false) {
                Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                    ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                        GridRow { ForEach(Array(row.enumerated()), id: \.offset) { _, cell in inline(cell).font(.system(size: size - 2, weight: i == 0 ? .semibold : .regular)) } }
                        if i == 0 { Divider() }
                    }
                }
                .padding(12)
            }
            .background(Theme.bg, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        case .rule:
            Divider()
        }
    }

    private func inline(_ t: String) -> Text {
        let source = Markdown.wikiLinks(t)
        let attributed = (try? AttributedString(markdown: source, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(source)
        return Text(attributed)
    }
}

/// A small colored label: what state something is in.
struct Pill: View {
    let text: String
    var color: Color? = nil
    var body: some View {
        let tint = color ?? Theme.text2
        Text(text).font(.caption.weight(.semibold)).foregroundStyle(tint)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(tint.opacity(0.12), in: Capsule())
    }
}

/// "Writing…", as a chat says it: three dots hopping in a bubble, and what it's doing now.
struct TypingBubble: View {
    var label: String? = nil
    @State private var hop = false
    var body: some View {
        HStack(spacing: 10) {
            HStack(spacing: 5) {
                ForEach(0..<3) { i in
                    Circle().fill(Theme.text3).frame(width: 7, height: 7)
                        .offset(y: hop ? -3 : 2)
                        .animation(.easeInOut(duration: 0.42).repeatForever().delay(Double(i) * 0.14), value: hop)
                }
            }
            if let label { Text(label).font(.subheadline).foregroundStyle(Theme.text2).lineLimit(1).contentTransition(.opacity) }
        }
        .padding(.horizontal, 16).padding(.vertical, 14)
        .background(Theme.panel, in: Bubble(mine: false))
        .onAppear { hop = true }
    }
}

/// A chat bubble: round, with the bottom corner by the speaker tighter (on the last of a group).
struct Bubble: InsettableShape {
    var mine: Bool
    var tail = true
    var inset: CGFloat = 0
    func path(in rect: CGRect) -> Path {
        let r: CGFloat = 22, t: CGFloat = tail ? 6 : 22
        return UnevenRoundedRectangle(topLeadingRadius: r, bottomLeadingRadius: mine ? r : t, bottomTrailingRadius: mine ? t : r, topTrailingRadius: r, style: .continuous)
            .path(in: rect.insetBy(dx: inset, dy: inset))
    }
    func inset(by amount: CGFloat) -> Bubble { var b = self; b.inset += amount; return b }
}

/// Dots that breathe while something works.
struct WorkingDots: View {
    @State private var on = false
    var body: some View {
        HStack(spacing: 3) {
            ForEach(0..<3) { i in
                Circle().fill(Theme.accent).frame(width: 5, height: 5)
                    .opacity(on ? 1 : 0.25)
                    .animation(.easeInOut(duration: 0.6).repeatForever().delay(Double(i) * 0.2), value: on)
            }
        }
        .onAppear { on = true }
    }
}

/// Approve by holding, for what can't be undone (an e-mail sent, a payment): a slip of the
/// thumb doesn't count. The ring fills in 1.2 s; letting go before resets it.
struct HoldToApprove: View {
    let action: () -> Void
    @State private var progress: CGFloat = 0
    @State private var holding = false

    var body: some View {
        ZStack(alignment: .leading) {
            Capsule().fill(Theme.danger.opacity(0.15))
            GeometryReader { g in Capsule().fill(Theme.danger).frame(width: g.size.width * progress) }
            Label(holding ? "Segure…" : "Segure pra aprovar", systemImage: "hand.tap.fill")
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(progress > 0.5 ? .white : Theme.danger)
                .frame(maxWidth: .infinity)
        }
        .frame(height: 58)
        .clipShape(Capsule())
        .contentShape(Capsule())
        .onLongPressGesture(minimumDuration: 1.2, maximumDistance: 40) {
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            action()
        } onPressingChanged: { pressing in
            holding = pressing
            if pressing { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
            withAnimation(pressing ? .linear(duration: 1.2) : .spring(duration: 0.3)) { progress = pressing ? 1 : 0 }
        }
        // VoiceOver: a double tap, said plainly what it does.
        .accessibilityElement()
        .accessibilityLabel(String(localized: "Segure pra aprovar"))
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { action() }
    }
}

/// An agent asking to do something, small: who wants what, and a tap opens the decision
/// (ApprovalSheet). In a conversation's reply, and in the list of what needs you.
struct ApprovalCard: View {
    let approval: Approval
    @Environment(Store.self) private var store
    @State private var deciding = false
    @State private var refusing = false

    var body: some View {
        let agent = store.agent(approval.agentId)
        VStack(alignment: .leading, spacing: 12) {
            Button { refusing = false; deciding = true } label: {
                HStack(alignment: .top, spacing: 12) {
                    AgentFace(agent: agent, size: 36)
                    VStack(alignment: .leading, spacing: 3) {
                        Text("\(agent?.name ?? String(localized: "Um agente")) quer \(approval.toolWords)").font(.system(size: 16, weight: .bold)).foregroundStyle(Theme.text)
                            .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                        Text(approval.why.ifEmpty(approval.connectorName)).font(.system(size: 14)).foregroundStyle(Theme.text2).lineLimit(2).multilineTextAlignment(.leading)
                    }
                    Spacer(minLength: 0)
                    if approval.highRisk { Image(systemName: "exclamationmark.shield.fill").foregroundStyle(Theme.danger).accessibilityLabel(String(localized: "alto risco")) }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            HStack(spacing: 8) {
                Button { refusing = true; deciding = true } label: { Text("Recusar").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.danger).frame(maxWidth: .infinity, minHeight: 44).background(Theme.chip, in: Capsule()) }
                    .buttonStyle(.plain)
                Button { refusing = false; deciding = true } label: { Text("Ver e aprovar").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.onInk).frame(maxWidth: .infinity, minHeight: 44).background(Theme.ink, in: Capsule()) }
                    .buttonStyle(.plain)
            }
        }
        .card()
        .sheet(isPresented: $deciding) { ApprovalSheet(approval: approval, refusingAtStart: refusing).environment(store) }
    }
}
