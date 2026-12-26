import { useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Refusal, useStore, useStoreRef, type Store } from '../app/Store';
import { Author, type Message, type Question, type Run } from '../core/Models';
import { Answer, AnswerDraft, type Decision, Decisions } from '../core/Questions';
import { MarkdownView } from '../ui/Components';
import { Field, Flow, Icon, Icons, PillButton, type IconName } from '../ui/Design';
import { t } from '../ui/L10n';
import { alpha, body, useTheme, type Color } from '../ui/Theme';

// The decisions an agent asked with ask_user, as a card under its reply (the page's Decisions.tsx).
// Whoever may answer goes through them one at a time (the agent's options, then "Outra coisa"),
// checks them and sends them as their message; anyone else sees what's asked. Answered, the card
// keeps what was chosen, so the conversation still reads when scrolling back. The message field
// below stays as it is: writing there is a free answer.

/** Kotlin's `enum class AskMode { Answer, View, Done }`. */
export type AskMode = 'answer' | 'view' | 'done';
export const AskMode = {
  Answer: 'answer' as AskMode,
  View: 'view' as AskMode,
  Done: 'done' as AskMode,
};

// What's ticked or typed but not confirmed, by message and decision, so scrolling away keeps it
// (like the composer's drafts). In memory: closing the app drops them.
const drafts = new Map<string, AnswerDraft>();
const draftKey = (id: string, index: number) => `${id}:${index}`;

const WHITE: Color = '#ffffff';

/**
 * A reply's question, in the conversation. Alone, it's mine to answer on the card. With a team
 * it says whom it's for: who may answer (the person, whoever covers for them, past the deadline
 * the requester: those who have it in their inbox; an admin, after choosing to) gets the card to
 * answer, anyone else reads it. A question from before decisions, with a team, keeps its bubble.
 */
export function ReplyQuestionCard({ message, run }: { message: Message; run: Run }) {
  const store = useStore();
  const T = useTheme();
  // remember(message.id): answering for this message only.
  const [answeringFor, setAnsweringFor] = useState<string | null>(null);
  const answering = answeringFor === message.id;
  const questions = Decisions.of(run);
  if (questions.length === 0) return null;
  const waiting = run.status === 'waiting_input';
  const target = store.isShared ? store.person(run.askedTo) : null;
  if (target == null) {
    return (
      <StoreAskCard
        id={message.id}
        questions={questions}
        saved={run.answers}
        mode={waiting ? AskMode.Answer : AskMode.Done}
        badge={waiting ? t('Esperando você') : t('Respondida')}
        answeredInText={run.answeredInText}
      />
    );
  }
  if (run.questions.length === 0) {
    if (waiting) return <TextQuestionBubble question={run.question ?? ''} />;
    return null;
  }
  const who = store.agent(Author.agentId(message.author))?.name ?? t('O agente');
  const toMe = target.id === store.you;
  const name = target.firstName.length > 0 ? target.firstName : target.name;
  const inbox = store.asked.find((q) => q.id === message.id) ?? null;
  const asked = toMe ? t('%@ pergunta a você', who) : t('%@ pergunta a %@', who, name);
  if (!waiting) {
    const answeredBy = run.answeredBy != null && run.answeredBy !== store.you ? run.answeredBy : null;
    const answerer = answeredBy != null ? store.person(answeredBy) : null;
    return (
      <StoreAskCard
        id={message.id}
        questions={questions}
        saved={run.answers}
        mode={AskMode.Done}
        badge={answerer != null ? t('Respondida por %@', answerer.firstName.length > 0 ? answerer.firstName : answerer.name) : t('Respondida')}
        byline={toMe ? t('%@ perguntou a você', who) : t('%@ perguntou a %@', who, name)}
        answeredInText={run.answeredInText}
      />
    );
  }
  if (inbox?.needsConfirm === true) {
    return (
      <StoreAskCard
        id={message.id}
        questions={questions}
        saved={run.answers}
        mode={AskMode.View}
        badge={t('%@ quer perguntar a %@', who, name)}
        extra={
          <>
            <Text style={[body(13), { color: T.text2 }]}>{t('%@ vê só a pergunta, nunca esta conversa.', name)}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <PillButton title={t('Não pergunte')} icon={null} fill={T.chip} text={T.text} onClick={() => confirm(store, inbox, false)} />
              <PillButton title={t('Pode perguntar a %@', name)} icon={null} fill={T.action} text={WHITE} onClick={() => confirm(store, inbox, true)} />
            </View>
          </>
        }
      />
    );
  }
  if (inbox != null || (store.isAdmin && answering)) {
    return (
      <StoreAskCard
        id={message.id}
        questions={questions}
        saved={run.answers}
        mode={AskMode.Answer}
        badge={inbox != null ? t('Esperando você') : t('Respondendo no lugar de %@', name)}
        byline={asked}
      />
    );
  }
  return (
    <StoreAskCard
      id={message.id}
      questions={questions}
      saved={run.answers}
      mode={AskMode.View}
      badge={t('Esperando %@', name)}
      byline={asked}
      extra={
        store.isAdmin ? (
          <View style={{ flexDirection: 'row' }}>
            <PillButton title={t('Responder no lugar de %@', name)} icon={Icons.Edit} fill={T.chip} text={T.text} onClick={() => setAnsweringFor(message.id)} />
          </View>
        ) : null
      }
    />
  );
}

function confirm(store: Store, q: Question, ok: boolean): void {
  store.launch(async () => {
    try {
      await store.confirm(q, ok);
    } catch (e) {
      if (e instanceof Refusal) store.problem = e.why;
      else throw e;
    }
  });
}

/** A question from before decisions, waiting: what it asks, answered by the next message here. */
export function TextQuestionBubble({ question }: { question: string }) {
  const T = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: T.accentSoft, borderRadius: 16, padding: 12, gap: 8, alignSelf: 'flex-start' }}>
      <Icon name={Icons.AutoMirrored.Rounded.ContactSupport} size={20} color={T.actionText} />
      <Text style={[body(16), { color: T.actionText, flexShrink: 1 }]}>{question}</Text>
    </View>
  );
}

/**
 * The card's calls, in order: each answer is saved before the next one, and before the decisions
 * are sent (two calls launched apart could reach the server the other way round).
 */
class AskCalls {
  /** The last call, done (whether it worked or not): what the next one waits for (Kotlin's `Job.join`). */
  private last: Promise<void> | null = null;
  sending = false;

  constructor(
    private readonly store: Store,
    private readonly id: string,
    private readonly changed: () => void,
  ) {}

  answer = (index: number, answer: Answer | null): void => {
    const before = this.last;
    const call = (async () => {
      await before;
      await this.store.answerDecision(this.id, index, answer);
    })();
    this.last = call.then(() => {}, () => {});
    this.store.launch(() => call);
  };

  send = (): void => {
    if (this.sending) return;
    this.sending = true;
    this.changed();
    const before = this.last;
    // It failed if the card is still there (the banner says so): it can go again.
    const call = (async () => {
      try {
        await before;
        await this.store.submitDecisions(this.id);
      } finally {
        this.sending = false;
        this.changed();
      }
    })();
    this.last = call.then(() => {}, () => {});
    this.store.launch(() => call);
  };
}

/** The card, answered through the store. */
export function StoreAskCard({
  id,
  questions,
  saved,
  mode,
  badge,
  byline = null,
  answeredInText = false,
  fill,
  padding = 14,
  extra = null,
}: {
  id: string;
  questions: Decision[];
  saved: (Answer | null)[] | null;
  mode: AskMode;
  badge: string | null;
  byline?: string | null;
  answeredInText?: boolean;
  fill?: Color;
  padding?: number;
  extra?: ReactNode;
}) {
  const store = useStoreRef();
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const calls = useMemo(() => new AskCalls(store, id, bump), [store, id]);
  return (
    <AskCard
      id={id}
      questions={questions}
      saved={saved}
      mode={mode}
      badge={badge}
      byline={byline}
      answeredInText={answeredInText}
      sending={calls.sending}
      onAnswer={calls.answer}
      onSend={calls.send}
      fill={fill}
      padding={padding}
      extra={extra}
    />
  );
}

/**
 * `Answer`: this person may answer it now. `View`: someone else's to answer (or not yet asked).
 * `Done`: answered. `badge`: the state, as the head says it; `byline`: who asked whom (a team).
 * `onAnswer` keeps one decision's answer on the server; `onSend` sends them all as my message.
 */
export function AskCard({
  id,
  questions,
  saved,
  mode,
  badge,
  byline = null,
  answeredInText = false,
  sending = false,
  onAnswer = () => {},
  onSend = () => {},
  fill,
  padding = 14,
  extra = null,
}: {
  id: string;
  questions: Decision[];
  saved: (Answer | null)[] | null;
  mode: AskMode;
  badge: string | null;
  byline?: string | null;
  answeredInText?: boolean;
  sending?: boolean;
  onAnswer?: (index: number, answer: Answer | null) => void;
  onSend?: () => void;
  fill?: Color;
  padding?: number;
  extra?: ReactNode;
}) {
  const T = useTheme();
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: fill ?? T.panel, borderRadius: 22, padding, gap: 12 }}>
      {mode === 'answer' ? (
        <Answering key={id} id={id} questions={questions} saved={saved} badge={badge} byline={byline} sending={sending} onAnswer={onAnswer} onSend={onSend} />
      ) : mode === 'view' ? (
        <>
          <Head badge={badge} byline={byline} done={false} />
          <Asked questions={questions} />
        </>
      ) : (
        <>
          <Head badge={badge} byline={byline} done />
          <Summary questions={questions} answers={saved} answeredInText={answeredInText} />
        </>
      )}
      {extra}
    </View>
  );
}

function Head({ badge, byline, done, nav = null }: { badge: string | null; byline: string | null; done: boolean; nav?: ReactNode }) {
  const T = useTheme();
  if (badge == null && byline == null && nav == null) return null;
  const tint = done ? T.good : T.actionText;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 1, gap: 2 }}>
        {badge != null ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name={done ? Icons.CheckCircle : Icons.AutoMirrored.Rounded.ContactSupport} size={16} color={tint} />
            <Text style={[body(13, 'semibold'), { color: tint, flexShrink: 1 }]}>{badge}</Text>
          </View>
        ) : null}
        {byline != null ? <Text style={[body(12), { color: T.text3 }]}>{byline}</Text> : null}
      </View>
      {nav}
    </View>
  );
}

/** The question: a title, or (only one from before the length limit) the text it is. */
function Title({ q }: { q: Decision }) {
  const T = useTheme();
  if (q.isLong) return <MarkdownView text={q.question} size={15} />;
  return (
    <Text accessibilityRole="header" style={[body(16, 'semibold'), { color: T.text }]}>
      {q.question}
    </Text>
  );
}

/** Someone else's question, waiting: each decision with its options, to read. */
function Asked({ questions }: { questions: Decision[] }) {
  const T = useTheme();
  return (
    <View style={{ gap: 10 }}>
      {questions.map((q, i) => (
        <View key={i} style={{ gap: 6 }}>
          {q.isLong ? (
            <MarkdownView text={q.question} size={15} />
          ) : (
            <Text style={[body(15, 'semibold'), { color: T.text }]}>{questions.length > 1 ? `${i + 1}. ${q.question}` : q.question}</Text>
          )}
          {q.options != null ? (
            <Flow spacing={6}>
              {q.options.map((o, oi) => (
                <Text key={oi} style={[body(13, 'medium'), { color: T.text2, backgroundColor: T.chip, borderRadius: 999, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 5 }]}>
                  {o.label}
                </Text>
              ))}
            </Flow>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** Answered: each decision and what was chosen. Answered in writing: the questions, and a note. */
function Summary({ questions, answers, answeredInText }: { questions: Decision[]; answers: (Answer | null)[] | null; answeredInText: boolean }) {
  const T = useTheme();
  const any = answers?.some((a) => Decisions.isAnswered(a)) === true;
  return (
    <View style={{ gap: 10 }}>
      {questions.map((q, i) => {
        const given = answers?.[i] ?? null;
        const a = given != null && Decisions.isAnswered(given) ? given : null;
        let muted = '';
        if (!(a != null && !a.skipped)) {
          muted = a != null ? Decisions.answerLabel(q, a) : any ? t('respondida em texto') : t('respondida na mensagem abaixo');
        }
        return (
          <View key={i} style={{ gap: 2 }}>
            {q.isLong ? <MarkdownView text={q.question} size={14} color={T.text2} /> : <Text style={[body(14), { color: T.text2 }]}>{q.question}</Text>}
            {a != null && !a.skipped ? (
              <Text style={[body(15, 'semibold'), { color: T.text }]}>{Decisions.answerLabel(q, a)}</Text>
            ) : (
              <Text style={[body(14), { fontStyle: 'italic', color: T.text3 }]}>{muted}</Text>
            )}
          </View>
        );
      })}
      {answeredInText && any ? <Text style={[body(13), { color: T.text3 }]}>{t('Com uma resposta escrita, logo abaixo.')}</Text> : null}
    </View>
  );
}

const REVIEW = -1;

/** The answers as the server has them, one per decision: a key that changes only with what they say (Compose's structural `==`). */
function savedKey(saved: (Answer | null)[] | null): string {
  return JSON.stringify(saved?.map((a) => (a != null ? a.json : null)) ?? null);
}

function Answering({
  id,
  questions,
  saved,
  badge,
  byline,
  sending,
  onAnswer,
  onSend,
}: {
  id: string;
  questions: Decision[];
  saved: (Answer | null)[] | null;
  badge: string | null;
  byline: string | null;
  sending: boolean;
  onAnswer: (index: number, answer: Answer | null) => void;
  onSend: () => void;
}) {
  const T = useTheme();
  const fromServer = (): (Answer | null)[] => questions.map((_, i) => saved?.[i] ?? null);
  // Answers given here show at once, before the server echoes them back.
  const [answers, setAnswers] = useState<(Answer | null)[]>(fromServer);
  const echoed = savedKey(saved);
  useEffect(() => {
    setAnswers(fromServer());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [echoed]);
  const allAnswered = (list: (Answer | null)[]) => Decisions.firstUnanswered(questions, list) === -1;
  const [step, setStep] = useState<number>(() => {
    const unfinished = questions.findIndex((_, i) => drafts.has(draftKey(id, i))); // back where I was typing
    const first = Decisions.firstUnanswered(questions, saved);
    return unfinished !== -1 ? unfinished : first !== -1 ? first : questions.length > 1 ? REVIEW : 0;
  });

  function commit(index: number, answer: Answer | null) {
    drafts.delete(draftKey(id, index));
    const next = [...answers];
    next[index] = answer;
    setAnswers(next);
    onAnswer(index, answer);
    if (answer == null) return;
    if (questions.length === 1) return onSend();
    const after = questions.findIndex((_, i) => i > index && !Decisions.isAnswered(next[i] ?? null));
    setStep(after !== -1 ? after : allAnswered(next) ? REVIEW : Decisions.firstUnanswered(questions, next));
  }

  // Leaving a decision with the arrows keeps what's on it, as its answer if it is one.
  function settle(): (Answer | null)[] {
    if (step === REVIEW) return answers;
    const key = draftKey(id, step);
    const draft = drafts.get(key);
    if (draft === undefined) return answers;
    drafts.delete(key);
    const answer = Decisions.draftAnswer(questions[step], draft);
    const next = [...answers];
    next[step] = answer;
    setAnswers(next);
    onAnswer(step, answer);
    return next;
  }

  function go(to: number) {
    const settled = settle();
    if (to === REVIEW && !allAnswered(settled)) return;
    setStep(to);
  }

  const position = step === REVIEW ? questions.length : step;
  let nav: ReactNode = null;
  if (questions.length > 1) {
    const canGoNext = step !== REVIEW && (step < questions.length - 1 || allAnswered(answers));
    nav = (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <NavButton icon={Icons.AutoMirrored.Rounded.KeyboardArrowLeft} label={t('Anterior')} enabled={position > 0} onClick={() => go(position - 1)} />
        <Text style={[body(12, 'semibold'), { fontVariant: ['tabular-nums'], color: T.text3 }]}>
          {step === REVIEW ? t('Revisão') : t('%lld de %lld', position + 1, questions.length)}
        </Text>
        <NavButton
          icon={Icons.AutoMirrored.Rounded.KeyboardArrowRight}
          label={t('Próxima')}
          enabled={canGoNext}
          onClick={() => go(position + 1 < questions.length ? position + 1 : REVIEW)}
        />
      </View>
    );
  }

  return (
    <>
      <Head badge={badge} byline={byline} done={false} nav={nav} />
      {questions.length > 1 ? (
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {questions.map((_, i) => {
            const color = Decisions.isAnswered(answers[i] ?? null) ? T.action : i === step ? alpha(T.actionText, 0.4) : T.track;
            return <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: color }} />;
          })}
        </View>
      ) : null}
      {step === REVIEW ? (
        <Review questions={questions} answers={answers} sending={sending} onEdit={(i) => setStep(i)} onSend={onSend} />
      ) : (
        <DecisionStep
          key={step}
          draftId={draftKey(id, step)}
          question={questions[step]}
          answer={answers[step] ?? null}
          last={questions.length === 1}
          sending={sending}
          onAnswer={(a) => commit(step, a)}
        />
      )}
    </>
  );
}

function NavButton({ icon, label, enabled, onClick }: { icon: IconName; label: string; enabled: boolean; onClick: () => void }) {
  const T = useTheme();
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      android_ripple={{ color: alpha(T.text, 0.12), borderless: true, radius: 18 }}
      style={{ width: 36, height: 36, borderRadius: 18, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={20} color={enabled ? T.text2 : alpha(T.text3, 0.4)} />
    </Pressable>
  );
}

function DecisionStep({
  draftId,
  question,
  answer,
  last,
  sending,
  onAnswer,
}: {
  draftId: string;
  question: Decision;
  answer: Answer | null;
  last: boolean;
  sending: boolean;
  onAnswer: (answer: Answer) => void;
}) {
  const T = useTheme();
  const options = question.options ?? [];
  const [draft, setDraft] = useState<AnswerDraft>(() => drafts.get(draftId) ?? AnswerDraft.of(answer));
  function edit(next: AnswerDraft) {
    drafts.set(draftId, next);
    setDraft(next);
  }
  // "Outra coisa" opens a field in its row; open from the start when it already has an answer.
  const [writing, setWriting] = useState(() => {
    const other = drafts.get(draftId)?.other ?? answer?.other ?? null;
    return other != null && other.length > 0;
  });
  const [focusOther, setFocusOther] = useState(false);
  const multiple = question.isMultiple;
  const typed = Decisions.draftAnswer(question, draft);
  function confirmTyped() {
    if (typed != null) onAnswer(typed);
  }
  const blank = (s: string) => s.trim().length === 0;

  return (
    <View style={{ gap: 10 }}>
      <Title q={question} />
      {question.isText ? (
        <AnswerField value={draft.text} placeholder={t('Sua resposta')} minLines={2} onDone={null} onChange={(v) => edit(draft.copy({ text: v }))} />
      ) : (
        <View style={{ gap: 6 }}>
          {options.map((o, i) => {
            const on = draft.chosen.includes(i) || (!multiple && answer?.chosen?.includes(i) === true && blank(draft.other));
            return (
              <OptionRow
                key={i}
                label={o.label}
                detail={o.description}
                on={on}
                multiple={multiple}
                enabled={!sending}
                onClick={() => {
                  if (!multiple) onAnswer(new Answer({ chosen: [i] }));
                  else edit(draft.copy({ chosen: draft.chosen.includes(i) ? draft.chosen.filter((c) => c !== i) : [...draft.chosen, i] }));
                }}
              />
            );
          })}
          {writing ? (
            <View
              style={{
                alignSelf: 'stretch',
                borderRadius: 16,
                overflow: 'hidden',
                backgroundColor: !blank(draft.other) ? T.accentSoft : T.bg,
                paddingHorizontal: 14,
                paddingVertical: 12,
              }}
            >
              <Field
                value={draft.other}
                onValueChange={(v) => edit(draft.copy({ other: v }))}
                placeholder={t('Escreva sua resposta…')}
                textStyle={body(15)}
                capitalization="sentences"
                imeAction="done"
                onDone={confirmTyped}
                submitBehavior="submit"
                autoFocus={focusOther}
                style={{ alignSelf: 'stretch' }}
              />
            </View>
          ) : (
            <Pressable
              onPress={() => {
                setFocusOther(true);
                setWriting(true);
              }}
              disabled={sending}
              accessibilityRole="button"
              android_ripple={{ color: alpha(T.text, 0.12) }}
              style={{
                alignSelf: 'stretch',
                minHeight: 48,
                borderRadius: 16,
                overflow: 'hidden',
                backgroundColor: T.bg,
                paddingHorizontal: 14,
                paddingVertical: 10,
                flexDirection: 'row',
                alignItems: 'center',
              }}
            >
              <Text style={[body(15, 'semibold'), { color: T.text2, flex: 1 }]}>{t('Outra coisa…')}</Text>
              <Icon name={Icons.Edit} size={16} color={T.text3} />
            </Pressable>
          )}
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[body(12), { color: T.text3, flex: 1 }]}>
          {question.isText ? '' : multiple ? t('Marque quantas quiser') : t('Toque numa opção')}
        </Text>
        <PillButton title={t('Pular')} icon={null} fill={T.chip} text={T.text2} enabled={!sending} onClick={() => onAnswer(new Answer({ skipped: true }))} />
        {!question.isText && !multiple && !writing ? null : (
          <PillButton
            title={last ? t('Enviar') : t('Próxima')}
            icon={last ? Icons.AutoMirrored.Rounded.Send : null}
            fill={T.action}
            text={T.onAction}
            style={{ opacity: typed != null && !sending ? 1 : 0.45 }}
            enabled={typed != null && !sending}
            onClick={confirmTyped}
          />
        )}
      </View>
    </View>
  );
}

/** One of the agent's options: a tap picks it (single) or ticks it (multiple). */
function OptionRow({
  label,
  detail,
  on,
  multiple,
  enabled,
  onClick,
}: {
  label: string;
  detail: string | null;
  on: boolean;
  multiple: boolean;
  enabled: boolean;
  onClick: () => void;
}) {
  const T = useTheme();
  const mark = multiple ? 6 : 11;
  return (
    <Pressable
      onPress={onClick}
      disabled={!enabled}
      accessibilityRole={multiple ? 'checkbox' : 'radio'}
      accessibilityState={multiple ? { checked: on, disabled: !enabled } : { selected: on, disabled: !enabled }}
      android_ripple={{ color: alpha(T.text, 0.12) }}
      style={{
        alignSelf: 'stretch',
        minHeight: 48,
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: on ? T.accentSoft : T.bg,
        paddingHorizontal: 14,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[body(15, 'semibold'), { color: on ? T.actionText : T.text }]}>{label}</Text>
        {detail != null ? <Text style={[body(13), { color: T.text2 }]}>{detail}</Text> : null}
      </View>
      <View
        style={[
          { width: 22, height: 22, borderRadius: mark, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
          on ? { backgroundColor: T.action } : { borderWidth: 1.5, borderColor: T.track },
        ]}
      >
        {on ? <Icon name={Icons.Check} size={14} color={WHITE} /> : null}
      </View>
    </Pressable>
  );
}

function AnswerField({
  value,
  placeholder,
  minLines,
  onDone,
  onChange,
}: {
  value: string;
  placeholder: string;
  minLines: number;
  onDone: (() => void) | null;
  onChange: (v: string) => void;
}) {
  const T = useTheme();
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: T.bg, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12 }}>
      <Field
        value={value}
        onValueChange={onChange}
        placeholder={placeholder}
        textStyle={body(16)}
        minLines={minLines}
        maxLines={8}
        capitalization="sentences"
        imeAction={onDone != null ? 'done' : 'default'}
        onDone={onDone ?? undefined}
        style={{ alignSelf: 'stretch' }}
      />
    </View>
  );
}

/** Every decision answered: what goes, a tap on one to change it, and Send. */
function Review({
  questions,
  answers,
  sending,
  onEdit,
  onSend,
}: {
  questions: Decision[];
  answers: (Answer | null)[];
  sending: boolean;
  onEdit: (index: number) => void;
  onSend: () => void;
}) {
  const T = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={[body(16, 'semibold'), { color: T.text }]}>
        {t('Confira antes de enviar')}
      </Text>
      <View style={{ gap: 6 }}>
        {questions.map((q, i) => {
          const a = answers[i] ?? null;
          const skipped = a?.skipped === true;
          return (
            <Pressable
              key={i}
              onPress={() => onEdit(i)}
              disabled={sending}
              accessibilityRole="button"
              accessibilityHint={t('Mudar esta resposta')}
              android_ripple={{ color: alpha(T.text, 0.12) }}
              style={{
                alignSelf: 'stretch',
                borderRadius: 16,
                overflow: 'hidden',
                backgroundColor: T.bg,
                paddingHorizontal: 14,
                paddingVertical: 10,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text numberOfLines={2} style={[body(13), { color: T.text2 }]}>
                  {q.isLong ? t('Pergunta') : q.question}
                </Text>
                <Text style={[skipped ? [body(15), { fontStyle: 'italic' as const }] : body(15, 'semibold'), { color: skipped ? T.text3 : T.text }]}>
                  {a != null ? Decisions.answerLabel(q, a) : ''}
                </Text>
              </View>
              <Icon name={Icons.Edit} size={16} color={T.text3} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[body(12), { color: T.text3, flex: 1 }]}>{t('Toque numa resposta pra mudar')}</Text>
        <View style={{ width: 8, height: 8 }} />
        <PillButton
          title={t('Enviar')}
          icon={Icons.AutoMirrored.Rounded.Send}
          fill={T.action}
          text={T.onAction}
          style={{ opacity: sending ? 0.45 : 1 }}
          enabled={!sending}
          onClick={onSend}
        />
      </View>
    </View>
  );
}
