import Foundation
import Testing
@testable import TucanoCore

/// What an agent asks with ask_user (src/shared/questions.ts), as the app reads and answers it.
@Suite("Questions with decisions")
struct QuestionsTests {
    private func decode<T: Decodable>(_ json: String, as: T.Type = T.self) throws -> T { try JSONDecoder().decode(T.self, from: Data(json.utf8)) }

    private let choice = Decision(question: "Aprova publicar a divisão?", kind: .single, options: [DecisionOption(label: "Aprovar divisão"), DecisionOption(label: "Revisar divisão")])
    private let several = Decision(question: "Onde publicar?", kind: .multiple, options: [DecisionOption(label: "Blog"), DecisionOption(label: "LinkedIn"), DecisionOption(label: "X")])
    private let free = Decision(question: "Algum recado?", kind: .text)

    @Test("a waiting reply reads its decisions and what was answered so far")
    func decodes() throws {
        let m = try decode(#"""
        {"id":"m","conversationId":"c","author":{"kind":"agent","id":"a"},"text":"Dividi assim.","at":1,
         "run":{"status":"waiting_input","steps":[],"question":"1. Aprova publicar a divisão? (Aprovar divisão | Revisar divisão)\n2. Algum recado?",
                "questions":[{"question":"Aprova publicar a divisão?","kind":"single","options":[{"label":"Aprovar divisão","description":"Publica hoje"},{"label":"Revisar divisão"}]},
                             {"question":"Algum recado?","kind":"text"}],
                "answers":[{"chosen":[0]},null],"askedTo":"p2"}}
        """#, as: Message.self)
        let run = try #require(m.run)
        #expect(run.decisions.count == 2)
        #expect(run.decisions[0].kind == .single && run.decisions[0].options?.map(\.label) == ["Aprovar divisão", "Revisar divisão"])
        #expect(run.decisions[0].options?[0].description == "Publica hoje" && run.decisions[0].options?[1].description == nil)
        #expect(run.decisions[1].kind == .text && run.decisions[1].options == nil)
        #expect(run.answers.count == 2 && run.answers[0]?.chosen == [0] && run.answers[1] == nil)
        #expect(!run.answeredInText && run.askedTo == "p2")
        #expect(Decisions.firstUnanswered(run.decisions, run.answers) == 1)
    }

    @Test("a reply from before decisions reads its question as one text decision; one that asked nothing, none")
    func fallback() throws {
        let old = try decode(#"{"status":"waiting_input","steps":[],"question":"Pra quando?"}"#, as: Run.self)
        #expect(old.questions.isEmpty && old.answers.isEmpty)
        #expect(old.decisions == [Decision(question: "Pra quando?", kind: .text)])
        let none = try decode(#"{"status":"done","steps":[]}"#, as: Run.self)
        #expect(none.decisions.isEmpty)
    }

    @Test("an answered card keeps what was sent and which message sent it")
    func answered() throws {
        let run = try decode(#"{"status":"done","steps":[],"questions":[{"question":"?","kind":"text"}],"answers":[{"text":"amanhã"}],"answeredInText":true,"answerMessage":"m2","answerTyped":"e mais isso","answeredBy":"p1"}"#, as: Run.self)
        #expect(run.answeredInText && run.answerMessage == "m2" && run.answerTyped == "e mais isso" && run.answeredBy == "p1")
        #expect(run.answers.first??.text == "amanhã")
    }

    @Test("a kind this app doesn't know reads as a choice with options, a text without")
    func unknownKind() throws {
        let d = try decode(#"{"question":"?","kind":"ranking","options":[{"label":"A"}]}"#, as: Decision.self)
        #expect(d.kind == .single)
        let t = try decode(#"{"question":"?"}"#, as: Decision.self)
        #expect(t.kind == .text)
    }

    @Test("a question in the inbox brings its decisions and answers")
    func inbox() throws {
        let q = try decode(#"{"id":"q","agentId":"a","text":"1. A? (x | y)","askedTo":"p2","requestedBy":"p1","state":"open","deadlineAt":1,"createdAt":1,"decisions":[{"question":"A?","kind":"single","options":[{"label":"x"},{"label":"y"}]}],"answers":[null]}"#, as: Question.self)
        #expect(q.decisions.first?.options?.count == 2 && q.answers == [nil])
        let older = try decode(#"{"id":"q","agentId":"a","text":"?","askedTo":"p2","requestedBy":"p1","state":"open","deadlineAt":1,"createdAt":1}"#, as: Question.self)
        #expect(older.decisions.isEmpty && older.answers.isEmpty)
        #expect(q.headline == "A?" && older.headline == "?")
    }

    @Test("a draft becomes an answer only when it says something")
    func drafts() {
        #expect(choice.answer(from: AnswerDraft()) == nil)
        #expect(choice.answer(from: AnswerDraft(chosen: [1])) == Answer(chosen: [1]))
        // In a single choice, "Something else" wins over a ticked option.
        #expect(choice.answer(from: AnswerDraft(chosen: [1], other: "  outra  ")) == Answer(other: "outra"))
        #expect(several.answer(from: AnswerDraft(chosen: [2, 0])) == Answer(chosen: [0, 2]))
        #expect(several.answer(from: AnswerDraft(chosen: [1], other: "Threads")) == Answer(chosen: [1], other: "Threads"))
        #expect(several.answer(from: AnswerDraft(other: " ")) == nil)
        #expect(free.answer(from: AnswerDraft(text: "  ")) == nil)
        #expect(free.answer(from: AnswerDraft(text: " até sexta ")) == Answer(text: "até sexta"))
    }

    @Test("an answer, in words")
    func labels() {
        #expect(choice.label(of: Answer(chosen: [0])) == "Aprovar divisão")
        #expect(several.label(of: Answer(chosen: [2, 0], other: "Threads")) == "Blog, X, Outra coisa: Threads")
        #expect(several.label(of: Answer(chosen: [7])) == "") // an option that isn't there
        #expect(free.label(of: Answer(text: "até sexta")) == "até sexta")
        #expect(free.label(of: .skip) == "(pulou)")
    }

    @Test("answered, skipped, or not yet")
    func answeredOrNot() {
        #expect(!Answer().isAnswered && Answer.skip.isAnswered && Answer(chosen: [0]).isAnswered && !Answer(chosen: []).isAnswered)
        let none: Answer? = nil
        #expect(!none.isAnswered)
        #expect(Decisions.firstUnanswered([choice, several, free], [Answer(chosen: [0]), .skip]) == 2)
        #expect(Decisions.firstUnanswered([choice], [Answer(other: "x")]) == nil)
        #expect(Decisions.firstUnanswered([choice, free], nil) == 0)
        #expect(Decisions.padded([Answer(chosen: [0])], to: 3) == [Answer(chosen: [0]), nil, nil])
    }

    @Test("an answer goes up as the server takes it")
    func wire() {
        #expect(Answer(chosen: [0, 2], other: "x").json == .object(["chosen": .array([.number(0), .number(2)]), "other": .string("x")]))
        #expect(Answer(text: "ok").json == .object(["text": .string("ok")]))
        #expect(Answer.skip.json == .object(["skipped": .bool(true)]))
    }
}
