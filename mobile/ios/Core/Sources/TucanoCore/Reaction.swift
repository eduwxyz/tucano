import Foundation

/// Plain text for older servers, with copied handles made inert.
public func reaction(_ emoji: String, message: String) -> String {
    let line = message.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    let points = line.replacingOccurrences(of: "@", with: "＠").unicodeScalars
    return emoji + " «" + String(points.prefix(90)) + (points.count > 90 ? "…" : "") + "»"
}
