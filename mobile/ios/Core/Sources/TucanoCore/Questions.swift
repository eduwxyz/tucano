import Foundation

// What an agent asks with ask_user (src/shared/questions.ts): one to four decisions, each a single
// choice, a multiple choice or a free text. The answers are kept on the asking message, one per
// decision, until the person sends them as their message.

public enum DecisionKind: String, Codable, Hashable, Sendable { case single, multiple, text }

public struct DecisionOption: Decodable, Hashable, Sendable {
    public var label: String
    public var description: String?

    enum K: String, CodingKey { case label, description }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        label = c.value(.label, "")
        description = (c.maybe(.description) as String?).flatMap { $0.isEmpty ? nil : $0 }
    }

    public init(label: String, description: String? = nil) { self.label = label; self.description = description }
}

public struct Decision: Decodable, Hashable, Sendable {
    public var question: String
    public var kind: DecisionKind
    public var options: [DecisionOption]? // single and multiple only

    enum K: String, CodingKey { case question, kind, options }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        question = c.value(.question, "")
        options = c.maybe(.options)
        // A kind this app doesn't know reads as a choice when it has options, as a text otherwise.
        kind = (c.maybe(.kind) as String?).flatMap(DecisionKind.init(rawValue:)) ?? (options?.isEmpty == false ? .single : .text)
    }

    public init(question: String, kind: DecisionKind, options: [DecisionOption]? = nil) {
        self.question = question
        self.kind = kind
        self.options = options
    }
}

/// One decision's answer: options picked (by index), "Something else", a text, or skipped.
public struct Answer: Decodable, Hashable, Sendable {
    public var chosen: [Int]?
    public var other: String?
    public var text: String?
    public var skipped: Bool?

    enum K: String, CodingKey { case chosen, other, text, skipped }
    public init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        chosen = c.maybe(.chosen)
        other = c.maybe(.other)
        text = c.maybe(.text)
        skipped = c.maybe(.skipped)
    }

    public init(chosen: [Int]? = nil, other: String? = nil, text: String? = nil, skipped: Bool? = nil) {
        self.chosen = chosen
        self.other = other
        self.text = text
        self.skipped = skipped
    }

    public static let skip = Answer(skipped: true)

    public var isAnswered: Bool { chosen?.isEmpty == false || other?.isEmpty == false || text?.isEmpty == false || skipped == true }

    /// As the server takes it (answerDecision's `answer`).
    public var json: JSON {
        var o: [String: JSON] = [:]
        if let chosen, !chosen.isEmpty { o["chosen"] = .array(chosen.map { .number(Double($0)) }) }
        if let other, !other.isEmpty { o["other"] = .string(other) }
        if let text, !text.isEmpty { o["text"] = .string(text) }
        if skipped == true { o["skipped"] = .bool(true) }
        return .object(o)
    }
}

/// What's on a decision's card before it's confirmed.
public struct AnswerDraft: Hashable, Sendable {
    public var chosen: [Int]
    public var other: String
    public var text: String

    public init(chosen: [Int] = [], other: String = "", text: String = "") { self.chosen = chosen; self.other = other; self.text = text }

    /// Back where an answer left it.
    public init(_ answer: Answer?) { self.init(chosen: answer?.chosen ?? [], other: answer?.other ?? "", text: answer?.text ?? "") }
}

/// What a waiting answer, or a person, might hold for a question: decided or not.
public extension Optional where Wrapped == Answer {
    var isAnswered: Bool { self?.isAnswered ?? false }
}

public extension Decision {
    /// A draft as this decision's answer, or nil while it says nothing yet.
    func answer(from draft: AnswerDraft) -> Answer? {
        let trim = { (s: String) in s.trimmingCharacters(in: .whitespacesAndNewlines) }
        if kind == .text { return trim(draft.text).isEmpty ? nil : Answer(text: trim(draft.text)) }
        let other = trim(draft.other)
        if kind == .single { return !other.isEmpty ? Answer(other: other) : draft.chosen.isEmpty ? nil : Answer(chosen: draft.chosen) }
        if draft.chosen.isEmpty && other.isEmpty { return nil }
        return Answer(chosen: draft.chosen.isEmpty ? nil : draft.chosen.sorted(), other: other.isEmpty ? nil : other)
    }

    /// What was chosen, in words: "Aprovar divisão", "A, B, Outra coisa: …", or the text.
    func label(of answer: Answer) -> String {
        if answer.skipped == true { return String(localized: "(pulou)", bundle: .main, comment: "a decision the person skipped") }
        if kind == .text { return answer.text ?? "" }
        var parts = (answer.chosen ?? []).sorted().compactMap { i in options.flatMap { i >= 0 && i < $0.count ? $0[i].label : nil } }
        if let other = answer.other, !other.isEmpty { parts.append(String(localized: "Outra coisa: \(other)", bundle: .main, comment: "an answer written in Something else")) }
        return parts.joined(separator: ", ")
    }

    /// A question from before the length limit, or written in paragraphs: it reads as text, not as a title.
    var isLong: Bool { question.count > 200 || question.contains("\n") }
}

public enum Decisions {
    /// The first decision still unanswered, or nil when all are.
    public static func firstUnanswered(_ questions: [Decision], _ answers: [Answer?]?) -> Int? {
        questions.indices.first { i in !(answers.flatMap { i < $0.count ? $0[i] : nil }).isAnswered }
    }

    /// The answers, one per decision (missing ones nil), whatever the server kept.
    public static func padded(_ answers: [Answer?]?, to count: Int) -> [Answer?] {
        (0..<count).map { i in answers.flatMap { i < $0.count ? $0[i] : nil } }
    }
}

public extension Run {
    /// The decisions asked. A message saved before decisions existed has only a question: it reads as one text decision.
    var decisions: [Decision] {
        if !questions.isEmpty { return questions }
        return question.map { [Decision(question: $0, kind: .text)] } ?? []
    }
}

public extension Question {
    /// What it asks, in a line: the first decision (and how many more), or the text of one from before decisions.
    var headline: String {
        guard let first = decisions.first else { return text }
        return decisions.count > 1 ? "\(first.question) (+\(decisions.count - 1))" : first.question
    }
}
