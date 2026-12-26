import SwiftUI
import TucanoCore

// Who answers to whom (TucanoCore's Org), and what is under way: a board that zooms and moves, me at
// the top, each agent's face over those who answer to it, a line for each, lit while work travels it.
// Each tree is a sector, tinted behind its branch under its name: a tap on the name says what the
// sector solves, and a request between two sectors is a dashed line between their heads.
// A face held and carried onto another changes whom it answers to. A tap on an agent opens
// what there is to know and change about it; the field at the bottom asks whoever is at the top (or
// the agent picked) something without leaving. Around a conversation, the marks of handed work: what
// a reply asked of whom, where a request's answer goes, and the answer that came back, folded.

/// The way in, on top of the team's cards.
struct OrgEntry: View {
    @Environment(Store.self) private var store

    var body: some View {
        let open = store.openAsks.count
        HStack(spacing: 14) {
            Image(systemName: "point.3.connected.trianglepath.dotted").font(.system(size: 20, weight: .bold)).foregroundStyle(Theme.onInk)
                .frame(width: 46, height: 46).background(Theme.ink, in: RoundedRectangle(cornerRadius: 15, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text("Organograma").font(.display(18, .black)).foregroundStyle(Theme.text)
                Text(open == 0 ? String(localized: "Quem responde a quem") : open == 1 ? String(localized: "1 pedido em andamento") : String(localized: "\(open) pedidos em andamento"))
                    .font(.system(size: 13, weight: open == 0 ? .regular : .semibold)).foregroundStyle(open == 0 ? Theme.text2 : Theme.actionText)
            }
            Spacer()
            Image(systemName: "chevron.right").font(.footnote.weight(.bold)).foregroundStyle(Theme.text3)
        }
        .padding(14)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

struct OrgScreen: View {
    @Environment(Store.self) private var store
    @State private var picked: Agent?
    @State private var sector: Agent? // the head of the sector whose name was tapped
    @State private var target: String? // the agent the field at the bottom talks to; unset: whoever is at the top
    @State private var text = ""
    @State private var sending = false
    @State private var undo: Undo?
    @FocusState private var typing: Bool
    // How the board is seen: zoomed and moved, with what the fingers are doing right now on top.
    @State private var zoom: CGFloat = 1
    @State private var pinch: CGFloat = 1
    @State private var pan: CGSize = .zero
    @State private var drag: CGSize = .zero
    @State private var room: CGSize = .zero
    @State private var mine = false // I zoomed or moved it: it stays as I left it
    // A face held and carried to whoever it will answer to.
    @State private var carried: String?
    @State private var carriedAt: CGPoint = .zero
    @State private var over: String?

    /// The last change to who answers to whom: what it was, in words, and how each one stood before.
    struct Undo: Equatable {
        var text: String
        var was: [Was]
        struct Was: Equatable { var id: String; var boss: String? }
    }

    private static let cell = CGSize(width: 98, height: 134)
    private static let face: CGFloat = 54
    private static let pad: CGFloat = 30
    private static let foot: CGFloat = 62
    private static let node = CGSize(width: 94, height: 94) // a face, a name and a line of what it's up to
    private static let tag: CGFloat = 20 // how far over its head's face a sector's box starts: its name sits on that edge

    private var board: Org.Board { Org.board(store.agents) }
    /// Whoever the field at the bottom asks: the agent picked, or the entry point, or whoever is at the top.
    private var asked: Agent? { store.agent(target).flatMap { $0.isTeam ? $0 : nil } ?? Org.entries(in: store.agents).first ?? store.team.first { a in board.lines.contains { $0.from == Org.me && $0.to == a.id } } }

    var body: some View {
        let b = board
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Organograma").font(.display(34, .black)).foregroundStyle(Theme.text)
                Text(lede(b)).font(.system(size: 15)).foregroundStyle(Theme.text2)
            }
            .padding(.horizontal, 20).padding(.top, 8)
            if !store.openAsks.isEmpty { now.padding(.top, 14) }
            if b.lines.isEmpty { start.padding(.horizontal, 20).padding(.top, 16) }

            GeometryReader { geo in
                let size = Self.size(of: b)
                content(b, size)
                    .frame(width: size.width, height: size.height)
                    .coordinateSpace(.named("board"))
                    .scaleEffect(zoom * pinch)
                    .offset(x: pan.width + drag.width, y: pan.height + drag.height)
                    .frame(width: geo.size.width, height: geo.size.height)
                    .contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 6).onChanged { drag = $0.translation }.onEnded { v in pan.width += v.translation.width; pan.height += v.translation.height; drag = .zero; mine = true })
                    .simultaneousGesture(MagnifyGesture().onChanged { pinch = $0.magnification }.onEnded { v in zoom = min(max(zoom * v.magnification, 0.35), 2.2); pinch = 1; mine = true })
                    .onTapGesture(count: 2) { fit(b) }
                    .clipped()
                    .onAppear { room = geo.size; fit(b) }
                    .onChange(of: geo.size) { room = geo.size; if !mine { fit(b) } }
                    .onChange(of: [b.width, Double(b.rows)]) { if !mine { fit(b) } }
            }
            .overlay(alignment: .bottomTrailing) { tools(b).padding(12) }
            .overlay(alignment: .bottomLeading) {
                if store.isAdmin, b.spots.count > 2 {
                    Text(carried == nil ? "Segure um agente e leve até outro pra mudar a quem ele responde" : "Solte sobre quem ele vai responder (em você: ninguém)")
                        .font(.system(size: 11, weight: carried == nil ? .regular : .semibold)).foregroundStyle(carried == nil ? Theme.text3 : Theme.actionText)
                        .frame(maxWidth: 190, alignment: .leading).padding(.leading, 16).padding(.bottom, 14)
                }
            }
        }
        .background(Theme.bg)
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom, spacing: 0) { if let a = asked { askBar(a) } }
        .overlay(alignment: .top) { if let u = undo { undoBanner(u) } }
        .animation(.spring(duration: 0.35), value: undo)
        .sheet(item: $picked) { a in
            OrgSheet(agentId: a.id, change: { boss in Task { await move([a.id], to: boss) } }, ask: { target = a.id; picked = nil; typing = true })
                .presentationDetents([.fraction(0.72), .large]).presentationDragIndicator(.visible)
        }
        .sheet(item: $sector) { h in
            SectorSheet(headId: h.id).presentationDetents([.fraction(0.72), .large]).presentationDragIndicator(.visible)
        }
    }

    private func lede(_ b: Org.Board) -> String {
        guard !b.lines.isEmpty else { return String(localized: "Quem responde a quem, e o que está andando agora.") }
        let inTree = Set(b.lines.map(\.to)).count
        let levels = Int(b.lines.compactMap { b.spots[$0.to]?.y }.max() ?? 1)
        let agents = inTree == 1 ? String(localized: "1 agente") : String(localized: "\(inTree) agentes")
        let deep = levels == 1 ? String(localized: "1 nível") : String(localized: "\(levels) níveis")
        let heads = Org.heads(in: store.agents).count
        let sectors = heads == 1 ? String(localized: "1 setor") : String(localized: "\(heads) setores")
        return "\(agents) · \(deep) · \(sectors)"
    }

    // MARK: the board

    private static func size(of b: Org.Board) -> CGSize {
        CGSize(width: b.width * cell.width + pad * 2, height: CGFloat(b.rows) * cell.height + pad * 2 - (cell.height - node.height))
    }
    /// The middle of someone's face, in the board's own points.
    private static func center(_ s: Org.Spot) -> CGPoint { CGPoint(x: pad + s.x * cell.width, y: pad + s.y * cell.height + face / 2) }

    /// Everything in sight, never larger than life.
    private func fit(_ b: Org.Board) {
        guard room.width > 0 else { return }
        let size = Self.size(of: b)
        withAnimation(.spring(duration: 0.35)) {
            // The bottom of the board holds the zoom and a word on how to rearrange: the faces stay clear of it.
            zoom = min(1, room.width / size.width, (room.height - Self.foot) / size.height)
            pan = CGSize(width: 0, height: -Self.foot / 2)
        }
        mine = false
    }

    /// The lines an open request travels, and which way: down while it's being done, up while a question waits.
    private var flows: [Org.Board.Line: Bool] {
        var out: [Org.Board.Line: Bool] = [:]
        for ask in store.openAsks {
            // Passed up: every line between the two, upward (straight to the sector's head it skips whoever is between).
            if Org.way(from: ask.from, to: ask.to, in: store.agents) == .up {
                let way = Org.path(from: ask.to, to: ask.from, in: store.agents)
                for (a, z) in zip(way, way.dropFirst()) { out[Org.Board.Line(from: a, to: z)] = true }
                continue
            }
            let way = Org.path(from: ask.from, to: ask.to, in: store.agents)
            for (a, z) in zip(way, way.dropFirst()) {
                let line = Org.Board.Line(from: a, to: z)
                out[line] = ask.asking != nil || (out[line] ?? false)
            }
            // Between colleagues: up to the agent both answer to, and down the other side.
            if way.isEmpty, let shared = Org.shared(ask.from, ask.to, in: store.agents) {
                let up = Org.Board.Line(from: shared, to: ask.asking == nil ? ask.from : ask.to)
                let down = Org.Board.Line(from: shared, to: ask.asking == nil ? ask.to : ask.from)
                out[up] = true
                out[down] = out[down] ?? false
            }
        }
        return out
    }

    /// The box behind a sector's whole branch, in the board's own points; nil while its head has no spot.
    private func zone(_ head: Agent, _ b: Org.Board) -> CGRect? {
        guard let top = b.spots[head.id] else { return nil }
        let spots = ([head] + Org.below(head.id, in: store.agents)).compactMap { b.spots[$0.id] }
        let xs = spots.map(\.x), ys = spots.map(\.y)
        let left = Self.pad + (xs.min()! - 0.5) * Self.cell.width + 3
        let right = Self.pad + (xs.max()! + 0.5) * Self.cell.width - 3
        let up = Self.center(top).y - Self.face / 2 - Self.tag
        let down = Self.pad + ys.max()! * Self.cell.height + Self.node.height + 4
        return CGRect(x: left, y: up, width: right - left, height: down - up)
    }

    /// The open requests between two sectors, each between two heads on the board.
    private func crossings(_ b: Org.Board) -> [Ask] {
        // From an entry point to a head right below it, the request travels the line already there, lit.
        store.openAsks.filter { ask in
            Org.way(from: ask.from, to: ask.to, in: store.agents) == .sector && b.spots[ask.from] != nil && b.spots[ask.to] != nil
                && store.agent(ask.to).flatMap { Org.boss(of: $0, in: store.agents) }?.id != ask.from
        }
    }

    private func content(_ b: Org.Board, _ size: CGSize) -> some View {
        let flows = flows
        let heads = Org.heads(in: store.agents)
        let zones: [(Agent, CGRect)] = heads.compactMap { h in zone(h, b).map { (h, $0) } }
        let crossings = crossings(b)
        return ZStack(alignment: .topLeading) {
            TimelineView(.animation(minimumInterval: 1 / 30, paused: flows.isEmpty && crossings.isEmpty)) { time in
                Canvas { g, _ in
                    let t = time.date.timeIntervalSinceReferenceDate
                    // Each sector, tinted behind its branch in its head's color.
                    for (h, r) in zones {
                        let box = Path(roundedRect: r, cornerRadius: 22, style: .continuous)
                        g.fill(box, with: .color(Theme.agentSoft(h.color, custom: h.customColor).opacity(0.6)))
                        g.stroke(box, with: .color(Theme.agent(h.color, custom: h.customColor).opacity(0.3)), lineWidth: 1)
                    }
                    // A request between sectors: a dashed arc from one head to the other, over their names.
                    for ask in crossings {
                        guard let from = b.spots[ask.from], let to = b.spots[ask.to] else { continue }
                        let a = Self.center(from), z = Self.center(to)
                        let right: CGFloat = z.x >= a.x ? 1 : -1
                        let start = CGPoint(x: a.x + right * (Self.face / 2 + 5), y: a.y - 6)
                        let end = CGPoint(x: z.x - right * (Self.face / 2 + 5), y: z.y - 6)
                        let c = CGPoint(x: (start.x + end.x) / 2, y: min(start.y, end.y) - 58)
                        var p = Path()
                        p.move(to: start)
                        p.addQuadCurve(to: end, control: c)
                        let up = ask.asking != nil
                        let tint = up ? Theme.warn : Theme.action
                        g.stroke(p, with: .color(tint), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, dash: [6, 7], dashPhase: CGFloat(t * (up ? 11 : -11))))
                        var u = CGFloat((t / 1.5).truncatingRemainder(dividingBy: 1))
                        if up { u = 1 - u }
                        let v = 1 - u
                        let x = v * v * start.x + 2 * v * u * c.x + u * u * end.x
                        let y = v * v * start.y + 2 * v * u * c.y + u * u * end.y
                        g.fill(Path(ellipseIn: CGRect(x: x - 5, y: y - 5, width: 10, height: 10)), with: .color(tint))
                    }
                    for line in b.lines {
                        guard let from = b.spots[line.from], let to = b.spots[line.to] else { continue }
                        let a = Self.center(from), z = Self.center(to)
                        let start = CGPoint(x: a.x, y: a.y + Self.node.height - Self.face / 2 - 2)
                        let end = CGPoint(x: z.x, y: z.y - Self.face / 2 - 7)
                        let bend = max(14, (end.y - start.y) / 2)
                        let c1 = CGPoint(x: start.x, y: start.y + bend), c2 = CGPoint(x: end.x, y: end.y - bend)
                        var p = Path()
                        p.move(to: start)
                        p.addCurve(to: end, control1: c1, control2: c2)
                        if let up = flows[line] {
                            let tint = up ? Theme.warn : Theme.action
                            g.stroke(p, with: .color(tint), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, dash: [2, 8], dashPhase: CGFloat(t * (up ? 11 : -11))))
                            // A dot running the way the work goes.
                            var u = CGFloat((t / 1.5).truncatingRemainder(dividingBy: 1))
                            if up { u = 1 - u }
                            let v = 1 - u
                            let x = v * v * v * start.x + 3 * v * v * u * c1.x + 3 * v * u * u * c2.x + u * u * u * end.x
                            let y = v * v * v * start.y + 3 * v * v * u * c1.y + 3 * v * u * u * c2.y + u * u * u * end.y
                            g.fill(Path(ellipseIn: CGRect(x: x - 5, y: y - 5, width: 10, height: 10)), with: .color(tint))
                        } else {
                            g.stroke(p, with: .color(Theme.track), style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: line.from == Org.me ? [1, 6] : []))
                        }
                    }
                }
            }
            .frame(width: size.width, height: size.height)
            .allowsHitTesting(false)

            // A sector's name, on the edge of its box over its head: the line from above runs into it.
            ForEach(zones, id: \.0.id) { h, r in
                // A tap like a face's (the board's own gestures let it through), on more room than the name takes.
                Text(Sector.name(h)).font(.system(size: 11, weight: .heavy)).foregroundStyle(Theme.agentText(h.color, custom: h.customColor)).lineLimit(1)
                    .padding(.horizontal, 9).frame(height: 21)
                    .background(Theme.bg, in: Capsule())
                    .background(Theme.agentSoft(h.color, custom: h.customColor), in: Capsule())
                    .overlay(Capsule().strokeBorder(Theme.agent(h.color, custom: h.customColor).opacity(0.45), lineWidth: 1))
                    .frame(maxWidth: max(r.width - 8, 60))
                    .padding(.horizontal, 6).padding(.vertical, 9)
                    .contentShape(Rectangle())
                    .onTapGesture { sector = h }
                    .position(x: r.midX, y: r.minY)
                    .opacity(carried == nil ? 1 : 0.4)
                    .zIndex(1)
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(.isButton)
                    .accessibilityIdentifier("setor")
                    .accessibilityHint(String(localized: "Ver o setor"))
            }
            if let s = b.spots[Org.me] { me.position(place(Org.me, s)) }
            ForEach(store.team) { a in
                if let s = b.spots[a.id] { node(a).position(place(a.id, s)).zIndex(carried == a.id ? 2 : 1) }
            }
        }
    }

    /// Where a node's box goes: its face's middle where the board says, unless it is being carried.
    private func place(_ id: String, _ s: Org.Spot) -> CGPoint {
        let c = carried == id ? carriedAt : Self.center(s)
        return CGPoint(x: c.x, y: c.y + (Self.node.height - Self.face) / 2)
    }

    private var me: some View {
        let goes = carried.map { lands($0, on: Org.me) } ?? false
        return VStack(spacing: 5) {
            Text(initials).font(.system(size: 19, weight: .heavy, design: .rounded)).foregroundStyle(over == Org.me ? Theme.onAction : Theme.onInk)
                .frame(width: Self.face, height: Self.face).background(over == Org.me ? Theme.action : Theme.ink, in: Circle())
                .overlay { if goes { Circle().strokeBorder(Theme.action, style: StrokeStyle(lineWidth: 2, dash: [5, 4])).padding(-6) } }
            Text(myName).font(.display(14, .black)).foregroundStyle(Theme.text).lineLimit(1)
            Spacer(minLength: 0)
        }
        .frame(width: Self.node.width, height: Self.node.height)
        .opacity(carried != nil && !goes ? 0.4 : 1)
        .accessibilityElement(children: .combine)
    }

    private var myName: String {
        let n = store.me?.name ?? store.settings.workspaceName
        return n.trimmingCharacters(in: .whitespaces).isEmpty ? String(localized: "Você") : n
    }
    private var initials: String { String(myName.split(separator: " ").prefix(2).compactMap(\.first)).uppercased() }

    private func node(_ a: Agent) -> some View {
        let state = OrgState(a, store)
        let entry = Org.entries(in: store.agents).contains { $0.id == a.id } // said under its name while it is idle
        let goes = carried.map { $0 != a.id && lands($0, on: a.id) } ?? false
        let held = carried == a.id
        return VStack(spacing: 5) {
            AgentFace(agent: a, size: Self.face, working: state.working && !held)
                .background { if over == a.id { RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Theme.accentSoft).padding(-9) } }
                .overlay { if goes { RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Theme.action, style: StrokeStyle(lineWidth: 2, dash: [5, 4])).padding(-7) } }
                .overlay { if target == a.id, carried == nil { RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Theme.ink, lineWidth: 2).padding(-5) } }
            Text(a.name).font(.display(14, .black)).foregroundStyle(Theme.text).lineLimit(1)
            Text(entry && !state.live ? String(localized: "porta de entrada") : state.brief).font(.system(size: 10.5, weight: state.live ? .semibold : .regular)).foregroundStyle(state.live ? state.tint : Theme.text3).lineLimit(1)
            Spacer(minLength: 0)
        }
        .frame(width: Self.node.width, height: Self.node.height)
        .contentShape(Rectangle())
        .scaleEffect(held ? 1.14 : 1)
        .shadow(color: .black.opacity(held ? 0.22 : 0), radius: 12, y: 6)
        .opacity(carried != nil && !held && !goes ? 0.4 : 1)
        .animation(.spring(duration: 0.25), value: held)
        .onTapGesture { picked = a }
        .gesture(carry(a), isEnabled: store.isAdmin)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    /// Held for a moment, a face comes off the board and goes wherever the finger does.
    private func carry(_ a: Agent) -> some Gesture {
        LongPressGesture(minimumDuration: 0.28).sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .named("board")))
            .onChanged { value in
                guard case .second(true, let d) = value else { return }
                if carried == nil {
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    carried = a.id
                    carriedAt = board.spots[a.id].map(Self.center) ?? .zero
                }
                guard let d else { return }
                carriedAt = d.location
                let b = board
                let near = b.spots.filter { $0.key != a.id }.min { hypot(Self.center($0.value).x - d.location.x, Self.center($0.value).y - d.location.y) < hypot(Self.center($1.value).x - d.location.x, Self.center($1.value).y - d.location.y) }
                let hit = near.flatMap { n in hypot(Self.center(n.value).x - d.location.x, Self.center(n.value).y - d.location.y) < 46 && lands(a.id, on: n.key) ? n.key : nil }
                if hit != over { if hit != nil { UISelectionFeedbackGenerator().selectionChanged() }; over = hit }
            }
            .onEnded { _ in
                let to = over
                withAnimation(.spring(duration: 0.35)) { carried = nil; over = nil }
                if let to { Task { await move([a.id], to: to == Org.me ? nil : to) } }
            }
    }

    /// Whether `id`, let go over `target`, comes to answer to it (over me: to no one).
    private func lands(_ id: String, on target: String) -> Bool {
        guard let a = store.agent(id) else { return false }
        if target == Org.me { return a.reportsTo != nil }
        return a.reportsTo != target && Org.bosses(for: id, in: store.agents).contains { $0.id == target }
    }

    private func tools(_ b: Org.Board) -> some View {
        HStack(spacing: 2) {
            Button { withAnimation(.spring(duration: 0.3)) { zoom = max(zoom / 1.25, 0.35) }; mine = true } label: { Image(systemName: "minus").frame(width: 34, height: 34) }
            Text("\(Int((zoom * pinch * 100).rounded()))%").font(.system(size: 12, weight: .bold)).monospacedDigit().frame(minWidth: 40)
            Button { withAnimation(.spring(duration: 0.3)) { zoom = min(zoom * 1.25, 2.2) }; mine = true } label: { Image(systemName: "plus").frame(width: 34, height: 34) }
            Button { fit(b) } label: { Image(systemName: "arrow.up.left.and.arrow.down.right").frame(width: 34, height: 34) }.accessibilityLabel("Ver tudo")
        }
        .font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.text2)
        .padding(.horizontal, 4)
        .background(Theme.panel, in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.border, lineWidth: 1))
    }

    // MARK: what is under way

    private var now: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Text("Agora").font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.text3)
                ForEach(store.openAsks) { ask in
                    Button { store.open(ask) } label: {
                        HStack(spacing: 6) {
                            Circle().fill(ask.asking == nil ? Theme.good : Theme.warn).frame(width: 7, height: 7)
                            AgentFace(agent: store.agent(ask.from), size: 20)
                            Image(systemName: "arrow.right").font(.system(size: 10, weight: .bold)).foregroundStyle(Theme.text3)
                            AgentFace(agent: store.agent(ask.to), size: 20)
                            switch Org.way(from: ask.from, to: ask.to, in: store.agents) {
                            case .sector: if let h = store.agent(ask.to) { Text(Sector.name(h)).font(.system(size: 12, weight: .heavy)).foregroundStyle(Theme.actionText) }
                            case .up: Text("(chefe)").font(.system(size: 12)).foregroundStyle(Theme.text3)
                            default: EmptyView()
                            }
                            Text(OrgState.snip(ask.text, 34)).font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.text)
                            Text(ask.asking == nil ? When.ago(ask.createdAt) : String(localized: "pergunta esperando")).font(.system(size: 12)).foregroundStyle(Theme.text3)
                        }
                        .padding(.horizontal, 11).frame(height: 38)
                        .background(Theme.panel, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 20)
        }
    }

    // MARK: no line yet

    private var start: some View {
        let agents = store.team
        return VStack(alignment: .leading, spacing: 10) {
            Text("Fale com um só. Ele divide o trabalho.").font(.display(21, .black)).foregroundStyle(Theme.text)
            Text("Escolha quem fica no topo. Você pede a ele, ele passa a parte de cada um, junta as respostas e te devolve pronto.")
                .font(.system(size: 14)).foregroundStyle(Theme.text2).fixedSize(horizontal: false, vertical: true)
            if !store.isAdmin {
                Text("Só um admin monta o organograma.").font(.footnote).foregroundStyle(Theme.text3)
            } else if agents.count > 1 {
                Text("Quem fica no topo?").font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.text).padding(.top, 2)
                Flow(spacing: 8) {
                    ForEach(agents) { a in
                        Button {
                            Task { await move(agents.filter { $0.id != a.id && $0.reportsTo == nil }.map(\.id), to: a.id, said: String(localized: "Todos respondem a \(a.name) agora.")) }
                        } label: {
                            HStack(spacing: 8) {
                                AgentFace(agent: a, size: 24)
                                Text(a.name).font(.system(size: 14, weight: .bold)).foregroundStyle(Theme.text)
                            }
                            .padding(.leading, 7).padding(.trailing, 13).frame(height: 40)
                            .background(Theme.chip, in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityHint(String(localized: "Os outros passam a responder a \(a.name)"))
                    }
                }
            }
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
    }

    // MARK: asking, changing, taking back

    private func askBar(_ a: Agent) -> some View {
        HStack(spacing: 10) {
            AgentFace(agent: a, size: 30, working: store.isWorking(a.id))
            TextField(String(localized: "Pedir algo a \(a.name)…"), text: $text, axis: .vertical).lineLimit(1...4).focused($typing)
                .font(.system(size: 16)).foregroundStyle(Theme.text)
            Button { Task { await send(a) } } label: {
                Image(systemName: "arrow.up").font(.system(size: 15, weight: .heavy)).foregroundStyle(canSend ? Theme.onAction : .white)
                    .frame(width: 34, height: 34).background(canSend ? Theme.action : Theme.track, in: Circle())
            }
            .buttonStyle(.plain).disabled(!canSend)
            .accessibilityLabel(String(localized: "Enviar na conversa com \(a.name)"))
        }
        .padding(.leading, 10).padding(.trailing, 8).padding(.vertical, 8)
        .background(Theme.panel, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous).strokeBorder(typing ? Theme.ink : Theme.border, lineWidth: typing ? 1.5 : 1))
        .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 8)
        .background(Theme.bg)
    }

    private var canSend: Bool { !sending && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private func send(_ a: Agent) async {
        let what = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !what.isEmpty else { return }
        sending = true
        defer { sending = false }
        guard let dm = await store.dm(with: a) else { return }
        if await store.send(what, to: dm) {
            text = ""
            typing = false
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            store.notice = String(localized: "Enviado a \(a.name)")
        }
    }

    /// One change (several agents at once, from the start's pick), which can be taken back for a moment.
    private func move(_ ids: [String], to boss: String?, said: String? = nil) async {
        var was: [Undo.Was] = []
        for id in ids {
            guard let a = store.agent(id), a.reportsTo != boss else { continue }
            do {
                try await store.setBoss(a, boss)
                was.append(.init(id: id, boss: a.reportsTo))
            } catch { store.problem = error.localizedDescription }
        }
        guard let first = was.first, let who = store.agent(first.id)?.name else { return }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        let text = said ?? (store.agent(boss).map { String(localized: "\(who) agora responde a \($0.name).") } ?? String(localized: "\(who) não responde mais a ninguém."))
        let change = Undo(text: text, was: was)
        undo = change
        try? await Task.sleep(nanoseconds: 9_000_000_000)
        if undo == change { undo = nil }
    }

    private func takeBack(_ u: Undo) async {
        undo = nil
        // Latest first, so a line that depended on another is undone before it.
        for w in u.was.reversed() {
            guard let a = store.agent(w.id) else { continue }
            do { try await store.setBoss(a, w.boss) } catch { store.problem = error.localizedDescription }
        }
    }

    private func undoBanner(_ u: Undo) -> some View {
        HStack(spacing: 12) {
            Text(u.text).font(.footnote.weight(.semibold)).foregroundStyle(Theme.onInk).lineLimit(2)
            Button("Desfazer") { Task { await takeBack(u) } }.font(.footnote.weight(.heavy)).foregroundStyle(Theme.onInk).underline()
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(Theme.ink, in: Capsule())
        .padding(.top, 6).padding(.horizontal, 20)
        .transition(.move(edge: .top).combined(with: .opacity))
    }
}

/// One line of what an agent is up to: waiting on an answer, what it is doing this second, what it
/// has to do, what it asked for, or where its work arrives.
@MainActor
struct OrgState {
    var line: String
    var brief: String // the same in a word or two, for under a face on the board
    var tint: Color
    var live: Bool
    var working: Bool

    init(_ a: Agent, _ store: Store) {
        let open = store.openAsks
        let doing = open.filter { $0.to == a.id }
        let asked = open.filter { $0.from == a.id }.count
        let run = store.activeRun(of: a.id)
        let boss = Org.boss(of: a, in: store.agents)?.name
        working = run != nil
        if doing.contains(where: { $0.asking != nil }) {
            line = boss.map { String(localized: "esperando \($0)") } ?? String(localized: "esperando resposta"); tint = Theme.warn; live = true
            brief = String(localized: "esperando")
        } else if let run {
            let step = run.steps.last(where: { $0.status == "running" }) ?? run.steps.last
            let said = step.map { [$0.label, $0.detail].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ": ") } ?? ""
            line = said.isEmpty ? String(localized: "trabalhando agora") : Self.snip(said, 44); tint = Theme.actionText; live = true
            brief = step.map { Self.snip($0.label, 14) } ?? String(localized: "trabalhando")
        } else if let first = doing.first {
            line = Self.snip(first.text, 44); tint = Theme.actionText; live = true
            brief = String(localized: "tem um pedido")
        } else if asked > 0 {
            line = asked == 1 ? String(localized: "1 pedido com o time") : String(localized: "\(asked) pedidos com o time"); tint = Theme.actionText; live = true
            brief = asked == 1 ? String(localized: "1 pedido") : String(localized: "\(asked) pedidos")
        } else {
            let channels = store.conversations.filter { $0.isChannel && $0.members.contains(a.id) }
            line = channels.first.map { "#\($0.name)" + (channels.count > 1 ? " +\(channels.count - 1)" : "") } ?? String(localized: "disponível")
            brief = channels.first.map { Self.snip("#\($0.name)", 13) } ?? String(localized: "disponível")
            tint = Theme.track; live = false
        }
    }

    static func snip(_ text: String, _ max: Int) -> String {
        let one = text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        return one.count > max ? String(one.prefix(max - 1)) + "…" : one
    }
}

/// What there is to know and change about one agent of the tree.
struct OrgSheet: View {
    let agentId: String
    var change: (String?) -> Void
    var ask: () -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        if let a = store.agent(agentId) {
            let state = OrgState(a, store)
            let below = Org.direct(a.id, in: store.agents)
            let reach = Org.below(a.id, in: store.agents).count
            let channels = store.conversations.filter { $0.isChannel && $0.members.contains(a.id) }
            let open = store.openAsks.filter { $0.to == a.id || $0.from == a.id }
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    HStack(spacing: 14) {
                        AgentFace(agent: a, size: 60, working: state.working)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(a.name).font(.display(26, .black)).foregroundStyle(Theme.text)
                            Text(a.role.isEmpty ? "@\(a.handle)" : a.role).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.agentText(a.color, custom: a.customColor))
                        }
                    }
                    if state.live {
                        HStack(spacing: 8) {
                            Circle().fill(state.tint).frame(width: 7, height: 7)
                            Text(state.line).font(.system(size: 14, weight: .semibold)).foregroundStyle(state.tint).lineLimit(2)
                        }
                        .padding(.horizontal, 14).padding(.vertical, 10).frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.accentSoft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }

                    VStack(spacing: 0) {
                        HStack {
                            Text("Responde a").foregroundStyle(Theme.text)
                            Spacer()
                            if store.isAdmin {
                                Menu {
                                    Button("Ninguém") { change(nil) }
                                    ForEach(Org.bosses(for: a.id, in: store.agents)) { b in
                                        Button(b.role.isEmpty ? b.name : "\(b.name) · \(b.role)") { change(b.id) }
                                    }
                                } label: {
                                    HStack(spacing: 4) {
                                        Text(store.agent(a.reportsTo)?.name ?? String(localized: "Ninguém"))
                                        Image(systemName: "chevron.up.chevron.down").font(.caption.weight(.semibold))
                                    }
                                    .foregroundStyle(Theme.actionText)
                                }
                            } else {
                                Text(store.agent(a.reportsTo)?.name ?? String(localized: "Ninguém")).foregroundStyle(Theme.text2)
                            }
                        }
                        .frame(minHeight: 48)
                        // Only for one that answers to no agent: an entry point is over the sectors, in none.
                        if a.reportsTo == nil, store.isAdmin || a.entry {
                            Divider().overlay(Theme.border)
                            Toggle(isOn: Binding(get: { a.entry }, set: { on in Task { do { try await store.setEntry(a, on) } catch { store.problem = error.localizedDescription } } })) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Porta de entrada").foregroundStyle(Theme.text)
                                    Text("Você fala com ele, e ele passa cada parte ao setor certo. Os times abaixo dele são os setores.").font(.footnote).foregroundStyle(Theme.text3).fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            .tint(Theme.action).disabled(!store.isAdmin).padding(.vertical, 10)
                        }
                        Divider().overlay(Theme.border)
                        fact("Canais", channels.isEmpty ? (a.reportsTo == nil ? String(localized: "Nenhum") : String(localized: "Nenhum: os pedidos chegam na DM dele")) : channels.map { "#\($0.name)" }.joined(separator: ", "))
                        if !below.isEmpty {
                            Divider().overlay(Theme.border)
                            fact("Time", below.map(\.name).joined(separator: ", ") + (reach > below.count ? String(localized: " e mais \(reach - below.count) abaixo") : ""))
                        }
                    }
                    .font(.system(size: 16))
                    .padding(.horizontal, 16)
                    .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))

                    if !open.isEmpty {
                        VStack(spacing: 8) {
                            ForEach(open) { ask in
                                Button { dismiss(); store.open(ask) } label: {
                                    VStack(alignment: .leading, spacing: 3) {
                                        HStack(spacing: 6) {
                                            Circle().fill(ask.asking == nil ? Theme.good : Theme.warn).frame(width: 6, height: 6)
                                            Text(head(ask, a)).font(.system(size: 12)).foregroundStyle(Theme.text3).lineLimit(1)
                                        }
                                        Text(OrgState.snip(ask.text, 110)).font(.system(size: 15)).foregroundStyle(Theme.text).multilineTextAlignment(.leading)
                                    }
                                    .padding(.horizontal, 14).padding(.vertical, 11).frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Theme.chip, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    VStack(spacing: 10) {
                        Button { ask() } label: { Text("Pedir algo a \(a.name)") }.buttonStyle(BigButtonStyle())
                        HStack(spacing: 10) {
                            Button("Abrir conversa") {
                                Task {
                                    guard let dm = await store.dm(with: a) else { return }
                                    dismiss(); store.go(.chat(dm))
                                }
                            }
                            .buttonStyle(SoftButtonStyle())
                            Button("Página do agente") { dismiss(); store.go(.agent(a.id)) }.buttonStyle(SoftButtonStyle())
                        }
                    }
                }
                .padding(20)
            }
            .background(Theme.bg)
        }
    }

    private func fact(_ label: LocalizedStringKey, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).foregroundStyle(Theme.text)
            Spacer(minLength: 16)
            Text(value).foregroundStyle(Theme.text2).multilineTextAlignment(.trailing)
        }
        .padding(.vertical, 13)
    }

    private func head(_ ask: Ask, _ a: Agent) -> String {
        let other = store.agent(ask.to == a.id ? ask.from : ask.to)?.name ?? String(localized: "um agente")
        let who = ask.to == a.id ? String(localized: "Pedido de \(other)") : String(localized: "Pediu a \(other)")
        let when = ask.asking == nil ? When.ago(ask.createdAt) : String(localized: "pergunta esperando")
        return [who, store.place(ask.conversationId), when].compactMap { $0 }.joined(separator: " · ")
    }
}

// MARK: sectors

enum Sector {
    /// A sector's name as people read it: the one given on its head, or "Setor de" and the head's name.
    static func name(_ head: Agent) -> String { Org.sectorName(head, of: String(localized: "Setor de")) }
}

/// One sector: its name and what it solves (an admin writes them; the other heads read the second to
/// know when to send something its way), who takes requests from outside, and those that came.
struct SectorSheet: View {
    let headId: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var does = ""
    @State private var loaded = false
    @State private var saved = false

    var body: some View {
        if let h = store.agent(headId) {
            let members = Org.below(h.id, in: store.agents).count + 1
            let asks = store.openAsks.filter { $0.to == h.id && Org.way(from: $0.from, to: $0.to, in: store.agents) == .sector }
            let shown = Org.sectorName(store.isAdmin ? typed(h) : h, of: String(localized: "Setor de"))
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    HStack(spacing: 14) {
                        Image(systemName: "person.3.fill").font(.system(size: 22, weight: .bold)).foregroundStyle(Theme.agentText(h.color, custom: h.customColor))
                            .frame(width: 60, height: 60).background(Theme.agentSoft(h.color, custom: h.customColor), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                        VStack(alignment: .leading, spacing: 2) {
                            Text(shown).font(.display(26, .black)).foregroundStyle(Theme.text).lineLimit(2)
                            Text("\(members) agentes · chefe: \(h.name)").font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.text2)
                        }
                    }

                    if store.isAdmin {
                        VStack(alignment: .leading, spacing: 8) {
                            label("Nome do setor")
                            TextField(Org.sectorName(Agent(id: h.id, name: h.name), of: String(localized: "Setor de")), text: $name)
                                .font(.system(size: 16)).foregroundStyle(Theme.text).submitLabel(.done).onSubmit { save(h) }
                                .onChange(of: name) { if name.count > 40 { name = String(name.prefix(40)) } }
                                .padding(.horizontal, 14).frame(minHeight: 46)
                                .background(Theme.panel, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                            label("O que este setor resolve").padding(.top, 6)
                            TextField(String(localized: "Ex.: Bugs, erros no sistema e integrações"), text: $does, axis: .vertical).lineLimit(2...5)
                                .font(.system(size: 16)).foregroundStyle(Theme.text)
                                .onChange(of: does) { if does.count > 200 { does = String(does.prefix(200)) } }
                                .padding(.horizontal, 14).padding(.vertical, 12)
                                .background(Theme.panel, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                            HStack(spacing: 8) {
                                Text("Os outros chefes leem isto pra saber quando mandar algo pra cá.").font(.footnote).foregroundStyle(Theme.text3).fixedSize(horizontal: false, vertical: true)
                                Spacer(minLength: 8)
                                if saved { Label("Salvo", systemImage: "checkmark").font(.footnote.weight(.semibold)).foregroundStyle(Theme.good).fixedSize() }
                            }
                            if changed(h) { Button("Salvar") { save(h) }.buttonStyle(BigButtonStyle()).padding(.top, 4) }
                        }
                    } else {
                        VStack(alignment: .leading, spacing: 8) {
                            label("O que este setor resolve")
                            Text((h.sectorDoes ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? String(localized: "Ainda não foi escrito.") : h.sectorDoes!)
                                .font(.system(size: 16)).foregroundStyle(Theme.text).fixedSize(horizontal: false, vertical: true)
                                .padding(14).frame(maxWidth: .infinity, alignment: .leading)
                                .background(Theme.panel, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        label("Quem recebe os pedidos de fora")
                        HStack(spacing: 10) {
                            AgentFace(agent: h, size: 34)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(h.name).font(.system(size: 16, weight: .bold)).foregroundStyle(Theme.text)
                                if !h.role.isEmpty { Text(h.role).font(.system(size: 13)).foregroundStyle(Theme.text2).lineLimit(1) }
                            }
                            Spacer()
                        }
                        .padding(12).background(Theme.panel, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        Text("É quem fica no topo do time. Ele decide quem do setor faz.").font(.footnote).foregroundStyle(Theme.text3)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        label("Pedidos de outros setores")
                        if asks.isEmpty {
                            Text("Nenhum agora.").font(.system(size: 15)).foregroundStyle(Theme.text3)
                        } else {
                            ForEach(asks) { ask in
                                Button { dismiss(); store.open(ask) } label: {
                                    VStack(alignment: .leading, spacing: 3) {
                                        HStack(spacing: 6) {
                                            Circle().fill(ask.asking == nil ? Theme.good : Theme.warn).frame(width: 6, height: 6)
                                            Text(from(ask)).font(.system(size: 12)).foregroundStyle(Theme.text3).lineLimit(1)
                                        }
                                        Text(OrgState.snip(ask.text, 110)).font(.system(size: 15)).foregroundStyle(Theme.text).multilineTextAlignment(.leading)
                                    }
                                    .padding(.horizontal, 14).padding(.vertical, 11).frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Theme.chip, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(20)
            }
            .background(Theme.bg)
            .onAppear { if !loaded { name = h.sectorName ?? ""; does = h.sectorDoes ?? ""; loaded = true } }
            // Closing saves what is still unsaved, as leaving the field does on the computer.
            .onDisappear { save(h) }
        }
    }

    private func label(_ text: LocalizedStringKey) -> some View {
        Text(text).font(.system(size: 13, weight: .bold)).foregroundStyle(Theme.text2)
    }

    /// The head as it would be with the name being typed, for the title.
    private func typed(_ h: Agent) -> Agent {
        var a = h
        a.sectorName = loaded ? name : h.sectorName
        return a
    }

    private func clean(_ s: String) -> String { s.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces) }

    private func changed(_ h: Agent) -> Bool {
        loaded && (clean(name) != clean(h.sectorName ?? "") || clean(does) != clean(h.sectorDoes ?? ""))
    }

    private func save(_ h: Agent) {
        guard store.isAdmin, changed(h) else { return }
        let (n, d) = (clean(name), clean(does))
        Task {
            do {
                try await store.setSector(h, name: n, does: d)
                saved = true
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } catch { store.problem = error.localizedDescription }
        }
    }

    private func from(_ ask: Ask) -> String {
        let asker = store.agent(ask.from)
        let who = Org.sector(of: ask.from, in: store.agents).map { Sector.name($0) } ?? asker?.name ?? String(localized: "um agente")
        let when = ask.asking == nil ? When.ago(ask.createdAt) : String(localized: "pergunta esperando")
        return [String(localized: "Pedido de \(who)"), store.place(ask.conversationId), when].compactMap { $0 }.joined(separator: " · ")
    }
}

// MARK: around a conversation

/// Under a reply: what it asked of the agents below (each opens its thread), where a request's answer
/// goes and how it stands, and where an answer that came back was worked on.
struct AskNotes: View {
    let message: Message
    let run: Run
    @Environment(Store.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(run.asks, id: \.id) { ref in
                chip(asked: true, ref)
                // The approval its work waits on, decided right here (Tucano 0.2.34 keeps it on the request).
                if let id = store.asks.first(where: { $0.id == ref.id && $0.isOpen })?.approval,
                   let a = store.approvals.first(where: { $0.id == id && $0.isPending }) {
                    ApprovalCard(approval: a)
                }
            }
            if let ref = run.ask {
                if ref.rootId == message.id { note(ref) } else if ref.conversationId != message.conversationId { chip(asked: false, ref) }
            }
        }
    }

    /// What the chip says, by how the request went: to someone below or beside, up to a boss, or to another sector.
    private func words(asked: Bool, _ ref: AskRef) -> (label: String, name: String) {
        let to = store.agent(ref.to)
        let name = to?.name ?? String(localized: "um agente")
        let way = message.author.agentId.map { Org.way(from: $0, to: ref.to, in: store.agents) }
        if way == .up { return (asked ? String(localized: "Passou ao chefe") : String(localized: "Do pedido ao chefe"), name) }
        if way == .sector, let to { return (asked ? String(localized: "Pediu para") : String(localized: "Do pedido para"), Sector.name(to)) }
        return (asked ? String(localized: "Pediu a") : String(localized: "Do pedido a"), name)
    }

    private func chip(asked: Bool, _ ref: AskRef) -> some View {
        let place = store.place(ref.conversationId)
        let (label, name) = words(asked: asked, ref)
        // Under the reply that asked: how it stands now, as on the computer.
        let ask = asked ? store.asks.first { $0.id == ref.id } : nil
        return Button { store.open(ref) } label: {
            HStack(spacing: 6) {
                Image(systemName: "person.2.fill").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.text3)
                Text(label).font(.caption.weight(.semibold)).foregroundStyle(Theme.text2)
                Text(name).font(.caption.weight(.bold)).foregroundStyle(Theme.text).lineLimit(1)
                if let place { Text(place).font(.caption).foregroundStyle(Theme.text3) }
                if let ask {
                    let (text, tint) = Self.state(ask, waiting: waitsOnMe(ask))
                    HStack(spacing: 4) {
                        Circle().fill(tint).frame(width: 6, height: 6)
                        Text(text).font(.caption.weight(.semibold)).foregroundStyle(Theme.text2).lineLimit(1)
                    }
                }
                if place != nil { Image(systemName: "chevron.right").font(.system(size: 10, weight: .bold)).foregroundStyle(Theme.actionText) }
            }
            .padding(.horizontal, 12).frame(minHeight: 34)
            .background(Theme.panel, in: Capsule())
        }
        .buttonStyle(.plain).disabled(place == nil)
    }

    /// The request itself, where it was delivered: how it stands, and where its answer goes.
    private func note(_ ref: AskRef) -> some View {
        let ask = store.asks.first { $0.id == ref.id }
        let from = store.agent(message.author.agentId)?.name
        return Flow(spacing: 6) {
            Image(systemName: "person.2.fill").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.text3).frame(height: 22)
            Text("Pedido").font(.caption.weight(.bold)).foregroundStyle(Theme.text2).frame(height: 22)
            if let ask {
                let (text, tint) = Self.state(ask)
                HStack(spacing: 5) {
                    Circle().fill(tint).frame(width: 6, height: 6)
                    Text(text).font(.caption.weight(.semibold)).foregroundStyle(Theme.text2).fixedSize()
                }
                .padding(.horizontal, 8).frame(height: 22).background(Theme.chip, in: Capsule())
            }
            Text(from.map { String(localized: "a resposta volta pra \($0)") } ?? String(localized: "a resposta volta pra quem pediu")).font(.caption).foregroundStyle(Theme.text3).fixedSize().frame(height: 22)
        }
        .padding(.leading, 4)
    }

    /// Its work stopped on an approval that is still mine to give.
    private func waitsOnMe(_ ask: Ask) -> Bool {
        guard ask.isOpen, let id = ask.approval else { return false }
        return store.approvals.contains { $0.id == id && $0.isPending }
    }

    static func state(_ ask: Ask, waiting: Bool = false) -> (String, Color) {
        switch ask.state {
        case "open": ask.asking != nil ? (String(localized: "com uma dúvida"), Theme.warn) : waiting ? (String(localized: "esperando sua aprovação"), Theme.warn) : (String(localized: "trabalhando"), Theme.action)
        case "done": (String(localized: "concluído"), Theme.good)
        case "cancelled": (String(localized: "cancelado"), Theme.text3)
        default: (String(localized: "não terminou"), Theme.warn)
        }
    }
}

/// What came back from handed work, where it was asked: a line saying who answered (or asks), with
/// the whole of it one tap away and a way to its thread. Whoever was asked says what came of it after.
struct ReturnedLine: View {
    @Environment(Store.self) private var store
    let message: Message
    let ref: AskRef
    let text: String
    @State private var open = false

    /// Without the line that says which request it is about ("Sobre o pedido em #canal:").
    private var body_: String {
        guard let cut = text.range(of: ":\n\n") else { return text }
        return String(text[cut.upperBound...])
    }

    var body: some View {
        let agent = store.agent(ref.to)
        let name = agent?.name ?? String(localized: "um agente")
        let answer = ref.back == "result"
        VStack(alignment: .leading, spacing: 8) {
            Flow(spacing: 10) {
                HStack(spacing: 6) {
                    AgentFace(agent: agent, size: 18)
                    Text(answer ? String(localized: "\(name) respondeu") : String(localized: "\(name) tem uma pergunta")).font(.footnote.weight(.semibold)).foregroundStyle(Theme.text2)
                }
                Button { withAnimation(.spring(duration: 0.3)) { open.toggle() } } label: {
                    Text(open ? String(localized: "Recolher") : answer ? String(localized: "Ver resposta") : String(localized: "Ver pergunta")).font(.footnote.weight(.semibold)).foregroundStyle(Theme.actionText)
                }
                .buttonStyle(.plain)
                if store.conversation(ref.conversationId) != nil {
                    Button { store.open(ref) } label: { Text("Abrir a thread").font(.footnote.weight(.semibold)).foregroundStyle(Theme.actionText) }
                        .buttonStyle(.plain)
                }
            }
            if open {
                MarkdownView(text: body_, size: 16).foregroundStyle(Theme.text)
                    .padding(.horizontal, 16).padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.panel, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 18).padding(.vertical, 8)
    }
}
