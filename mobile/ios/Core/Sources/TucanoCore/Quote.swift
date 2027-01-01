import Foundation

/// An editable excerpt. A copied handle must not address an agent.
public func quoteReply(_ message: String, draft: String) -> String {
    let line = message.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    guard !line.isEmpty else { return draft }
    let points = line.replacingOccurrences(of: "(^|[^a-zA-Z0-9_@])@(?=[a-zA-Z0-9])", with: "$1@ ", options: .regularExpression).unicodeScalars
    let excerpt = String(points.prefix(280)) + (points.count > 280 ? "…" : "")
    return "> " + excerpt + "\n\n" + draft
}
