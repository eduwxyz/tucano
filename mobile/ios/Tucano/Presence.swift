import SwiftUI
import TucanoCore

// What an agent is up to, in a word (the conversation list, the team's cards, its page), and the
// small things a conversation shows around a reply: what the run did, the sites it cites, the
// first hello of a conversation that hasn't started.

/// Where an agent is: working (and if on the web), waiting on you, or free.
enum Presence: Equatable {
    case working(searching: Bool)
    case waiting
    case free

    var isWorking: Bool { if case .working = self { true } else { false } }

    /// "Pesquisando agora", "Esperando você", "Livre": a card's status line.
    var line: String {
        switch self {
        case .working(let searching): searching ? String(localized: "Pesquisando agora") : String(localized: "Trabalhando agora")
        case .waiting: String(localized: "Esperando você")
        case .free: String(localized: "Livre")
        }
    }
}

enum Activity {
    /// The labels the server gives a step that read a site or searched the web (runs.ts, browser.ts),
    /// in both languages it speaks.
    static func isRead(_ label: String) -> Bool {
        let l = label.lowercased()
        return ["leu uma página", "leu a página", "read a page", "read the page"].contains { l.hasPrefix($0) }
    }

    static func isSearch(_ label: String) -> Bool {
        let l = label.lowercased()
        return l.hasPrefix("pesquisou na web") || l.hasPrefix("searched the web")
    }

    private static func isThinking(_ label: String) -> Bool {
        let l = label.lowercased()
        return l.hasPrefix("pensa") || l.hasPrefix("pensou") || l.hasPrefix("think") || l.hasPrefix("thought")
    }

    /// On the web lately: one of its last few steps searched or read a page.
    static func searching(_ run: Run?) -> Bool {
        guard let steps = run?.steps else { return false }
        return steps.suffix(3).contains { isRead($0.label) || isSearch($0.label) }
    }

    /// What it's doing, as a list says it: "pesquisando…", "pensando…", "trabalhando…".
    static func word(_ run: Run?) -> String {
        if searching(run) { return String(localized: "pesquisando…") }
        let current = run?.steps.last(where: { $0.status == "running" }) ?? run?.steps.last
        if current == nil || isThinking(current!.label) { return String(localized: "pensando…") }
        return String(localized: "trabalhando…")
    }

    /// A finished run in a few words: "Leu 12 sites em 48 s", "Pesquisou na web em 9 s", "3 passos em 20 s".
    static func summary(_ run: Run) -> String {
        let took = run.receipt.map { When.duration($0.ms) }
        let pages = run.steps.filter { isRead($0.label) }.count
        if pages > 0 {
            if let took { return pages == 1 ? String(localized: "Leu 1 site em \(took)") : String(localized: "Leu \(pages) sites em \(took)") }
            return pages == 1 ? String(localized: "Leu 1 site") : String(localized: "Leu \(pages) sites")
        }
        if run.steps.contains(where: { isSearch($0.label) }) {
            return took.map { String(localized: "Pesquisou na web em \($0)") } ?? String(localized: "Pesquisou na web")
        }
        let n = run.steps.count
        if let took { return n == 1 ? String(localized: "1 passo em \(took)") : String(localized: "\(n) passos em \(took)") }
        return n == 1 ? String(localized: "1 passo") : String(localized: "\(n) passos")
    }
}

extension Store {
    /// Something of this agent's waits on this person: an approval, a question.
    func waitsOnMe(_ agentId: String) -> Bool {
        pendingApprovals.contains { $0.agentId == agentId } || asked.contains { $0.agentId == agentId } || questions.contains { $0.author.agentId == agentId }
    }

    /// The reply it's writing now, if it is.
    func activeRun(of agentId: String) -> Run? { working.first { $0.author.agentId == agentId }?.run }

    func presence(of agentId: String) -> Presence {
        if let run = activeRun(of: agentId) { return .working(searching: Activity.searching(run)) }
        return waitsOnMe(agentId) ? .waiting : .free
    }
}

extension Agent {
    /// "a Lia", "o Theo": read from the role (Pesquisadora, Redator) or else the name, for the few
    /// Portuguese words that change with it.
    var feminine: Bool {
        let first = role.split(separator: " ").first.map { $0.lowercased() } ?? ""
        if first.hasSuffix("ora") { return true }
        if first.hasSuffix("or") || first.hasSuffix("ro") { return false }
        return name.lowercased().hasSuffix("a")
    }
}

/// The first hello of an agent, in a conversation that hasn't started: what it does, from its role.
enum Greeting {
    static func line(for agent: Agent, you: String?) -> String {
        let what = offer(agent)
        if let you, !you.isEmpty { return String(localized: "Oi, \(you)! \(what)") }
        return String(localized: "Oi! \(what)")
    }

    private static func offer(_ agent: Agent) -> String {
        if agent.kind == "tuca" { return String(localized: "Me conte que agente faria falta no seu time e eu monto com você.") }
        let words = "\(agent.role) \(agent.name)".folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
        func has(_ keys: [String]) -> Bool { keys.contains { words.contains($0) } }
        if has(["pesquis", "research", "analis", "estud"]) { return String(localized: "Me peça uma pesquisa e eu volto com um resumo e as fontes.") }
        if has(["redat", "escrev", "writ", "copy", "conteud", "content", "marketing"]) { return String(localized: "Me passe o assunto e eu escrevo o texto pra você.") }
        if has(["organiz", "planej", "plan", "agenda", "projet", "project"]) { return String(localized: "Me conte o que precisa organizar e eu monto o plano.") }
        if has(["atend", "client", "support", "suporte", "custom"]) { return String(localized: "Me mande a mensagem do cliente e eu preparo a resposta.") }
        if has(["planilh", "dado", "data", "financ", "sheet"]) { return String(localized: "Me mande a planilha e eu faço as contas e o resumo.") }
        return String(localized: "Me diga no que posso ajudar hoje.")
    }
}

/// The sites a reply cites: one link per site, in the order they appear.
enum Sources {
    static func links(_ text: String) -> [URL] {
        guard text.contains("http"), let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return [] }
        var seen = Set<String>()
        var out: [URL] = []
        for m in detector.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let url = m.url, ["http", "https"].contains(url.scheme?.lowercased() ?? ""), let host = url.host?.lowercased() else { continue }
            if seen.insert(host).inserted { out.append(url) }
        }
        return out
    }

    /// "atlas.com.br", without the www.
    static func site(_ url: URL) -> String {
        let host = url.host ?? url.absoluteString
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    /// A color of the eight, the same for a site every time: its dot.
    static func color(_ url: URL) -> Color {
        let names = ["sky", "green", "violet", "amber", "teal", "rose", "indigo", "graphite"]
        let sum = site(url).unicodeScalars.reduce(0) { $0 &+ Int($1.value) }
        return Theme.agent(names[sum % names.count])
    }
}

/// Things in a row that wrap to the next line when the row is full: chips.
struct Flow: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(proposal.width ?? .infinity, subviews)
        let width = rows.map { $0.width }.max() ?? 0
        let height = rows.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: proposal.width.map { min($0, width) } ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(bounds.width, subviews) {
            var x = bounds.minX
            for i in row.items {
                let size = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row { var items: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func arrange(_ maxWidth: CGFloat, _ subviews: Subviews) -> [Row] {
        var rows: [Row] = [Row()]
        for i in subviews.indices {
            let size = subviews[i].sizeThatFits(.unspecified)
            let needed = rows[rows.count - 1].items.isEmpty ? size.width : rows[rows.count - 1].width + spacing + size.width
            if needed > maxWidth && !rows[rows.count - 1].items.isEmpty {
                rows.append(Row(items: [i], width: size.width, height: size.height))
            } else {
                rows[rows.count - 1].items.append(i)
                rows[rows.count - 1].width = needed
                rows[rows.count - 1].height = max(rows[rows.count - 1].height, size.height)
            }
        }
        return rows.filter { !$0.items.isEmpty }
    }
}
