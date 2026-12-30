import { describe, expect, test } from 'vitest'
import { Inbox, Message, parseJSON } from '../Models'
import { Answer, AnswerDraft, Decision, DecisionOption, Decisions } from '../Questions'
import { encodeJSON } from '../Models'

/** What an agent asks with ask_user, as src/shared/questions.ts reads it. */
describe('QuestionsTests', () => {
  const split = new Decision({
    question: 'Aprova publicar a divisão?',
    kind: 'single',
    options: [new DecisionOption({ label: 'Aprovar divisão' }), new DecisionOption({ label: 'Revisar divisão', description: 'Volto pra ajustar' })],
  })
  const channels = new Decision({
    question: 'Onde publicar?',
    kind: 'multiple',
    options: [new DecisionOption({ label: 'Blog' }), new DecisionOption({ label: 'LinkedIn' }), new DecisionOption({ label: 'X' })],
  })
  const note = new Decision({ question: 'Algo mais?', kind: 'text' })

  const message = (run: string) =>
    Message.decode(parseJSON(`{"id":"m1","conversationId":"c1","author":{"kind":"agent","id":"a1"},"text":"Pronto.","at":1,"run":${run}}`))

  test('reads the decisions, the answers saved so far and whether it was answered in text', () => {
    const m = message(
      `{"status":"waiting_input","question":"1. Aprova publicar a divisão? (Aprovar divisão | Revisar divisão)",
         "questions":[{"question":"Aprova publicar a divisão?","kind":"single","options":[{"label":"Aprovar divisão"},{"label":"Revisar divisão","description":"Volto pra ajustar"}]},
                      {"question":"Onde publicar?","kind":"multiple","options":[{"label":"Blog"},{"label":"LinkedIn"},{"label":"X"}]},
                      {"question":"Algo mais?","kind":"text"}],
         "answers":[{"chosen":[0]},null,{"text":"não"}],"answeredInText":true,"askedTo":"p2"}`,
    )
    const run = m.run!
    expect(run.questions).toEqual([split, channels, note])
    expect(run.answers).toEqual([new Answer({ chosen: [0] }), null, new Answer({ text: 'não' })])
    expect(run.answeredInText).toBe(true)
    expect(run.askedTo).toBe('p2')
    expect(Decisions.of(run)).toEqual(run.questions)
  })

  test('a message from before decisions reads as one text decision, and one without a question has none', () => {
    const old = message('{"status":"waiting_input","question":"Qual o prazo?"}').run!
    expect(old.questions.length === 0 && old.answers === null && !old.answeredInText).toBe(true)
    expect(Decisions.of(old)).toEqual([new Decision({ question: 'Qual o prazo?', kind: 'text' })])
    expect(Decisions.of(message('{"status":"done"}').run).length).toBe(0)
    expect(Decisions.of(null).length).toBe(0)
  })

  test("reads leniently what it doesn't expect", () => {
    const run = message(
      `{"status":"waiting_input","questions":[{"question":"Qual?","kind":"weird","options":[{"label":"A"}]},{"question":"Sem opções","kind":"single"},{"question":"Escreva","kind":"text","options":[{"label":"ignored"}]}],
         "answers":[{"chosen":["x"]},42,{"skipped":true}]}`,
    ).run!
    expect(run.questions[0].kind).toBe('text') // an unknown kind: a text, its options dropped
    expect(run.questions[0].isText && run.questions[0].options === null).toBe(true)
    expect(run.questions[1].isText).toBe(true) // a choice without options can only be written
    expect(run.questions[2].options).toBeNull()
    expect(run.answers).toEqual([new Answer(), null, new Answer({ skipped: true })])
  })

  test("the inbox's question carries its decisions and answers", () => {
    const inbox = Inbox.decode(
      parseJSON(`{"approvals":[],"questions":[{"id":"m1","agentId":"a1","text":"1. Aprova? (Sim | Não)","askedTo":"p1","requestedBy":"p1","state":"open","deadlineAt":0,"createdAt":1,
         "decisions":[{"question":"Aprova?","kind":"single","options":[{"label":"Sim"},{"label":"Não"}]}],"answers":[null]},
         {"id":"m2","agentId":"a1","text":"Qual o prazo?","askedTo":"p1","requestedBy":"p1","state":"open","deadlineAt":0,"createdAt":2}]}`),
    )
    expect(inbox.questions[0].decisions.length).toBe(1)
    expect(inbox.questions[0].decisions[0].options?.map((o) => o.label)).toEqual(['Sim', 'Não'])
    expect(inbox.questions[0].answers).toEqual([null])
    expect(inbox.questions[1].decisions.length === 0 && inbox.questions[1].answers === null).toBe(true)
  })

  test('a document waiting for approval carries who saved it, where, which version and its address', () => {
    const inbox = Inbox.decode(parseJSON('{"approvals":[],"questions":[],"documents":[{"doc":{"id":"d1","folderId":"f1","name":"Relatório de incidente 03-11.md","kind":"markdown","summary":"Queda do login em 3/11","size":812,"hash":"x","version":2,"origin":{"agentId":"lia"},"updatedBy":"agent:lia","updatedAt":1700000000000,"status":"review"},"folderPath":["Engenharia","Incidentes"]}],"docDates":[]}'))
    expect(inbox.documents.length).toBe(1)
    const d = inbox.documents[0]
    expect([d.id, d.name, d.kind]).toEqual(['d1', 'Relatório de incidente 03-11.md', 'markdown'])
    expect(d.version).toBe(2)
    expect(d.agentId).toBe('lia')
    expect(d.personId).toBeNull()
    expect(d.folder).toEqual(['Engenharia', 'Incidentes'])
    expect(d.path).toBe('doc/d1/Relat%C3%B3rio%20de%20incidente%2003-11.md')
    // An older server says nothing of documents; one that can't be read doesn't take the others with it.
    expect(Inbox.decode(parseJSON('{"approvals":[],"questions":[]}')).documents).toEqual([])
    expect(Inbox.decode(parseJSON('{"documents":[{"doc":{}},{"doc":{"id":"d2"},"folderPath":[]}]}')).documents.length).toBe(1)
  })

  test('what counts as answered', () => {
    expect(Decisions.isAnswered(null)).toBe(false)
    expect(Decisions.isAnswered(new Answer())).toBe(false)
    expect(Decisions.isAnswered(new Answer({ chosen: [] }))).toBe(false)
    expect(Decisions.isAnswered(new Answer({ chosen: [1] }))).toBe(true)
    expect(Decisions.isAnswered(new Answer({ other: 'outra' }))).toBe(true)
    expect(Decisions.isAnswered(new Answer({ text: 'x' }))).toBe(true)
    expect(Decisions.isAnswered(new Answer({ skipped: true }))).toBe(true)
    const qs = [split, channels, note]
    expect(Decisions.firstUnanswered(qs, null)).toBe(0)
    expect(Decisions.firstUnanswered(qs, [new Answer({ chosen: [0] })])).toBe(1)
    expect(Decisions.firstUnanswered(qs, [new Answer({ chosen: [0] }), null, new Answer({ text: 'x' })])).toBe(1)
    expect(Decisions.firstUnanswered(qs, [new Answer({ chosen: [0] }), new Answer({ skipped: true }), new Answer({ text: 'x' })])).toBe(-1)
  })

  test("a draft becomes an answer as the web's card makes it", () => {
    // Text: trimmed, and nothing when blank.
    expect(Decisions.draftAnswer(note, new AnswerDraft({ text: '  ' }))).toBeNull()
    expect(Decisions.draftAnswer(note, new AnswerDraft({ text: ' sim ' }))).toEqual(new Answer({ text: 'sim' }))
    // Single: "Something else" wins over a pick.
    expect(Decisions.draftAnswer(split, new AnswerDraft())).toBeNull()
    expect(Decisions.draftAnswer(split, new AnswerDraft({ chosen: [1] }))).toEqual(new Answer({ chosen: [1] }))
    expect(Decisions.draftAnswer(split, new AnswerDraft({ chosen: [1], other: ' depois ' }))).toEqual(new Answer({ other: 'depois' }))
    // Multiple: picks sorted, with "Something else" alongside.
    expect(Decisions.draftAnswer(channels, new AnswerDraft({ other: ' ' }))).toBeNull()
    expect(Decisions.draftAnswer(channels, new AnswerDraft({ chosen: [2, 0] }))).toEqual(new Answer({ chosen: [0, 2] }))
    expect(Decisions.draftAnswer(channels, new AnswerDraft({ chosen: [1], other: 'Threads' }))).toEqual(new Answer({ chosen: [1], other: 'Threads' }))
    expect(Decisions.draftAnswer(channels, new AnswerDraft({ other: 'Threads' }))).toEqual(new Answer({ other: 'Threads' }))
    expect(AnswerDraft.of(new Answer({ chosen: [1], other: 'x' }))).toEqual(new AnswerDraft({ chosen: [1], other: 'x', text: '' }))
  })

  test('an answer in words', () => {
    expect(Decisions.answerLabel(split, new Answer({ chosen: [1] }))).toBe('Revisar divisão')
    expect(Decisions.answerLabel(split, new Answer({ other: 'depois' }))).toBe('Outra coisa: depois')
    expect(Decisions.answerLabel(channels, new Answer({ chosen: [2, 0], other: 'Threads' }))).toBe('Blog, X, Outra coisa: Threads')
    expect(Decisions.answerLabel(channels, new Answer({ chosen: [0, 9] }))).toBe('Blog') // an index past the options is left out
    expect(Decisions.answerLabel(note, new Answer({ text: 'não' }))).toBe('não')
    expect(Decisions.answerLabel(split, new Answer({ skipped: true }))).toBe('(pulou)')
  })

  test('an answer goes up as the server reads it', () => {
    expect(encodeJSON(new Answer({ chosen: [0, 2], other: 'Threads' }).json)).toBe('{"chosen":[0,2],"other":"Threads"}')
    expect(encodeJSON(new Answer({ text: 'sim' }).json)).toBe('{"text":"sim"}')
    expect(encodeJSON(new Answer({ skipped: true }).json)).toBe('{"skipped":true}')
  })
})
