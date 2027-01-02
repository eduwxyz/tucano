import Foundation

public enum VoiceShareKind: String, Codable, Equatable, Hashable, Sendable {
    case text
    case url
    case pdf
    case image
}

public enum VoiceShareAttachmentError: String, Error, Codable, Equatable, Hashable, Sendable {
    case emptyPayload
    case unsupportedScheme
    case forbiddenCharacters
    case userinfoNotAllowed
    case unsupportedMime
    case fileTooLarge
    case invalidFilename
    case invalidUrl
}

public struct VoiceShareLimits: Codable, Equatable, Hashable, Sendable {
    public var maxFileBytes: Int64
    public var maxTextScalars: Int
    public var maxUrlScalars: Int
    public var maxFilenameScalars: Int

    public static let `default` = VoiceShareLimits()

    public init(
        maxFileBytes: Int64 = 10 * 1024 * 1024,
        maxTextScalars: Int = 8_000,
        maxUrlScalars: Int = 2_048,
        maxFilenameScalars: Int = 120
    ) {
        self.maxFileBytes = maxFileBytes
        self.maxTextScalars = maxTextScalars
        self.maxUrlScalars = maxUrlScalars
        self.maxFilenameScalars = maxFilenameScalars
    }

    public enum CodingKeys: String, CodingKey {
        case maxFileBytes, maxTextScalars, maxUrlScalars, maxFilenameScalars
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        maxFileBytes = try c.decodeIfPresent(Int64.self, forKey: .maxFileBytes) ?? 10 * 1024 * 1024
        maxTextScalars = try c.decodeIfPresent(Int.self, forKey: .maxTextScalars) ?? 8_000
        maxUrlScalars = try c.decodeIfPresent(Int.self, forKey: .maxUrlScalars) ?? 2_048
        maxFilenameScalars = try c.decodeIfPresent(Int.self, forKey: .maxFilenameScalars) ?? 120
    }
}

public struct VoiceShareAttachment: Codable, Equatable, Hashable, Sendable {
    public let kind: VoiceShareKind
    public let text: String?
    public let url: String?
    public let mimeType: String?
    public let filename: String?
    public let byteSize: Int64?
    public let truncated: Bool

    public init(
        kind: VoiceShareKind,
        text: String? = nil,
        url: String? = nil,
        mimeType: String? = nil,
        filename: String? = nil,
        byteSize: Int64? = nil,
        truncated: Bool = false
    ) {
        self.kind = kind
        self.text = text
        self.url = url
        self.mimeType = mimeType
        self.filename = filename
        self.byteSize = byteSize
        self.truncated = truncated
    }

    public enum CodingKeys: String, CodingKey {
        case kind, text, url, mimeType, filename, byteSize, truncated
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decodeIfPresent(VoiceShareKind.self, forKey: .kind) ?? .text
        text = try c.decodeIfPresent(String.self, forKey: .text)
        url = try c.decodeIfPresent(String.self, forKey: .url)
        mimeType = try c.decodeIfPresent(String.self, forKey: .mimeType)
        filename = try c.decodeIfPresent(String.self, forKey: .filename)
        byteSize = try c.decodeIfPresent(Int64.self, forKey: .byteSize)
        truncated = try c.decodeIfPresent(Bool.self, forKey: .truncated) ?? false
    }

    /// Friendly prompt prefix for Share-to-Speak in Portuguese or English.
    public func promptHint(locale: String = "pt-BR") -> String {
        let isPt = locale.lowercased().hasPrefix("pt")
        let safeName = filename ?? VoiceShareValidator.defaultFilename(for: mimeType ?? "application/octet-stream")
        switch kind {
        case .url:
            let target = url ?? ""
            return isPt ? "Sobre este link: \(target)" : "About this link: \(target)"
        case .pdf:
            return isPt ? "Sobre o PDF \(safeName):" : "About the PDF \(safeName):"
        case .image:
            return isPt ? "Sobre esta imagem (\(safeName)):" : "About this image (\(safeName)):"
        case .text:
            if let filename, !filename.isEmpty {
                return isPt ? "Sobre o arquivo \(filename):" : "About the file \(filename):"
            }
            return isPt ? "Sobre este texto:" : "About this text:"
        }
    }
}

/// Strict validator and sanitizer for Share-to-Speak payloads (URL, text, PDF, image).
public enum VoiceShareValidator {
    public static let allowedMimeTypes: Set<String> = [
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/heic",
        "text/plain",
        "text/markdown",
    ]

    /// Decodes UTF-8 bytes strictly (RFC 3629) while preserving a leading UTF-8 BOM (0xEF 0xBB 0xBF).
    /// Apple Foundation's `String(bytes:encoding:.utf8)` strips leading BOM, and the iOS 18 validating
    /// initializer is unavailable on iOS 17+ / macOS 14+.
    public static func decodeUTF8PreservingBOM(_ bytes: [UInt8]) -> String? {
        guard !bytes.isEmpty else { return "" }
        guard isValidUTF8(bytes) else { return nil }
        var offset = 0
        var leadingBOMs = 0
        while offset + 3 <= bytes.count,
              bytes[offset] == 0xEF,
              bytes[offset + 1] == 0xBB,
              bytes[offset + 2] == 0xBF {
            leadingBOMs += 1
            offset += 3
        }
        let prefix = leadingBOMs > 0 ? String(repeating: "\u{FEFF}", count: leadingBOMs) : ""
        if offset == bytes.count {
            return prefix
        }
        let tail = Array(bytes[offset...])
        guard let decoded = String(bytes: tail, encoding: .utf8) else { return nil }
        return prefix + decoded
    }

    public static func validateUrl(_ raw: String, limits: VoiceShareLimits = .default) -> Result<VoiceShareAttachment, VoiceShareAttachmentError> {
        if hasForbiddenUrlChars(raw) {
            return .failure(.forbiddenCharacters)
        }
        let trimmed = raw.trimmingCharacters(in: .whitespaces)
        if trimmed.isEmpty {
            return .failure(.emptyPayload)
        }
        if trimmed.unicodeScalars.count > limits.maxUrlScalars {
            return .failure(.invalidUrl)
        }
        guard let colonIdx = trimmed.firstIndex(of: ":") else {
            return .failure(.invalidUrl)
        }
        let scheme = String(trimmed[..<colonIdx]).lowercased()
        if scheme != "http" && scheme != "https" {
            return .failure(.unsupportedScheme)
        }
        let afterColon = trimmed[trimmed.index(after: colonIdx)...]
        guard afterColon.hasPrefix("//") else {
            return .failure(.invalidUrl)
        }
        let rest = afterColon.dropFirst(2)
        let authorityEnd = rest.firstIndex(where: { $0 == "/" || $0 == "?" || $0 == "#" }) ?? rest.endIndex
        let authority = String(rest[..<authorityEnd])
        if authority.isEmpty {
            return .failure(.invalidUrl)
        }
        if authority.contains("@") {
            return .failure(.userinfoNotAllowed)
        }
        guard let components = URLComponents(string: trimmed),
              let host = components.host,
              !host.isEmpty else {
            return .failure(.invalidUrl)
        }
        return .success(VoiceShareAttachment(kind: .url, url: trimmed, truncated: false))
    }

    public static func validateUrlBytes(_ bytes: [UInt8], limits: VoiceShareLimits = .default) -> Result<VoiceShareAttachment, VoiceShareAttachmentError> {
        guard let decoded = decodeUTF8PreservingBOM(bytes) else {
            return .failure(.forbiddenCharacters)
        }
        return validateUrl(decoded, limits: limits)
    }

    public static func validateText(_ raw: String, limits: VoiceShareLimits = .default) -> Result<VoiceShareAttachment, VoiceShareAttachmentError> {
        if hasForbiddenTextChars(raw) {
            return .failure(.forbiddenCharacters)
        }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            return .failure(.emptyPayload)
        }
        let scalars = trimmed.unicodeScalars
        if scalars.count > limits.maxTextScalars {
            let prefix = String(scalars.prefix(limits.maxTextScalars))
            return .success(VoiceShareAttachment(kind: .text, text: prefix, truncated: true))
        }
        return .success(VoiceShareAttachment(kind: .text, text: trimmed, truncated: false))
    }

    public static func validateFile(
        mimeType: String,
        filename: String?,
        byteSize: Int64,
        limits: VoiceShareLimits = .default
    ) -> Result<VoiceShareAttachment, VoiceShareAttachmentError> {
        let normalizedMime = normalizeMimeType(mimeType)
        guard allowedMimeTypes.contains(normalizedMime) else {
            return .failure(.unsupportedMime)
        }
        if byteSize <= 0 {
            return .failure(.emptyPayload)
        }
        if byteSize > limits.maxFileBytes {
            return .failure(.fileTooLarge)
        }
        let safeName = sanitizeFilename(filename, mimeType: normalizedMime, limits: limits)
        let kind: VoiceShareKind
        if normalizedMime == "application/pdf" {
            kind = .pdf
        } else if normalizedMime.hasPrefix("image/") {
            kind = .image
        } else {
            kind = .text
        }
        return .success(
            VoiceShareAttachment(
                kind: kind,
                mimeType: normalizedMime,
                filename: safeName,
                byteSize: byteSize,
                truncated: false
            )
        )
    }

    public static func normalizeMimeType(_ raw: String) -> String {
        let base = raw.split(separator: ";", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? raw
        return base.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    public static func defaultFilename(for mimeType: String) -> String {
        switch normalizeMimeType(mimeType) {
        case "application/pdf": return "documento.pdf"
        case "image/png": return "imagem.png"
        case "image/jpeg": return "imagem.jpg"
        case "image/webp": return "imagem.webp"
        case "image/heic": return "imagem.heic"
        case "text/markdown": return "nota.md"
        case "text/plain": return "nota.txt"
        default: return "arquivo"
        }
    }

    public static func sanitizeFilename(_ raw: String?, mimeType: String, limits: VoiceShareLimits = .default) -> String {
        let fallback = defaultFilename(for: mimeType)
        guard let raw, !raw.isEmpty else { return fallback }

        // Strip controls, bidi overrides, and BOM.
        var cleanedScalars: [Unicode.Scalar] = []
        cleanedScalars.reserveCapacity(raw.unicodeScalars.count)
        for s in raw.unicodeScalars {
            if isControlOrBidiOrBOM(s.value) { continue }
            cleanedScalars.append(s)
        }
        let cleaned = String(String.UnicodeScalarView(cleanedScalars))
        // Take basename across both POSIX '/' and Windows '\\'.
        let parts = cleaned.split(whereSeparator: { $0 == "/" || $0 == "\\" })
        guard let lastPart = parts.last else { return fallback }
        var base = String(lastPart).trimmingCharacters(in: .whitespacesAndNewlines)

        // Replace unsafe filesystem chars with '-'.
        var safe = ""
        safe.reserveCapacity(base.count)
        for s in base.unicodeScalars {
            switch s.value {
            case 0x3C, 0x3E, 0x3A, 0x22, 0x7C, 0x3F, 0x2A: // < > : " | ? *
                safe.append("-")
            default:
                safe.unicodeScalars.append(s)
            }
        }
        base = safe.trimmingCharacters(in: .whitespacesAndNewlines)
        while let first = base.first, first == "." || first.isWhitespace {
            base.removeFirst()
        }
        base = base.trimmingCharacters(in: .whitespacesAndNewlines)
        if base.isEmpty || base == "." || base == ".." {
            return fallback
        }

        // Truncate preserving file extension when possible.
        if base.unicodeScalars.count > limits.maxFilenameScalars {
            if let dot = base.lastIndex(of: "."), dot != base.startIndex {
                let ext = String(base[dot...])
                let extLen = ext.unicodeScalars.count
                if extLen > 1 && extLen < limits.maxFilenameScalars {
                    let stemCap = limits.maxFilenameScalars - extLen
                    let stem = String(base[..<dot].unicodeScalars.prefix(stemCap))
                    return stem + ext
                }
            }
            return String(base.unicodeScalars.prefix(limits.maxFilenameScalars))
        }
        return base
    }

    private static func isBidiOrBOM(_ v: UInt32) -> Bool {
        v == 0xFEFF || v == 0x200E || v == 0x200F || (v >= 0x202A && v <= 0x202E) || (v >= 0x2066 && v <= 0x2069)
    }

    private static func isControlOrBidiOrBOM(_ v: UInt32) -> Bool {
        v <= 0x1F || v == 0x7F || isBidiOrBOM(v)
    }

    private static func hasForbiddenTextChars(_ value: String) -> Bool {
        for s in value.unicodeScalars {
            let v = s.value
            if isBidiOrBOM(v) { return true }
            if v == 0x0A || v == 0x0D || v == 0x09 { continue }
            if v <= 0x1F || v == 0x7F { return true }
        }
        return false
    }

    private static func hasForbiddenUrlChars(_ value: String) -> Bool {
        for s in value.unicodeScalars {
            if isControlOrBidiOrBOM(s.value) { return true }
        }
        // Check percent-encoded controls, UTF-8 BOM (%EF%BB%BF), and UTF-8 bidi overrides.
        let upper = value.uppercased()
        if upper.contains("%EF%BB%BF") { return true }
        let forbiddenBidiPercent = [
            "%E2%80%8E", "%E2%80%8F",
            "%E2%80%AA", "%E2%80%AB", "%E2%80%AC", "%E2%80%AD", "%E2%80%AE",
            "%E2%81%A6", "%E2%81%A7", "%E2%81%A8", "%E2%81%A9",
        ]
        for seq in forbiddenBidiPercent where upper.contains(seq) {
            return true
        }
        let bytes = Array(upper.utf8)
        if bytes.count >= 3 {
            var i = 0
            while i + 2 < bytes.count {
                if bytes[i] == 0x25, let hi = hexValue(bytes[i + 1]), let lo = hexValue(bytes[i + 2]) {
                    let code = (hi << 4) | lo
                    if code <= 0x1F || code == 0x7F {
                        return true
                    }
                    i += 3
                } else {
                    i += 1
                }
            }
        }
        return false
    }

    private static func hexValue(_ b: UInt8) -> UInt8? {
        if b >= 0x30 && b <= 0x39 { return b - 0x30 }
        if b >= 0x41 && b <= 0x46 { return b - 0x41 + 10 }
        return nil
    }

    /// RFC 3629 strict UTF-8 byte validator (rejects overlongs, UTF-16 surrogates, > U+10FFFF, truncated sequences).
    private static func isValidUTF8(_ bytes: [UInt8]) -> Bool {
        var i = 0
        let count = bytes.count
        while i < count {
            let b0 = bytes[i]
            if b0 <= 0x7F {
                i += 1
            } else if b0 >= 0xC2 && b0 <= 0xDF {
                guard i + 1 < count else { return false }
                let b1 = bytes[i + 1]
                guard (b1 & 0xC0) == 0x80 else { return false }
                i += 2
            } else if b0 >= 0xE0 && b0 <= 0xEF {
                guard i + 2 < count else { return false }
                let b1 = bytes[i + 1]
                let b2 = bytes[i + 2]
                guard (b1 & 0xC0) == 0x80 && (b2 & 0xC0) == 0x80 else { return false }
                if b0 == 0xE0 && b1 < 0xA0 { return false } // overlong
                if b0 == 0xED && b1 >= 0xA0 { return false } // UTF-16 surrogate
                i += 3
            } else if b0 >= 0xF0 && b0 <= 0xF4 {
                guard i + 3 < count else { return false }
                let b1 = bytes[i + 1]
                let b2 = bytes[i + 2]
                let b3 = bytes[i + 3]
                guard (b1 & 0xC0) == 0x80 && (b2 & 0xC0) == 0x80 && (b3 & 0xC0) == 0x80 else { return false }
                if b0 == 0xF0 && b1 < 0x90 { return false } // overlong
                if b0 == 0xF4 && b1 >= 0x90 { return false } // > U+10FFFF
                i += 4
            } else {
                return false
            }
        }
        return true
    }
}
