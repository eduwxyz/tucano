// The decisions an agent asked with ask_user, as a card under its reply. Whoever may answer
// goes through them one at a time (the agent's options, then "Something else"), checks them and
// sends them as their message; anyone else sees what's asked. Answered, the card keeps what
// was chosen, so the conversation still reads when scrolling back. The message box below stays
// as it is: writing there is a free answer, with what was picked here going along.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { L } from '../../../shared/lang'
import { answerLabel, draftAnswer, firstUnanswered, hasOpenProceed, isAnswered, isNextSteps, MAX_QUESTION_LENGTH, questionsOf, recommendedAnswers, type Answer, type AnswerDraft, type Decision } from '../../../shared/questions'
import { covers } from '../../../shared/access'
import { amAdmin, answerDecision, cancelQuestion, personById, submitDecisions, teamMode, useStore, type Message } from '../store'
import { Icon } from './ui'
import { RecordingClock, useDictation, VoiceButton } from './Conversation'
import { canRecord } from '../voice'
import { decisionKey } from './decision-keys'

type Step = number | 'review'

// Only a message from before the length limit has a question this long: it reads as text, not as a title.
const isLong = (q: Decision): boolean => q.question.length > MAX_QUESTION_LENGTH || q.question.includes('\n')
const Prose = ({ text, className }: { text: string; className: string }): ReactNode => (
  <div className={className}>
    <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
  </div>
)
const Title = ({ q }: { q: Decision }): ReactNode => (isLong(q) ? <Prose className="ask__prose" text={q.question} /> : <div className="ask__title">{q.question}</div>)
// The option the agent recommends, marked where it's listed.
const Recommended = (): ReactNode => <span className="tag tag--agent ask-option__tag">{L('ui.decisions.recommended')}</span>

// What's ticked or typed but not confirmed, by message and decision, so moving around or
// scrolling away keeps it (like the message box's drafts). In memory: closing the app drops them.
const drafts = new Map<string, AnswerDraft>()
const draftKey = (messageId: string, index: number): string => `${messageId}:${index}`

const inField = (e: KeyboardEvent): boolean => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement

export type AskMode = 'answer' | 'view' | 'done'

// `answer`: this person may answer it now. `view`: someone else's to answer (or not yet asked).
// `done`: answered. `badge`: the state, as the head says it; `byline`: who asked whom (a team).
// `children`: what goes under it (a hint, buttons).
export function AskCard({
  id,
  questions,
  saved,
  mode,
  badge,
  byline,
  answeredInText,
  cancelled,
  closedAs,
  children
}: {
  id: string
  questions: Decision[]
  saved?: (Answer | null)[]
  mode: AskMode
  badge: string
  byline?: string
  answeredInText?: boolean
  cancelled?: boolean | undefined
  closedAs?: string // what a closed card says in place of "(cancelled)"
  children?: ReactNode
}): ReactNode {
  // A next-steps card is a to-do, not a menu: it says so, in every mode.
  const steps = questions.some(isNextSteps)
  if (mode === 'answer') return <Answering id={id} questions={questions} saved={saved} badge={badge} byline={byline} steps={steps} extra={children} />
  return (
    <section className={`ask ask--${mode}${steps ? ' ask--steps' : ''}`} aria-label={badge}>
      <Head badge={badge} byline={byline} done={mode === 'done'} cancelled={cancelled} steps={steps} />
      {mode === 'done' ? <Summary questions={questions} answers={saved} answeredInText={answeredInText} cancelled={cancelled} closedAs={closedAs} /> : <Asked questions={questions} />}
      {children}
    </section>
  )
}

function Head({ badge, byline, done, cancelled, nav, steps, waiting, close }: { badge: string; byline?: string | undefined; done?: boolean; cancelled?: boolean | undefined; nav?: ReactNode; steps?: boolean; waiting?: boolean; close?: ReactNode }): ReactNode {
  return (
    <div className="ask__head">
      <span className="ask__badge">
        {/* Waiting on me: a live dot, the one the app uses for what's going on. */}
        {waiting ? <span className="pulse ask__pulse" aria-hidden /> : <Icon name={cancelled ? 'x' : done ? 'check' : 'ask'} size={13} />}
        {badge}
      </span>
      {steps && <span className="ask-option__pill">{L('ui.decisions.nextSteps')}</span>}
      {byline && <span className="ask__byline">{byline}</span>}
      {nav}
      {close}
    </div>
  )
}

// Someone else's question, waiting: each decision with its options, to read.
function Asked({ questions }: { questions: Decision[] }): ReactNode {
  return (
    <ol className="ask-list">
      {questions.map((q, i) => (
        <li key={i} className="ask-list__row">
          {isLong(q) ? <Prose className="ask__prose" text={q.question} /> : <span className="ask-list__q">{q.question}</span>}
          {q.options && (
            <span className="ask-list__options">
              {q.options.map((o, j) => (
                <span key={j} className="ask-chip">
                  {o.label}
                  {o.recommended && <Recommended />}
                </span>
              ))}
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}

// Answered: each decision and what was chosen. Answered in writing: the questions, and a note.
function Summary({ questions, answers, answeredInText, cancelled, closedAs }: { questions: Decision[]; answers?: (Answer | null)[] | undefined; answeredInText?: boolean | undefined; cancelled?: boolean | undefined; closedAs?: string | undefined }): ReactNode {
  const any = !!answers?.some(isAnswered)
  return (
    <>
      <dl className="ask-summary">
        {questions.map((q, i) => {
          const a = answers?.[i]
          return (
            <div key={i} className="ask-summary__row">
              <dt>{isLong(q) ? <Prose className="ask__prose" text={q.question} /> : q.question}</dt>
              <dd className={cancelled || !a || !isAnswered(a) || a.skipped ? 'is-muted' : ''}>{cancelled ? (closedAs ?? L('ui.decisions.cancelled')) : a && isAnswered(a) ? answerLabel(q, a) : any ? L('ui.decisions.answeredInText') : L('ui.decisions.answeredInTheMessageBelow')}</dd>
            </div>
          )
        })}
      </dl>
      {answeredInText && any && <p className="ask__note">{L('ui.decisions.withAWrittenAnswerJustBelow')}</p>}
    </>
  )
}

function Answering({ id, questions, saved, badge, byline, steps, extra }: { id: string; questions: Decision[]; saved?: (Answer | null)[] | undefined; badge: string; byline?: string | undefined; steps?: boolean; extra?: ReactNode }): ReactNode {
  // Answers given here show at once, before the core echoes them back.
  const [answers, setAnswers] = useState<(Answer | null)[]>(() => questions.map((_, i) => saved?.[i] ?? null))
  useEffect(() => setAnswers(questions.map((_, i) => saved?.[i] ?? null)), [saved])
  const allAnswered = (list: (Answer | null)[]): boolean => firstUnanswered(questions, list) === -1
  const [step, setStep] = useState<Step>(() => {
    const unfinished = questions.findIndex((_, i) => drafts.has(draftKey(id, i))) // back where I was typing
    if (unfinished !== -1) return unfinished
    const first = firstUnanswered(questions, saved)
    return first === -1 ? (questions.length > 1 ? 'review' : 0) : first
  })
  const [sending, setSending] = useState(false)
  // Once used, moving to the next decision keeps the keyboard on the card.
  const [engaged, setEngaged] = useState(false)

  const send = (): void => {
    if (sending) return
    setSending(true)
    void submitDecisions(id).finally(() => setSending(false)) // it failed if the card is still here: it can go again
  }

  // Dismissed: nothing is sent and the agent isn't woken. What was ticked or typed here goes with it.
  const cancelAsk = (): void => {
    if (sending) return
    setSending(true)
    for (let i = 0; i < questions.length; i++) drafts.delete(draftKey(id, i))
    void cancelQuestion(id).finally(() => setSending(false))
  }

  // Every decision with the option the agent recommends, sent at once. Only when each one has such an option.
  const recommended = recommendedAnswers(questions)
  const goRecommended = (): void => {
    if (!recommended || sending) return
    recommended.forEach((a, i) => {
      drafts.delete(draftKey(id, i))
      answerDecision(id, i, a)
    })
    setAnswers(recommended)
    send()
  }
  // With one decision, clicking the recommended option (already highlighted) is the same thing:
  // the button only earns its place when it answers several at once.
  const recommend = recommended && questions.length > 1 && (
    <button className="btn btn--sm" disabled={sending} onKeyDown={(e) => e.stopPropagation()} onClick={goRecommended}>
      <Icon name="check" size={12} /> {L('ui.decisions.goWithTheRecommendation')}
    </button>
  )

  const commit = (index: number, answer: Answer | null): void => {
    setEngaged(true)
    drafts.delete(draftKey(id, index))
    const next = answers.map((a, i) => (i === index ? answer : a))
    setAnswers(next)
    answerDecision(id, index, answer)
    if (!answer) return
    if (questions.length === 1) return send()
    const after = questions.findIndex((_, i) => i > index && !isAnswered(next[i]))
    setStep(after !== -1 ? after : allAnswered(next) ? 'review' : firstUnanswered(questions, next))
  }

  // Leaving a decision with the arrows keeps what's on it, as its answer if it is one.
  const settle = (): (Answer | null)[] => {
    if (step === 'review') return answers
    const key = draftKey(id, step)
    const draft = drafts.get(key)
    if (!draft) return answers
    drafts.delete(key)
    const answer = draftAnswer(questions[step]!, draft)
    const next = answers.map((a, i) => (i === step ? answer : a))
    setAnswers(next)
    answerDecision(id, step, answer)
    return next
  }

  const go = (to: Step): void => {
    const settled = settle()
    if (to === 'review' && !allAnswered(settled)) return
    setEngaged(true)
    setStep(to)
  }
  const position = step === 'review' ? questions.length : step
  const canGoNext = step !== 'review' && (step < questions.length - 1 || allAnswered(answers))
  const nav =
    questions.length > 1 ? (
      <div className="ask__nav">
        <button className="icon-btn icon-btn--sm" disabled={position === 0} title={L('ui.decisions.previous')} aria-label={L('ui.decisions.previous')} onClick={() => go(position - 1)}>
          <Icon name="back" size={13} />
        </button>
        <span className="ask__count">{step === 'review' ? L('ui.decisions.review') : L('ui.decisions.positionOfQuestionscount', { position: position + 1, questionsCount: questions.length })}</span>
        <button className="icon-btn icon-btn--sm ask__next" disabled={!canGoNext} title={L('ui.decisions.next')} aria-label={L('ui.decisions.next')} onClick={() => go(position + 1 < questions.length ? position + 1 : 'review')}>
          <Icon name="back" size={13} />
        </button>
      </div>
    ) : undefined
  // Closing without answering: nothing is sent and the agent isn't woken.
  const close = (
    <button className="icon-btn icon-btn--sm ask__close" disabled={sending} title={L('ui.decisions.closeWithoutAnswering')} aria-label={L('ui.decisions.closeWithoutAnswering')} onClick={cancelAsk}>
      <Icon name="x" size={13} />
    </button>
  )

  return (
    <section className={`ask ask--answer${steps ? ' ask--steps' : ''}`} aria-label={badge}>
      <Head badge={badge} byline={byline} nav={nav} steps={steps} waiting={!steps} close={close} />
      {questions.length > 1 && (
        <div className="ask__progress" aria-hidden>
          {questions.map((_, i) => (
            <span key={i} className={`ask__segment ${isAnswered(answers[i]) ? 'is-done' : ''} ${i === step ? 'is-current' : ''}`} />
          ))}
        </div>
      )}
      {step === 'review' ? (
        <Review takeFocus={engaged} questions={questions} answers={answers} onEdit={(i) => (setEngaged(true), setStep(i))} onSend={send} sending={sending} recommend={recommend} />
      ) : (
        <DecisionStep key={step} draftId={draftKey(id, step)} question={questions[step]!} answer={answers[step] ?? null} last={questions.length === 1} takeFocus={engaged} onAnswer={(a) => commit(step, a)} recommend={recommend} />
      )}
      {extra}
    </section>
  )
}

function DecisionStep({ draftId, question, answer, last, takeFocus, onAnswer, recommend }: { draftId: string; question: Decision; answer: Answer | null; last: boolean; takeFocus: boolean; onAnswer: (a: Answer) => void; recommend?: ReactNode }): ReactNode {
  const options = question.options ?? []
  const [draft, setDraft] = useState<AnswerDraft>(() => drafts.get(draftId) ?? { chosen: answer?.chosen ?? [], other: answer?.other ?? '', text: answer?.text ?? '' })
  const { chosen, other, text } = draft
  const edit = (patch: Partial<AnswerDraft>): void => {
    const next = { ...draft, ...patch }
    drafts.set(draftId, next)
    setDraft(next)
  }
  const [focus, setFocus] = useState<number | null>(null)
  // "Something else" opens a field in its row; open from the start when it already has an answer.
  const [writing, setWriting] = useState(() => !!(drafts.get(draftId)?.other ?? answer?.other))
  const otherField = useRef<HTMLTextAreaElement>(null)
  const platform = useStore((st) => st.platform)
  const textField = useRef<HTMLTextAreaElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // Moving on from a decision I just answered keeps the keyboard here; the card never takes it from the message box by itself.
  useEffect(() => {
    if (takeFocus) (textField.current ?? body.current)?.focus({ preventScroll: true })
  }, [])

  const multiple = question.kind === 'multiple'
  const pick = (i: number): void => {
    if (!multiple) return onAnswer({ chosen: [i] })
    edit({ chosen: chosen.includes(i) ? chosen.filter((x) => x !== i) : [...chosen, i] })
  }
  const openOther = (): void => {
    setFocus(options.length) // the field takes the focus as it opens (autoFocus)
    setWriting(true)
  }
  // Dictation, as in the message box: what's said goes into the answer being written, at the cursor.
  // The microphone sits in the corner of the field it writes into: a text decision's, or "Something else"
  // once open. Nothing is sent until it's confirmed.
  const [note, setNote] = useState('')
  const said = useRef(draft)
  said.current = draft
  const insert = (words: string): void => {
    const into = question.kind === 'text' ? 'text' : 'other'
    const el = into === 'text' ? textField.current : otherField.current
    const cur = said.current[into]
    const start = el && document.activeElement === el ? (el.selectionStart ?? cur.length) : cur.length
    const end = el && document.activeElement === el ? (el.selectionEnd ?? start) : start
    const before = cur.slice(0, start)
    const glue = before && !/\s$/.test(before) ? ' ' : ''
    const next = { ...said.current, [into]: `${before}${glue}${words}${cur.slice(end)}` }
    drafts.set(draftId, next)
    setDraft(next)
  }
  const [voice, voiceControls] = useDictation(insert, setNote, draftId)
  const speaks = question.kind === 'text' || writing // a field to write into is showing
  const mic = <VoiceButton controls={voiceControls} state={voice} clock={false} />

  const typed = draftAnswer(question, draft)
  const confirm = (): void => {
    if (voice !== 'idle') return // still listening or turning it into text: the answer isn't all there yet
    if (typed) onAnswer(typed)
  }
  const skip = (): void => onAnswer({ skipped: true })

  const keys = (e: KeyboardEvent): void => {
    if (speaks && e.code === 'Space' && (platform === 'mac' ? e.altKey : e.ctrlKey) && canRecord()) {
      e.preventDefault()
      if (!e.repeat) voiceControls.press()
      return
    }
    if (e.key === 'Escape' && voice !== 'idle') return voiceControls.cancel() // Esc drops the recording first, the card stays
    const action = decisionKey(
      { key: e.key, shift: e.shiftKey, modifier: e.metaKey || e.ctrlKey || e.altKey, composing: e.nativeEvent.isComposing, inField: inField(e), onBody: e.target === e.currentTarget },
      focus,
      options.length
    )
    if (!action) return
    e.preventDefault()
    if (action.kind === 'dismiss') {
      // Esc: out of "Something else" (closed when empty), then off the card.
      if (e.target === otherField.current) {
        if (!other.trim()) setWriting(false)
        body.current?.focus()
      } else (e.target as HTMLElement).blur()
      return
    }
    if (action.kind === 'confirm') return confirm()
    if (action.kind === 'pick') return pick(action.index)
    if (action.kind === 'other') return openOther()
    setFocus(action.index)
    if (action.index === options.length && writing) otherField.current?.focus()
    else body.current?.focus()
  }

  const steps = isNextSteps(question)
  // The keys on the options teach themselves. Left to say: Enter and Shift+Enter while writing, and on
  // next steps, why "Do these" starts disabled.
  const keyHint =
    question.kind === 'text' || writing ? L('ui.decisions.enterConfirmsShiftEnterFor') : steps ? L('ui.decisions.tickWith1ToOptionscountNothing', { optionsCount: options.length + 1 }) : ''

  return (
    <div className="ask__body" ref={body} tabIndex={-1} onKeyDown={keys}>
      <Title q={question} />
      {question.kind === 'text' ? (
        <div className="ask__field">
          <textarea ref={textField} className="ask__text" rows={2} value={text} placeholder={L('ui.decisions.yourAnswer')} onChange={(e) => edit({ text: e.target.value })} />
          <span className="ask__mic">{mic}</span>
        </div>
      ) : (
        <div className="ask-options" role={multiple ? 'group' : 'radiogroup'} aria-label={question.question}>
          {options.map((o, i) => {
            const on = chosen.includes(i) || (!multiple && !!answer?.chosen?.includes(i))
            return (
              <button key={i} role={multiple ? 'checkbox' : 'radio'} aria-checked={on} className={`ask-option ${on ? 'is-on' : ''} ${focus === i ? 'is-focus' : ''}`} onMouseEnter={() => setFocus(i)} onClick={() => pick(i)}>
                <span className="ask-option__key">{i + 1}</span>
                <span className="ask-option__text">
                  <span className="ask-option__label">
                    {o.label}
                    {o.recommended && <Recommended />}
                  </span>
                  {o.description && <span className="ask-option__detail">{o.description}</span>}
                </span>
                <span className={`ask-option__mark ${multiple ? 'is-box' : ''}`} aria-hidden>
                  {on && <Icon name="check" size={12} />}
                </span>
              </button>
            )
          })}
          {writing ? (
            <label className={`ask-option ask-option--other is-open ${other.trim() ? 'is-on' : ''}`} onMouseEnter={() => setFocus(options.length)}>
              <span className="ask-option__key">{options.length + 1}</span>
              {/* A box that grows with the text, not one line: a long answer stays in view (Enter sends, Shift+Enter breaks the line). */}
              <textarea ref={otherField} rows={1} className="ask-option__input" autoFocus={focus === options.length} value={other} placeholder={L('ui.decisions.writeYourAnswer')} onChange={(e) => edit({ other: e.target.value })} />
              <span className="ask__mic ask__mic--inline">{mic}</span>
            </label>
          ) : (
            <button className={`ask-option ask-option--other ${focus === options.length ? 'is-focus' : ''}`} onMouseEnter={() => setFocus(options.length)} onClick={openOther}>
              <span className="ask-option__key">{options.length + 1}</span>
              <span className="ask-option__text">
                <span className="ask-option__label">{steps ? L('ui.decisions.anotherStep') : L('ui.decisions.somethingElse')}</span>
              </span>
              <span className="ask-option__mark" aria-hidden>
                <Icon name="edit" size={12} />
              </span>
            </button>
          )}
        </div>
      )}
      {note && (
        <p className="ask__note" role="status">
          {note}
        </p>
      )}
      <div className="ask__foot">
        {recommend && <div className="ask__recommend ask__recommend--foot">{recommend}</div>}
        {/* While it listens, the time and how to end it take the keys' place. */}
        <span className="ask__hint">{voice === 'recording' ? <RecordingClock since={voiceControls.startedAt()} /> : voice === 'idle' ? keyHint : ''}</span>
        {/* Skipping would wake the agent just to say so: a next-steps card only has Cancel, which closes it quietly. */}
        {!steps && (
          <button className="btn btn--ghost btn--sm" onClick={skip}>
            {L('ui.decisions.skip')}
          </button>
        )}
        {(question.kind !== 'single' || writing) && (
          <button className="btn btn--primary btn--sm" disabled={!typed} onClick={confirm}>
            {steps && last ? L('ui.decisions.doThese') : last ? L('ui.decisions.send') : L('ui.decisions.next')}
          </button>
        )}
      </div>
    </div>
  )
}

function Review({ takeFocus, questions, answers, onEdit, onSend, sending, recommend }: { takeFocus: boolean; questions: Decision[]; answers: (Answer | null)[]; onEdit: (i: number) => void; onSend: () => void; sending: boolean; recommend?: ReactNode }): ReactNode {
  // Reached from the last decision, Send has the keyboard; on a card that just showed up, nothing does.
  const sendButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (takeFocus) sendButton.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="ask__body">
      <div className="ask__title">{L('ui.decisions.checkBeforeSending')}</div>
      <ol className="ask-review">
        {questions.map((q, i) => (
          <li key={i}>
            <button className="ask-review__row" title={L('ui.decisions.changeThisAnswer')} onClick={() => onEdit(i)}>
              <span className="ask-review__q">{isLong(q) ? L('ui.decisions.question') : q.question}</span>
              <span className={`ask-review__a ${answers[i]?.skipped ? 'is-muted' : ''}`}>{answers[i] ? answerLabel(q, answers[i]) : ''}</span>
              <Icon name="edit" size={12} />
            </button>
          </li>
        ))}
      </ol>
      <div className="ask__foot">
        {recommend && <div className="ask__recommend ask__recommend--foot">{recommend}</div>}
        <span className="ask__hint">{L('ui.decisions.clickAnAnswerToChangeIt')}</span>
        <button ref={sendButton} className="btn btn--primary btn--sm" disabled={sending} onClick={onSend}>
          <Icon name="send" size={12} /> {L('ui.decisions.send')}
        </button>
      </div>
    </div>
  )
}

// Alone, on the agent's message: my question, to answer here, or what I chose.
export function AnswersSummary({ message }: { message: Message }): ReactNode {
  const questions = questionsOf(message.run)
  if (!questions.length) return null
  const waiting = message.run?.status === 'waiting_input'
  const cancelled = !!message.run?.cancelled
  return <AskCard id={message.id} questions={questions} saved={message.run?.answers} mode={waiting ? 'answer' : 'done'} badge={waiting ? L('ui.decisions.waitingForYou') : cancelled ? L('ui.decisions.cancelled2') : L('ui.decisions.answered')} answeredInText={!!message.run?.answeredInText} cancelled={cancelled} />
}

// Next steps still open, under a reply that's done: a suggestion, so it says "optional" and never
// "waiting for you". In a team, whoever it was proposed to (or may answer for them) ticks it;
// anyone else reads it. The core checks the same when it's sent.
export function NextStepsCard({ message, agentName }: { message: Message; agentName?: string | undefined }): ReactNode {
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const admin = useStore(amAdmin)
  const target = useStore((s) => personById(s, message.run?.askedTo))
  const me = useStore((s) => personById(s, s.you))
  const mine = !team || !target || target.id === you || admin || covers(target, me)
  const who = agentName ?? L('ui.decisions.agent')
  const byline = team && target ? (target.id === you ? L('ui.decisions.whoSuggestsToYou', { who }) : L('ui.decisions.whoSuggestsToName', { who, name: target.name })) : undefined
  return <AskCard id={message.id} questions={questionsOf(message.run)} saved={message.run?.answers} mode={mine ? 'answer' : 'view'} badge={L('ui.decisions.optional')} {...(byline ? { byline } : {})} />
}

// A one-action proposal on a finished reply: approve it, or ask for a different solution. Both
// clicks go through the same answer RPC as a card, but the core starts the next turn from the
// proposal instead of writing a prompt in the conversation. Either click closes the row into one
// done state.
export function ProceedCard({ message }: { message: Message }): ReactNode {
  const team = useStore(teamMode)
  const you = useStore((s) => s.you)
  const admin = useStore(amAdmin)
  const target = useStore((s) => personById(s, message.run?.askedTo))
  const me = useStore((s) => personById(s, s.you))
  const mine = !team || !target || target.id === you || admin || covers(target, me)
  const enabled = useStore((s) => s.settings.proceedButton === true)
  const open = hasOpenProceed(message.run)
  const [clicked, setClicked] = useState<'proceed' | 'alternative' | null>(null)
  const [sending, setSending] = useState(false)
  useEffect(() => setClicked(null), [message.run?.proceedOpen])
  if (!enabled || !mine) return null
  const chosen = clicked ?? (message.run?.proceedAlternative ? 'alternative' : 'proceed')
  const done = !open || clicked !== null
  const doneLabel = chosen === 'alternative' ? L('ui.decisions.alternativeProposed') : L('ui.decisions.approved')
  const doneAria = doneLabel
  const approveAria = L('ui.decisions.approveProposedNextStep')
  const alternativeAria = L('ui.decisions.proposeAlternativeSolution')
  const choose = (alternative: boolean): void => {
    if (!open || done || sending) return
    setClicked(alternative ? 'alternative' : 'proceed')
    setSending(true)
    answerDecision(message.id, 0, { text: alternative ? L('ui.decisions.alternativeProposed') : L('ui.decisions.approved') })
    void submitDecisions(message.id, alternative).finally(() => setSending(false))
  }
  if (done) return (
    <div className="proceed">
      <button type="button" className="btn btn--primary proceed__button" disabled aria-label={doneAria} title={doneAria}>{doneLabel}</button>
    </div>
  )
  return (
    <div className="proceed">
      <button type="button" className="btn btn--primary proceed__button" aria-label={approveAria} title={approveAria} onClick={() => choose(false)}>
        <Icon name="check" size={14} />
        {L('ui.decisions.proceed')}
      </button>
      <button type="button" className="btn proceed__button proceed__button--alt" aria-label={alternativeAria} title={alternativeAria} onClick={() => choose(true)}>
        {L('ui.decisions.proposeAlternative')}
      </button>
    </div>
  )
}

// Next steps a newer card took the place of: closed, and neither answered nor dismissed by anyone.
export function ReplacedStepsCard({ message }: { message: Message }): ReactNode {
  return <AskCard id={message.id} questions={questionsOf(message.run)} mode="done" badge={L('ui.decisions.replaced')} cancelled closedAs={L('ui.decisions.replacedByANewerCard')} />
}

// The message that sent a card's answers says nothing the card doesn't: in the conversation it
// shows only what was written beyond them, or not at all. It stays as it is everywhere else (the
// agent, the wiki, search, Telegram). Found by the link the card keeps, never by the text.
const linked = new WeakMap<Message[], Map<string, string>>()
export function cardAnswers(all: Message[]): Map<string, string> {
  const had = linked.get(all)
  if (had) return had
  const map = new Map<string, string>()
  all.forEach((m, i) => {
    if (!m.run?.answerMessage) return
    // Next steps sent after the conversation moved on: the message stays, or the reply to it would
    // land at the bottom answering nothing anyone can see.
    if (questionsOf(m.run).some(isNextSteps) && all[i + 1]?.id !== m.run.answerMessage) return
    map.set(m.run.answerMessage, m.run.answerTyped ?? '')
  })
  linked.set(all, map)
  return map
}

export function asShown(messages: Message[], answers: Map<string, string>): Message[] {
  if (!answers.size || !messages.some((m) => answers.has(m.id))) return messages
  return messages.flatMap((m) => {
    if (m.author.kind !== 'person' || !answers.has(m.id)) return [m]
    const typed = answers.get(m.id)!
    return typed ? [{ ...m, text: typed }] : []
  })
}
