import { L } from './L'
import { type Decodable, type Init, type JSON, DecodingError, Decodable as D, deepEqual, keyed, listOf, type Run } from './Models'

// What an agent asks with ask_user (src/shared/questions.ts): one to four decisions, each a single
// choice, a multiple choice or a free text. The answers are kept on the asking message, one per
// decision, and go to the agent as the person's next message once sent.

export type DecisionOptionInit = Init<DecisionOption, 'label'>

export class DecisionOption {
  readonly label: string
  readonly description: string | null

  constructor(f: DecisionOptionInit) {
    this.label = f.label
    this.description = f.description ?? null
  }

  copy(p: Partial<DecisionOptionInit> = {}): DecisionOption {
    return new DecisionOption({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): DecisionOption {
    const c = keyed(json)
    const description = c.str('description')
    return new DecisionOption({ label: c.str('label', ''), description: description !== null && description.length > 0 ? description : null })
  }

  static list: Decodable<DecisionOption[]> = (json) => listOf(DecisionOption)(json)
}

export type DecisionInit = Init<Decision, 'question', 'isText' | 'isMultiple' | 'isLong'>

export class Decision {
  static readonly SINGLE = 'single'
  static readonly MULTIPLE = 'multiple'
  static readonly TEXT = 'text'

  readonly question: string
  /** single | multiple | text */
  readonly kind: string
  readonly options: DecisionOption[] | null

  constructor(f: DecisionInit) {
    this.question = f.question
    this.kind = f.kind ?? Decision.TEXT
    this.options = f.options ?? null
  }

  get isText(): boolean {
    return this.kind === Decision.TEXT || this.options === null || this.options.length === 0
  }

  get isMultiple(): boolean {
    return this.kind === Decision.MULTIPLE && !this.isText
  }

  /** Only a message from before the length limit has a question this long: it reads as text, not as a title. */
  get isLong(): boolean {
    return this.question.length > Decisions.MAX_QUESTION_LENGTH || this.question.includes('\n')
  }

  copy(p: Partial<DecisionInit> = {}): Decision {
    return new Decision({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Decision {
    const c = keyed(json)
    const k = c.str('kind', Decision.TEXT)
    const kind = [Decision.SINGLE, Decision.MULTIPLE, Decision.TEXT].includes(k) ? k : Decision.TEXT
    const all = c.maybe('options', DecisionOption.list)?.filter((o) => o.label.length > 0) ?? null
    const options = all !== null && all.length > 0 ? all : null
    return new Decision({ question: c.str('question', ''), kind: options === null ? Decision.TEXT : kind, options: kind === Decision.TEXT ? null : options })
  }

  static list: Decodable<Decision[]> = (json) => listOf(Decision)(json)
}

export type AnswerInit = Init<Answer, never, 'json'>

/** One decision's answer: options picked (by index), "Something else", a text, or skipped. */
export class Answer {
  readonly chosen: number[] | null
  readonly other: string | null
  readonly text: string | null
  readonly skipped: boolean

  constructor(f: AnswerInit = {}) {
    this.chosen = f.chosen ?? null
    this.other = f.other ?? null
    this.text = f.text ?? null
    this.skipped = f.skipped ?? false
  }

  /** As the server reads it (answerDecision's `answer`). */
  get json(): JSON {
    const o: Record<string, JSON> = {}
    if (this.chosen !== null) o.chosen = [...this.chosen]
    if (this.other !== null) o.other = this.other
    if (this.text !== null) o.text = this.text
    if (this.skipped) o.skipped = true
    return o
  }

  copy(p: Partial<AnswerInit> = {}): Answer {
    return new Answer({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Answer {
    const c = keyed(json)
    const other = c.str('other')
    const text = c.str('text')
    return new Answer({
      chosen: c.maybe('chosen', listOf(D.int)),
      other: other !== null && other.length > 0 ? other : null,
      text: text !== null && text.length > 0 ? text : null,
      skipped: c.bool('skipped', false),
    })
  }

  static list: Decodable<Answer[]> = (json) => listOf(Answer)(json)

  /** `(Answer | null)[]`: a decision not answered yet is null, and so is one that can't be read. */
  static slots: Decodable<(Answer | null)[]> = (json) => {
    if (!Array.isArray(json)) throw new DecodingError('not an array')
    return json.map((v) => {
      if (v === null) return null
      try {
        return Answer.decode(v)
      } catch (e) {
        if (e instanceof DecodingError) return null
        throw e
      }
    })
  }
}

export type AnswerDraftInit = Init<AnswerDraft>

/** What's on a decision's card before it's confirmed. */
export class AnswerDraft {
  readonly chosen: number[]
  readonly other: string
  readonly text: string

  constructor(f: AnswerDraftInit = {}) {
    this.chosen = f.chosen ?? []
    this.other = f.other ?? ''
    this.text = f.text ?? ''
  }

  copy(p: Partial<AnswerDraftInit> = {}): AnswerDraft {
    return new AnswerDraft({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static of(answer: Answer | null): AnswerDraft {
    return new AnswerDraft({ chosen: answer?.chosen ?? [], other: answer?.other ?? '', text: answer?.text ?? '' })
  }
}

const isEmpty = (s: string | null | undefined) => s === null || s === undefined || s.length === 0

export const Decisions = {
  MAX_QUESTION_LENGTH: 200,

  /** Messages saved before decisions existed have a question string: it reads as one text decision. */
  of(run: Run | null | undefined): Decision[] {
    if (run === null || run === undefined) return []
    if (run.questions.length > 0) return run.questions
    const q = run.question
    return q !== null && q.length > 0 ? [new Decision({ question: q, kind: Decision.TEXT })] : []
  },

  isAnswered(answer: Answer | null | undefined): boolean {
    return (
      answer !== null &&
      answer !== undefined &&
      ((answer.chosen !== null && answer.chosen.length > 0) || !isEmpty(answer.other) || !isEmpty(answer.text) || answer.skipped)
    )
  },

  /** The draft as an answer, or null when there's nothing to send yet. */
  draftAnswer(question: Decision, draft: AnswerDraft): Answer | null {
    if (question.isText) {
      const t = draft.text.trim()
      return t.length > 0 ? new Answer({ text: t }) : null
    }
    const other = draft.other.trim()
    if (!question.isMultiple) {
      if (other.length > 0) return new Answer({ other })
      if (draft.chosen.length > 0) return new Answer({ chosen: draft.chosen })
      return null
    }
    if (draft.chosen.length === 0 && other.length === 0) return null
    const sorted = [...draft.chosen].sort((a, b) => a - b)
    return new Answer({ chosen: sorted.length > 0 ? sorted : null, other: other.length > 0 ? other : null })
  },

  /** The first decision without an answer, or -1 when all have one. */
  firstUnanswered(questions: Decision[], answers: (Answer | null)[] | null | undefined): number {
    for (let i = 0; i < questions.length; i++) if (!Decisions.isAnswered(answers?.[i] ?? null)) return i
    return -1
  },

  /** What was answered, in words: "Aprovar divisão", "A, B, Outra coisa: …", "(pulou)". */
  answerLabel(question: Decision, answer: Answer): string {
    if (answer.skipped) return L.t('(pulou)')
    if (question.isText) return answer.text ?? ''
    const labels = [...(answer.chosen ?? [])]
      .sort((a, b) => a - b)
      .map((i) => question.options?.[i]?.label)
      .filter((l): l is string => l !== undefined)
    if (answer.other !== null) labels.push(L.t('Outra coisa') + ': ' + answer.other)
    return labels.join(', ')
  },
}
