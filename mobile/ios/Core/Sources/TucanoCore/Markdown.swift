import Foundation

/// An agent's reply or a wiki page, in the blocks the app draws: headings, paragraphs, lists,
/// quotes, code and tables. Inline marks (bold, links, `code`) stay in the text, for
/// AttributedString(markdown:) to draw.
public enum Block: Equatable, Sendable {
    case heading(level: Int, text: String)
    case paragraph(String)
    case bullet(String, number: Int?) // number: an ordered list's
    case quote(String)
    case code(String, language: String)
    case table([[String]])
    case rule
}

public enum Markdown {
    public static func blocks(_ source: String) -> [Block] {
        var out: [Block] = []
        var paragraph: [String] = []
        var code: [String]? = nil
        var lang = ""
        var table: [[String]] = []
        func flush() {
            if !paragraph.isEmpty { out.append(.paragraph(paragraph.joined(separator: "\n"))); paragraph = [] }
            if !table.isEmpty { out.append(.table(table)); table = [] }
        }
        for raw in source.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("```") {
                if let c = code { out.append(.code(c.joined(separator: "\n"), language: lang)); code = nil }
                else { flush(); code = []; lang = String(line.dropFirst(3)).trimmingCharacters(in: .whitespaces) }
                continue
            }
            if code != nil { code!.append(raw); continue }
            if line.isEmpty { flush(); continue }
            if line.hasPrefix("|") && line.hasSuffix("|") {
                if !paragraph.isEmpty { out.append(.paragraph(paragraph.joined(separator: "\n"))); paragraph = [] }
                let cells = line.dropFirst().dropLast().split(separator: "|", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
                if !cells.allSatisfy({ $0.range(of: #"^:?-{2,}:?$"#, options: .regularExpression) != nil }) { table.append(cells) }
                continue
            }
            if !table.isEmpty { flush() }
            if let m = line.range(of: #"^#{1,6} "#, options: .regularExpression) {
                flush(); out.append(.heading(level: line[m].count - 1, text: String(line[m.upperBound...]))); continue
            }
            if line.range(of: #"^(-{3,}|\*{3,}|_{3,})$"#, options: .regularExpression) != nil { flush(); out.append(.rule); continue }
            if let m = line.range(of: #"^[-*+] "#, options: .regularExpression) {
                flush(); out.append(.bullet(String(line[m.upperBound...]), number: nil)); continue
            }
            if let m = line.range(of: #"^\d{1,3}[.)] "#, options: .regularExpression) {
                flush(); out.append(.bullet(String(line[m.upperBound...]), number: Int(line[m].dropLast(2)) ?? 1)); continue
            }
            if line.hasPrefix(">") {
                flush(); out.append(.quote(String(line.dropFirst()).trimmingCharacters(in: .whitespaces))); continue
            }
            paragraph.append(line)
        }
        if let c = code { out.append(.code(c.joined(separator: "\n"), language: lang)) }
        flush()
        return out
    }

    /// [[Page]] and [[Page|what it says]] become links the app opens in the wiki.
    public static func wikiLinks(_ text: String) -> String {
        let re = try! NSRegularExpression(pattern: #"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]"#)
        var out = text
        for m in re.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let whole = Range(m.range, in: text), let page = Range(m.range(at: 1), in: text) else { continue }
            let title = String(text[page]).trimmingCharacters(in: .whitespaces)
            let label = Range(m.range(at: 2), in: text).map { String(text[$0]) } ?? title
            let target = title.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? title
            out.replaceSubrange(whole, with: "[\(label)](tucano-wiki:\(target))")
        }
        return out
    }
}
