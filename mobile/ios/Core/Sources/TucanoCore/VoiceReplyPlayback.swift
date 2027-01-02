import Foundation

public enum VoiceLocale: String, Sendable, Equatable, Hashable, Codable {
    case ptBR = "pt-BR"
    case enUS = "en-US"
}

public enum VoicePlaybackStatus: String, Sendable, Equatable, Hashable, Codable {
    case idle
    case playing
    case paused
    case stopped
    case bargedIn
}

public struct VoicePlaybackConfig: Sendable, Equatable, Hashable, Codable {
    public var minRate: Double
    public var maxRate: Double
    public var defaultRate: Double
    public var maxChunkScalars: Int
    public var maxQueueChunks: Int

    public init(
        minRate: Double = 0.75,
        maxRate: Double = 1.75,
        defaultRate: Double = 1.0,
        maxChunkScalars: Int = 180,
        maxQueueChunks: Int = 64
    ) {
        self.minRate = minRate
        self.maxRate = maxRate
        self.defaultRate = defaultRate
        self.maxChunkScalars = maxChunkScalars
        self.maxQueueChunks = maxQueueChunks
    }

    private enum CodingKeys: String, CodingKey {
        case minRate
        case maxRate
        case defaultRate
        case maxChunkScalars
        case maxQueueChunks
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.minRate = try container.decodeIfPresent(Double.self, forKey: .minRate) ?? 0.75
        self.maxRate = try container.decodeIfPresent(Double.self, forKey: .maxRate) ?? 1.75
        self.defaultRate = try container.decodeIfPresent(Double.self, forKey: .defaultRate) ?? 1.0
        self.maxChunkScalars = try container.decodeIfPresent(Int.self, forKey: .maxChunkScalars) ?? 180
        self.maxQueueChunks = try container.decodeIfPresent(Int.self, forKey: .maxQueueChunks) ?? 64
    }
}

public struct VoicePlaybackChunk: Sendable, Equatable, Hashable, Codable {
    public var id: String
    public var replyId: String
    public var text: String
    public var locale: VoiceLocale

    public init(id: String, replyId: String, text: String, locale: VoiceLocale = .ptBR) {
        self.id = id
        self.replyId = replyId
        self.text = text
        self.locale = locale
    }

    private enum CodingKeys: String, CodingKey {
        case id
        case replyId
        case text
        case locale
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.id = try container.decodeIfPresent(String.self, forKey: .id) ?? ""
        self.replyId = try container.decodeIfPresent(String.self, forKey: .replyId) ?? ""
        self.text = try container.decodeIfPresent(String.self, forKey: .text) ?? ""
        self.locale = try container.decodeIfPresent(VoiceLocale.self, forKey: .locale) ?? .ptBR
    }
}

public struct VoiceReplyPlaybackState: Sendable, Equatable, Hashable, Codable {
    public var status: VoicePlaybackStatus
    public var rate: Double
    public var currentChunk: VoicePlaybackChunk?
    public var queue: [VoicePlaybackChunk]
    public var lastInterruptedReplyId: String?
    public var completedChunkCount: Int

    public init(
        status: VoicePlaybackStatus = .idle,
        rate: Double = 1.0,
        currentChunk: VoicePlaybackChunk? = nil,
        queue: [VoicePlaybackChunk] = [],
        lastInterruptedReplyId: String? = nil,
        completedChunkCount: Int = 0
    ) {
        self.status = status
        self.rate = rate
        self.currentChunk = currentChunk
        self.queue = queue
        self.lastInterruptedReplyId = lastInterruptedReplyId
        self.completedChunkCount = completedChunkCount
    }

    private enum CodingKeys: String, CodingKey {
        case status
        case rate
        case currentChunk
        case queue
        case lastInterruptedReplyId
        case completedChunkCount
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.status = try container.decodeIfPresent(VoicePlaybackStatus.self, forKey: .status) ?? .idle
        self.rate = try container.decodeIfPresent(Double.self, forKey: .rate) ?? 1.0
        self.currentChunk = try container.decodeIfPresent(VoicePlaybackChunk.self, forKey: .currentChunk)
        self.queue = try container.decodeIfPresent([VoicePlaybackChunk].self, forKey: .queue) ?? []
        self.lastInterruptedReplyId = try container.decodeIfPresent(String.self, forKey: .lastInterruptedReplyId)
        self.completedChunkCount = try container.decodeIfPresent(Int.self, forKey: .completedChunkCount) ?? 0
    }
}

public enum VoiceSpeechSanitizer {
    static func secretReplacement(for locale: VoiceLocale) -> String {
        switch locale {
        case .ptBR: return "um dado sensível oculto"
        case .enUS: return "a hidden sensitive credential"
        }
    }

    public static func stripControlAndBidi(_ input: String) -> String {
        var result = String()
        result.reserveCapacity(input.utf8.count)
        for scalar in input.unicodeScalars {
            let v = scalar.value
            let isControl = (v <= 0x08) || v == 0x0B || v == 0x0C || (v >= 0x0E && v <= 0x1F) || v == 0x7F
            let isBidi = v == 0x200E || v == 0x200F || (v >= 0x202A && v <= 0x202E) || (v >= 0x2066 && v <= 0x2069) || v == 0xFEFF
            if !isControl && !isBidi {
                result.unicodeScalars.append(scalar)
            }
        }
        return result
    }

    public static func redactSecrets(_ input: String, locale: VoiceLocale) -> String {
        let secret = secretReplacement(for: locale)
        var text = replaceLiteral(
            #"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"#,
            in: input,
            with: secret
        )
        text = replacePreservingTrailingPunctuation(
            #"\bBearer\s+[A-Za-z0-9._~+/=-]{12,}"#,
            in: text,
            options: [.caseInsensitive],
            with: secret
        )
        text = replacePreservingTrailingPunctuation(
            #"\b[A-Za-z0-9_]*(?:cookie|token|code|secret|password|apikey|api_key|tucano)\s*[=:]\s*[^\s,;)'"`]{8,}"#,
            in: text,
            options: [.caseInsensitive],
            with: secret
        )
        let tailPatterns: [(String, NSRegularExpression.Options)] = [
            (#"sk_(?:live|test)_[A-Za-z0-9]{12,}"#, []),
            (#"sk-[A-Za-z0-9_-]{12,}"#, []),
            (#"gh[pousr]_[A-Za-z0-9]{16,}"#, []),
            (#"AIza[0-9A-Za-z_-]{20,}"#, []),
            (#"xox[baprs]-[A-Za-z0-9-]{12,}"#, []),
            (#"\bp_[A-Za-z0-9_-]{20,}"#, []),
        ]
        for (pattern, options) in tailPatterns {
            text = replaceLiteral(pattern, in: text, options: options, with: secret)
        }
        return text
    }

    private static func replacePreservingTrailingPunctuation(
        _ pattern: String,
        in text: String,
        options: NSRegularExpression.Options = [],
        with replacement: String
    ) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: options) else {
            return text
        }
        let matches = regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
        if matches.isEmpty { return text }
        var out = text
        for match in matches.reversed() {
            guard let range = Range(match.range, in: out) else { continue }
            var matched = String(out[range])
            var suffix = ""
            while let last = matched.last, ".,;!?:".contains(last) {
                suffix.insert(last, at: suffix.startIndex)
                matched.removeLast()
            }
            out.replaceSubrange(range, with: replacement + suffix)
        }
        return out
    }

    public static func sanitize(_ markdown: String, locale: VoiceLocale = .ptBR) -> String {
        let codePhrase = locale == .ptBR ? " Enviei um bloco de código. " : " Shared a code block. "
        let linkPhrase = locale == .ptBR ? "um link" : "a link"
        let pathPhrase = locale == .ptBR ? "um caminho de arquivo" : "a file path"

        // 1. Control & bidi override removal
        var text = stripControlAndBidi(markdown)
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")

        // 2. Fenced code blocks (closed and trailing unclosed)
        text = replaceLiteral(#"```[^\n]*\n?[\s\S]*?```"#, in: text, with: codePhrase)
        text = replaceLiteral(#"```[^\n]*\n?[\s\S]*$"#, in: text, with: codePhrase)

        // 3. Redact secrets before any further rewriting
        text = redactSecrets(text, locale: locale)

        // 4. Markdown images and links
        text = replaceTemplate(#"!\[([^\]]*)\]\([^)]+\)"#, in: text, template: "$1")
        text = replaceTemplate(#"\[([^\]]+)\]\([^)]+\)"#, in: text, template: "$1")

        // 5. Raw URLs (preserving trailing sentence punctuation)
        text = replaceURLs(in: text, with: linkPhrase)

        // 6. Long paths (>= 3 segments or > 40 scalars)
        text = replaceLongPaths(in: text, with: pathPhrase)

        // 7. Markdown formatting
        text = replaceTemplate(#"^[ \t]*#{1,6}[ \t]+"#, in: text, options: [.anchorsMatchLines], template: "")
        text = replaceTemplate(#"^[ \t]*>[ \t]?"#, in: text, options: [.anchorsMatchLines], template: "")
        text = replaceTemplate(#"^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+"#, in: text, options: [.anchorsMatchLines], template: "")
        text = replaceTemplate(#"^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$"#, in: text, options: [.anchorsMatchLines], template: "")
        text = replaceTemplate(#"`([^`]+)`"#, in: text, template: "$1")
        text = replaceTemplate(#"\*\*([^*]+)\*\*"#, in: text, template: "$1")
        text = replaceTemplate(#"__([^_]+)__"#, in: text, template: "$1")
        text = replaceTemplate(#"~~([^~]+)~~"#, in: text, template: "$1")
        text = replaceTemplate(#"\*([^*]+)\*"#, in: text, template: "$1")
        text = replaceTemplate(#"(^|[\s(\[])_([^_\n]+)_([\s.,!?;:)\]]|$)"#, in: text, template: "$1$2$3")

        // 8. Collapse whitespace and trim
        return collapseWhitespace(text)
    }

    static func collapseWhitespace(_ input: String) -> String {
        replaceLiteral(#"\s+"#, in: input, with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func replaceLiteral(
        _ pattern: String,
        in text: String,
        options: NSRegularExpression.Options = [],
        with replacement: String
    ) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: options) else { return text }
        let escaped = NSRegularExpression.escapedTemplate(for: replacement)
        let range = NSRange(text.startIndex..., in: text)
        return regex.stringByReplacingMatches(in: text, options: [], range: range, withTemplate: escaped)
    }

    private static func replaceTemplate(
        _ pattern: String,
        in text: String,
        options: NSRegularExpression.Options = [],
        template: String
    ) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: options) else { return text }
        let range = NSRange(text.startIndex..., in: text)
        return regex.stringByReplacingMatches(in: text, options: [], range: range, withTemplate: template)
    }

    private static func replaceURLs(in text: String, with linkPhrase: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: #"https?://[^\s)]+"#) else { return text }
        let matches = regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
        if matches.isEmpty { return text }
        var out = text
        for match in matches.reversed() {
            guard let range = Range(match.range, in: out) else { continue }
            var matched = String(out[range])
            var suffix = ""
            while let last = matched.last, ".,;!?:".contains(last) {
                suffix.insert(last, at: suffix.startIndex)
                matched.removeLast()
            }
            out.replaceSubrange(range, with: linkPhrase + suffix)
        }
        return out
    }

    private static func replaceLongPaths(in text: String, with pathPhrase: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: #"(^|[\s(\['"`])(\/(?:[A-Za-z0-9._-]+\/)+[A-Za-z0-9._-]+)"#) else {
            return text
        }
        let matches = regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
        if matches.isEmpty { return text }
        var out = text
        for match in matches.reversed() {
            guard let pathRange = Range(match.range(at: 2), in: out) else { continue }
            let path = String(out[pathRange])
            let slashCount = path.unicodeScalars.filter { $0.value == 0x2F }.count
            if slashCount >= 3 || path.unicodeScalars.count > 40 {
                out.replaceSubrange(pathRange, with: pathPhrase)
            }
        }
        return out
    }
}

public enum VoiceSpeechChunker {
    private static let abbreviations: Set<String> = [
        "dr", "dra", "sr", "sra", "prof", "profa",
        "mr", "mrs", "ms", "st", "vs", "etc",
        "ex", "p.ex", "e.g", "i.e", "fig", "nº",
        "no", "vol", "pag", "pág", "art", "obs",
    ]

    public static func split(_ text: String, maxChunkScalars: Int = 180) -> [String] {
        let normalized = VoiceSpeechSanitizer.collapseWhitespace(text)
        if normalized.isEmpty { return [] }
        let limit = max(1, maxChunkScalars)

        let sentences = splitSentences(normalized)
        var chunks: [String] = []
        for sentence in sentences {
            let trimmed = sentence.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            if trimmed.unicodeScalars.count <= limit {
                chunks.append(trimmed)
            } else {
                chunks.append(contentsOf: splitLongSentence(trimmed, limit: limit))
            }
        }
        return chunks
    }

    private static func splitSentences(_ text: String) -> [String] {
        let chars = Array(text)
        var sentences: [String] = []
        var start = 0
        var i = 0
        while i < chars.count {
            let ch = chars[i]
            if ch == "." || ch == "!" || ch == "?" {
                let isEnd = (i + 1 == chars.count)
                let nextIsSpace = (i + 1 < chars.count) && chars[i + 1].isWhitespace
                if isEnd || nextIsSpace {
                    var shouldSplit = true
                    if ch == "." {
                        if i > 0 && chars[i - 1] == "." {
                            shouldSplit = true
                        } else if i > 0 && chars[i - 1].isNumber && i + 1 < chars.count && chars[i + 1].isNumber {
                            shouldSplit = false
                        } else {
                            let token = previousToken(in: chars, before: i).lowercased()
                            if abbreviations.contains(token) {
                                shouldSplit = false
                            }
                        }
                    }
                    if shouldSplit {
                        let part = String(chars[start...i]).trimmingCharacters(in: .whitespacesAndNewlines)
                        if !part.isEmpty {
                            sentences.append(part)
                        }
                        var j = i + 1
                        while j < chars.count && chars[j].isWhitespace { j += 1 }
                        start = j
                        i = j
                        continue
                    }
                }
            }
            i += 1
        }
        if start < chars.count {
            let tail = String(chars[start...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if !tail.isEmpty {
                sentences.append(tail)
            }
        }
        return sentences
    }

    private static func previousToken(in chars: [Character], before index: Int) -> String {
        var j = index
        while j > 0 && !chars[j - 1].isWhitespace && !"([{\"'".contains(chars[j - 1]) {
            j -= 1
        }
        return String(chars[j..<index])
    }

    private static func splitLongSentence(_ sentence: String, limit: Int) -> [String] {
        var remaining = Array(sentence.unicodeScalars)
        var out: [String] = []
        while !remaining.isEmpty {
            if remaining.count <= limit {
                let part = String(String.UnicodeScalarView(remaining)).trimmingCharacters(in: .whitespacesAndNewlines)
                if !part.isEmpty { out.append(part) }
                break
            }

            // Prefer comma/semicolon boundary within limit
            var splitAt: Int? = nil
            var includePunct = false
            for idx in stride(from: limit - 1, through: 0, by: -1) {
                let v = remaining[idx].value
                if (v == 0x2C || v == 0x3B) && idx + 1 < remaining.count && remaining[idx + 1].value == 0x20 {
                    splitAt = idx + 1
                    includePunct = true
                    break
                }
            }

            if splitAt == nil {
                for idx in stride(from: limit, through: 1, by: -1) {
                    if idx < remaining.count && remaining[idx].value == 0x20 {
                        splitAt = idx
                        break
                    }
                }
            }

            if let cut = splitAt, cut > 0 {
                let slice = String(String.UnicodeScalarView(remaining[0..<cut]))
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if !slice.isEmpty {
                    out.append(slice)
                }
                var nextStart = cut
                if includePunct && nextStart < remaining.count && remaining[nextStart].value == 0x20 {
                    nextStart += 1
                } else {
                    while nextStart < remaining.count && remaining[nextStart].value == 0x20 {
                        nextStart += 1
                    }
                }
                remaining = Array(remaining[nextStart...])
            } else {
                let slice = String(String.UnicodeScalarView(remaining[0..<limit]))
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                if !slice.isEmpty { out.append(slice) }
                remaining = Array(remaining[limit...])
            }
        }
        return out
    }
}

public struct VoiceReplyPlayback: Sendable, Equatable, Hashable, Codable {
    public let config: VoicePlaybackConfig
    public private(set) var state: VoiceReplyPlaybackState

    public init(config: VoicePlaybackConfig = VoicePlaybackConfig(), state: VoiceReplyPlaybackState? = nil) {
        self.config = config
        if let state {
            self.state = state
        } else {
            let clamped = Self.clamp(config.defaultRate, min: config.minRate, max: config.maxRate, fallback: 1.0)
            self.state = VoiceReplyPlaybackState(rate: clamped)
        }
    }

    private enum CodingKeys: String, CodingKey {
        case config
        case state
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let config = try container.decodeIfPresent(VoicePlaybackConfig.self, forKey: .config) ?? VoicePlaybackConfig()
        let state = try container.decodeIfPresent(VoiceReplyPlaybackState.self, forKey: .state)
        self.init(config: config, state: state)
    }

    @discardableResult
    public mutating func enqueue(replyId: String, markdown: String, locale: VoiceLocale = .ptBR) -> [VoicePlaybackChunk] {
        let sanitized = VoiceSpeechSanitizer.sanitize(markdown, locale: locale)
        if sanitized.isEmpty { return [] }
        let parts = VoiceSpeechChunker.split(sanitized, maxChunkScalars: config.maxChunkScalars)
        let available = max(0, config.maxQueueChunks - state.queue.count)
        if available == 0 { return [] }
        let accepted = parts.prefix(available).enumerated().map { index, text in
            VoicePlaybackChunk(id: "\(replyId)#\(index)", replyId: replyId, text: text, locale: locale)
        }
        state.queue.append(contentsOf: accepted)
        return accepted
    }

    public mutating func play() {
        if state.status == .playing && state.currentChunk != nil { return }
        if state.currentChunk == nil {
            if !state.queue.isEmpty {
                state.currentChunk = state.queue.removeFirst()
            } else {
                state.status = .idle
                return
            }
        }
        state.status = .playing
    }

    public mutating func pause() {
        if state.status == .playing {
            state.status = .paused
        }
    }

    public mutating func resume() {
        if state.status == .paused && state.currentChunk != nil {
            state.status = .playing
        }
    }

    public mutating func skipNext() {
        guard state.currentChunk != nil || !state.queue.isEmpty else {
            state.status = .idle
            return
        }
        if !state.queue.isEmpty {
            state.currentChunk = state.queue.removeFirst()
        } else {
            state.currentChunk = nil
            state.status = .idle
        }
    }

    public mutating func advanceCompleted() {
        if state.currentChunk != nil {
            state.completedChunkCount += 1
        }
        if !state.queue.isEmpty {
            state.currentChunk = state.queue.removeFirst()
        } else {
            state.currentChunk = nil
            state.status = .idle
        }
    }

    public mutating func stop() {
        state.currentChunk = nil
        state.queue = []
        state.status = .stopped
    }

    public mutating func setRate(_ rate: Double) {
        guard rate.isFinite else { return }
        state.rate = Self.clamp(rate, min: config.minRate, max: config.maxRate, fallback: state.rate)
    }

    public mutating func bargeIn() {
        if let activeReply = state.currentChunk?.replyId ?? state.queue.first?.replyId {
            state.lastInterruptedReplyId = activeReply
        }
        state.currentChunk = nil
        state.queue = []
        state.status = .bargedIn
    }

    private static func clamp(_ value: Double, min lo: Double, max hi: Double, fallback: Double) -> Double {
        guard value.isFinite else { return fallback }
        return Swift.min(Swift.max(value, lo), hi)
    }
}
