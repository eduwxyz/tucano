import Foundation
import TucanoCore

/// What to ask an agent, for someone who doesn't know yet: a few examples from what it does (its
/// role), shown when meeting the team and in a conversation that hasn't started. The server keeps
/// no examples of its own, so they come from the role's words; any other role gets general ones.
enum Suggestions {
    static func examples(for agent: Agent) -> [String] {
        let words = "\(agent.role) \(agent.name)".folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
        func has(_ keys: [String]) -> Bool { keys.contains { words.contains($0) } }
        if has(["pesquis", "research", "analis", "estud"]) {
            return [String(localized: "Quais concorrentes lançaram algo esse mês?"), String(localized: "Resume esse PDF em 5 tópicos")]
        }
        if has(["redat", "escrev", "writ", "copy", "conteud", "content", "marketing"]) {
            return [String(localized: "Escreve um e-mail convidando o time pra reunião de sexta"), String(localized: "Transforma isso num post curto")]
        }
        if has(["organiz", "planej", "plan", "agenda", "projet", "project"]) {
            return [String(localized: "Organiza minha semana"), String(localized: "Monta um checklist pra lançar o app")]
        }
        if has(["atend", "client", "support", "suporte", "custom"]) {
            return [String(localized: "Responde esse cliente com educação"), String(localized: "Quais dúvidas mais aparecem esta semana?")]
        }
        if has(["planilh", "dado", "data", "financ", "sheet"]) {
            return [String(localized: "Soma as vendas por mês nessa planilha"), String(localized: "Qual produto mais cresceu?")]
        }
        return [String(localized: "O que você consegue fazer por mim?"), String(localized: "Me ajuda com uma tarefa de hoje")]
    }
}
