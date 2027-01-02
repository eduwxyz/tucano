import Foundation

/// Where a `tucano://speak` deep link originated.
///
/// Unknown values always decode/parse as `.unknown` so older clients stay compatible
/// with future launchers.
public enum VoiceDeepLinkSource: String, Sendable, Equatable, Hashable, Codable, CaseIterable {
    case actionButton = "action_button"
    case shortcut
    case widget
    case share
    case siri
    case unknown

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        self = VoiceDeepLinkSource(rawValue: raw) ?? .unknown
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }
}

/// A parsed `tucano://speak` launcher deep link.
///
/// Human-in-the-loop by construction: this type intentionally contains **no** `autoSend`,
/// `send`, `confirm`, or `approve` field. Any unknown query parameters passed in a URL are
/// completely ignored so a link can only prefill a draft preview.
public struct VoiceDeepLink: Sendable, Equatable, Hashable, Codable {
    public static let scheme = "tucano"
    public static let host = "speak"
    public static let maxAgentLength = 64
    public static let maxTextLength = 2000

    public let agent: String?
    public let text: String?
    public let source: VoiceDeepLinkSource

    private enum CodingKeys: String, CodingKey {
        case agent
        case text
        case source
    }

    public init(agent: String? = nil, text: String? = nil, source: VoiceDeepLinkSource = .unknown) {
        self.agent = agent
        self.text = text
        self.source = source
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.agent = try container.decodeIfPresent(String.self, forKey: .agent)
        self.text = try container.decodeIfPresent(String.self, forKey: .text)
        self.source = try container.decodeIfPresent(VoiceDeepLinkSource.self, forKey: .source) ?? .unknown
    }

    /// Canonical `tucano://speak` URL string built from the sanitized copy of this link.
    public var urlString: String {
        Self.build(self)
    }

    /// Canonical `URL` built from `urlString`.
    public var url: URL? {
        URL(string: urlString)
    }

    /// Returns a sanitized copy matching `parse`'s normalization and length limits.
    ///
    /// Forbidden control/bidi scalars are stripped before trimming, normalizing whitespace
    /// controls in `text`, stripping a single leading `@` in `agent`, and truncating by
    /// Unicode scalar count.
    public var sanitized: VoiceDeepLink {
        Self.sanitize(self)
    }

    /// Parses a raw `tucano://speak` URL string strictly.
    ///
    /// Mirrors `mobile/android/src/core/VoiceDeepLink.ts` 1:1:
    /// - Only `tucano://speak` (case-insensitive scheme and host), no userinfo, no port,
    ///   empty path or `/`.
    /// - Rejects ASCII control characters, raw spaces/newlines/tabs, and Unicode bidi
    ///   override/isolate/BOM characters both raw and after percent-decoding in known params.
    /// - Treats `+` explicitly as space in query values and keys (matching `URLSearchParams`),
    ///   while `build` encodes spaces as `%20` and literal `+` as `%2B` (RFC 3986).
    /// - Ignores unknown query parameters (including `autoSend`, `send`, `confirm`, `approve`).
    public static func parse(_ raw: String) -> VoiceDeepLink? {
        guard !raw.isEmpty else { return nil }
        guard !hasForbiddenScalar(raw, allowWhitespaceControls: false) else { return nil }
        if raw.unicodeScalars.contains(where: { $0.value == 0x20 }) { return nil }

        let withoutFragment: Substring
        if let hashIndex = raw.firstIndex(of: "#") {
            withoutFragment = raw[..<hashIndex]
        } else {
            withoutFragment = raw[...]
        }

        guard let schemeRange = withoutFragment.range(of: "://") else { return nil }
        let schemePart = withoutFragment[..<schemeRange.lowerBound]
        guard schemePart.lowercased() == scheme else { return nil }

        let rest = withoutFragment[schemeRange.upperBound...]
        let beforeQuery: Substring
        let rawQuery: Substring?
        if let qIndex = rest.firstIndex(of: "?") {
            beforeQuery = rest[..<qIndex]
            rawQuery = rest[rest.index(after: qIndex)...]
        } else {
            beforeQuery = rest
            rawQuery = nil
        }

        let authority: Substring
        let path: Substring
        if let slashIndex = beforeQuery.firstIndex(of: "/") {
            authority = beforeQuery[..<slashIndex]
            path = beforeQuery[slashIndex...]
        } else {
            authority = beforeQuery
            path = ""
        }

        // Reject empty host, userinfo (user:pass@), ports (speak:8080), and backslashes.
        guard !authority.isEmpty else { return nil }
        if authority.contains("@") || authority.contains(":") || authority.contains("\\") { return nil }
        guard authority.lowercased() == host else { return nil }
        guard path.isEmpty || path == "/" else { return nil }

        var agent: String?
        var text: String?
        var source: VoiceDeepLinkSource = .unknown
        var seen = Set<String>()

        if let rawQuery, !rawQuery.isEmpty {
            for part in rawQuery.split(separator: "&", omittingEmptySubsequences: true) {
                let rawKey: Substring
                let rawValue: Substring
                if let eqIndex = part.firstIndex(of: "=") {
                    rawKey = part[..<eqIndex]
                    rawValue = part[part.index(after: eqIndex)...]
                } else {
                    rawKey = part
                    rawValue = ""
                }

                guard let key = decodeQueryComponent(rawKey),
                      let value = decodeQueryComponent(rawValue)
                else {
                    return nil
                }

                if seen.contains(key) { continue }
                seen.insert(key)

                switch key {
                case "agent":
                    guard !hasForbiddenScalar(value, allowWhitespaceControls: false) else { return nil }
                    agent = normalizeAgent(value)
                case "text":
                    guard !hasForbiddenScalar(value, allowWhitespaceControls: true) else { return nil }
                    text = normalizeText(value)
                case "source":
                    guard !hasForbiddenScalar(value, allowWhitespaceControls: false) else { return nil }
                    let normalized = value.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                    source = VoiceDeepLinkSource(rawValue: normalized) ?? .unknown
                default:
                    // Explicitly ignore unknown params (including autoSend, send, confirm, approve).
                    break
                }
            }
        }

        return VoiceDeepLink(agent: agent, text: text, source: source)
    }

    public static func parse(_ url: URL) -> VoiceDeepLink? {
        parse(url.absoluteString)
    }

    /// Returns a sanitized copy with forbidden scalars stripped, normalized whitespace,
    /// leading `@` stripped from `agent`, and lengths capped by Unicode scalar count.
    public static func sanitize(_ link: VoiceDeepLink) -> VoiceDeepLink {
        let cleanAgent = link.agent.flatMap { raw -> String? in
            normalizeAgent(stripForbiddenScalars(raw, allowWhitespaceControls: false))
        }
        let cleanText = link.text.flatMap { raw -> String? in
            normalizeText(stripForbiddenScalars(raw, allowWhitespaceControls: true))
        }
        return VoiceDeepLink(agent: cleanAgent, text: cleanText, source: link.source)
    }

    /// Builds a canonical `tucano://speak` URL with deterministically ordered query params
    /// (`agent`, `text`, `source`) using RFC 3986 percent-encoding (`%20` for space).
    public static func build(_ link: VoiceDeepLink) -> String {
        let clean = sanitize(link)
        var params: [String] = []
        if let agent = clean.agent {
            params.append("agent=\(encodeQueryComponent(agent))")
        }
        if let text = clean.text {
            params.append("text=\(encodeQueryComponent(text))")
        }
        if clean.source != .unknown {
            params.append("source=\(encodeQueryComponent(clean.source.rawValue))")
        }
        let base = "\(scheme)://\(host)"
        return params.isEmpty ? base : "\(base)?\(params.joined(separator: "&"))"
    }

    // MARK: - Normalization & Scalar Checks

    private static func isForbiddenScalar(_ value: UInt32, allowWhitespaceControls: Bool) -> Bool {
        if value <= 0x08 || value == 0x0B || value == 0x0C || (value >= 0x0E && value <= 0x1F) || value == 0x7F {
            return true
        }
        if !allowWhitespaceControls && (value == 0x09 || value == 0x0A || value == 0x0D) {
            return true
        }
        // Unicode bidi embeddings/overrides, isolates, direction marks, and BOM.
        if (value >= 0x202A && value <= 0x202E)
            || (value >= 0x2066 && value <= 0x2069)
            || value == 0x200E
            || value == 0x200F
            || value == 0xFEFF
        {
            return true
        }
        return false
    }

    private static func hasForbiddenScalar(_ s: String, allowWhitespaceControls: Bool) -> Bool {
        s.unicodeScalars.contains { isForbiddenScalar($0.value, allowWhitespaceControls: allowWhitespaceControls) }
    }

    private static func stripForbiddenScalars(_ s: String, allowWhitespaceControls: Bool) -> String {
        var result = String.UnicodeScalarView()
        for scalar in s.unicodeScalars where !isForbiddenScalar(scalar.value, allowWhitespaceControls: allowWhitespaceControls) {
            result.append(scalar)
        }
        return String(result)
    }

    private static func truncateScalars(_ s: String, maxLength: Int) -> String {
        guard maxLength > 0 else { return "" }
        let scalars = s.unicodeScalars
        if scalars.count <= maxLength { return s }
        return String(scalars.prefix(maxLength))
    }

    private static func normalizeAgent(_ raw: String) -> String? {
        var trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("@") {
            trimmed.removeFirst()
            trimmed = trimmed.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        guard !trimmed.isEmpty else { return nil }
        return truncateScalars(trimmed, maxLength: maxAgentLength)
    }

    private static func normalizeText(_ raw: String) -> String? {
        let normalized = raw
            .replacingOccurrences(of: "\r\n", with: " ")
            .replacingOccurrences(of: "\r", with: " ")
            .replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "\t", with: " ")
        let trimmed = normalized.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        return truncateScalars(trimmed, maxLength: maxTextLength)
    }

    // MARK: - Percent Codec (strict UTF-8, explicit `+` -> space)

    private static func hexValue(_ byte: UInt8) -> UInt8? {
        switch byte {
        case 0x30...0x39: return byte - 0x30
        case 0x41...0x46: return byte - 0x41 + 10
        case 0x61...0x66: return byte - 0x61 + 10
        default: return nil
        }
    }

    private static func decodeQueryComponent(_ raw: Substring) -> String? {
        let input = Array(raw.utf8)
        var bytes: [UInt8] = []
        bytes.reserveCapacity(input.count)
        var i = 0
        while i < input.count {
            let b = input[i]
            if b == 0x2B { // '+' -> space (explicit parity with JS URLSearchParams)
                bytes.append(0x20)
                i += 1
            } else if b == 0x25 { // '%'
                guard i + 2 < input.count,
                      let hi = hexValue(input[i + 1]),
                      let lo = hexValue(input[i + 2])
                else {
                    return nil
                }
                bytes.append((hi << 4) | lo)
                i += 3
            } else {
                bytes.append(b)
                i += 1
            }
        }
        // Apple Foundation's String(bytes:encoding:.utf8) strips a leading UTF-8 BOM (EF BB BF).
        // Preserve leading U+FEFF sequences explicitly so decoding matches JS TextDecoder(ignoreBOM: true),
        // letting hasForbiddenScalar reject U+FEFF on known params (agent/text/source) with 1:1 parity.
        var leadingBOMs = 0
        var offset = 0
        while offset + 3 <= bytes.count,
              bytes[offset] == 0xEF,
              bytes[offset + 1] == 0xBB,
              bytes[offset + 2] == 0xBF {
            leadingBOMs += 1
            offset += 3
        }
        guard let decoded = String(bytes: bytes[offset...], encoding: .utf8) else { return nil }
        return leadingBOMs > 0 ? String(repeating: "\u{FEFF}", count: leadingBOMs) + decoded : decoded
    }

    private static let hexDigits: [UInt8] = Array("0123456789ABCDEF".utf8)

    private static func isUnreserved(_ b: UInt8) -> Bool {
        (b >= 0x41 && b <= 0x5A) // A-Z
            || (b >= 0x61 && b <= 0x7A) // a-z
            || (b >= 0x30 && b <= 0x39) // 0-9
            || b == 0x2D // -
            || b == 0x2E // .
            || b == 0x5F // _
            || b == 0x7E // ~
    }

    private static func encodeQueryComponent(_ s: String) -> String {
        var out: [UInt8] = []
        for b in s.utf8 {
            if isUnreserved(b) {
                out.append(b)
            } else {
                out.append(0x25) // '%'
                out.append(hexDigits[Int(b >> 4)])
                out.append(hexDigits[Int(b & 0x0F)])
            }
        }
        return String(decoding: out, as: UTF8.self)
    }
}
