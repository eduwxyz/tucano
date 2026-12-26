// A new agent, step by step: the Tuca's builder screen (from the sidebar), where he proposes one beside
// the chat and the person makes it at once or first sets what it can use and its first task; and the introduction's "Prefiro configurar do
// zero" (Intro.tsx), the same form from a template, which hands the agent back to the introduction.
import { guardOf } from '../../../shared/actions'
import { emptyChoice, specialize, SpecialtyTopics, StudyScreen, type SpecialtyChoice } from './SpecialtyParts'
import { call } from '../rpc'
import { L } from '../../../shared/lang'
import { instructionLengthNote } from '../../../shared/instructions'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  ENGINES,
  MODELS,
  bring,
  customModel,
  getState,
  createFromDraft,
  deleteConversation,
  dmWith,
  modelInfo,
  usable,
  navigate,
  newAgentDraft,
  openDm,
  askAgent,
  amAdmin,
  undoProposal,
  saveAgent,
  sendMessage,
  slug,
  ensureTuca,
  removeTucaLeave,
  settleDraft,
  toast,
  isTeam,
  messagesIn,
  proposalsOf,
  useStore,
  type Agent,
  type AgentColor,
  type AgentDraft,
  type GrantLevel,
  type Message,
  type State,
  type View
} from '../store'
import { ModelPicker, usableEngines } from './Harness'
import { ColorPicker, LookPicker, lookSummary, Popover, Toggle } from './Pages'
import { Composer, MessageList } from './Conversation'
import { draftAgent, EFFORT, UseDraft } from './Tuca'
import { describeRoutine } from './Routines'
import { AutonomyPick } from './AutonomyPick'
import { confirmDialog } from './Dialogs'
import { autonomyChosen, FIRST_AUTONOMY, storedAutonomy } from '../../../shared/onboarding'
import { FELT_LOOK } from '../../../shared/felt'
import { AgentAvatar, ago, Icon, type IconName } from './ui'
import { ConnectorTile } from './ConnectorStore'
import { lastSaid, tucaConversations, tucaTitle } from '../tuca-conversations'
import { leaveRows, type LeaveRow } from '../tuca-leaves'
import { latestAsk, newestDraft, subjectOf, tucaStage, type Subject, type TucaStage, type Want } from '../tuca-screen'
import { TeamSide } from './TucaTeam'

type Computer = 'none' | 'linux' | 'mac'

interface Template {
  id: string
  title: string
  pitch: string
  icon: IconName
  name: string
  role: string
  color: AgentColor
  instructions: string
  tasks: string[]
}

const TEMPLATES = (): Template[] => [
  {
    id: 'pesquisa',
    title: L('ui.onboarding.research'),
    pitch: L('ui.onboarding.searchesTheWebAndAnswers'),
    icon: 'globe',
    name: 'Iris',
    role: L('ui.onboarding.research'),
    color: 'sky',
    instructions: L('ui.onboarding.searchesTheWebBeforeAnswering'),
    tasks: [
      L('ui.onboarding.whatWereThe3MostImportant'),
      L('ui.onboarding.compareNotionObsidianAnd')
    ]
  },
  {
    id: 'dev',
    title: L('ui.onboarding.engineering'),
    pitch: L('ui.onboarding.helpsWithCodeArchitecture'),
    icon: 'terminal',
    name: 'Leo',
    role: L('ui.onboarding.engineering'),
    color: 'violet',
    instructions: L('ui.onboarding.helpsWithCodeArchitecture2'),
    tasks: [
      L('ui.onboarding.explainTheDifferenceBetween'),
      L('ui.onboarding.whatAreGoodPracticesForOrganizing')
    ]
  },
  {
    id: 'conteudo',
    title: L('ui.onboarding.content'),
    pitch: L('ui.onboarding.writesPostsAndCopyInYour'),
    icon: 'edit',
    name: 'Nina',
    role: L('ui.onboarding.content'),
    color: 'rose',
    instructions: L('ui.onboarding.writesPostsEmailsAndCopy'),
    tasks: [
      L('ui.onboarding.write3LinkedinPostIdeasAbout'),
      L('ui.onboarding.writeAPoliteEmailDeclining')
    ]
  },
  {
    id: 'assistente',
    title: L('ui.onboarding.assistant'),
    pitch: L('ui.onboarding.organizesTasksScheduleAnd'),
    icon: 'clock',
    name: 'Bia',
    role: L('ui.onboarding.assistant'),
    color: 'amber',
    instructions: L('ui.onboarding.helpsOrganizeTheDayTasks'),
    tasks: [
      L('ui.onboarding.helpMePlanTheWeekFirstAsk'),
      L('ui.onboarding.putTogetherAShoppingList')
    ]
  },
  {
    id: 'zero',
    title: L('ui.onboarding.fromScratch'),
    pitch: L('ui.onboarding.youWriteWhatItDoes'),
    icon: 'plus',
    name: '',
    role: '',
    color: 'teal',
    instructions: '',
    tasks: [L('ui.onboarding.hiIntroduceYourselfAndTell')]
  }
]

const STEPS = ['agent', 'powers', 'first'] as const
type Step = (typeof STEPS)[number]

function unique(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let i = 2; ; i++) if (!taken.includes(`${base}-${i}`)) return `${base}-${i}`
}

// The app's own list, for the harnesses on a plan (a gateway names its own models).
const readyModels = (engines: State['settings']['engines']): typeof MODELS => MODELS.filter((m) => engines[m.engine].loggedIn && engines[m.engine].route !== 'gateway')

// A template fills in who the agent is; the model stays if it still works.
function fromTemplate(a: Agent, t: Template, models: typeof MODELS): Agent {
  const model = MODELS.some((m) => m.id === a.modelId) ? (models.find((m) => m.id === a.modelId) ?? models[0]) : modelInfo(a.modelId) ? { id: a.modelId } : models[0]
  return { ...a, name: t.name, role: t.role, color: t.color, customColor: undefined, instructions: t.instructions, modelId: model?.id ?? a.modelId, web: true }
}

// `manual`: the introduction's form, which gives the agent and its first message back to it.
export interface ManualIntro {
  onBack: () => void
  onCreate: (agent: Agent, task: string) => Promise<void>
}

// `making`: opened to make an agent (the + by Agentes), so the proposal is beside the chat from the start.
// `byHand`: opened on the templates form instead of the Tuca's conversation (one link away from it).
const NO_ONE: { id?: string; error?: string } = {}
export function Onboarding({ build = false, from, manual, making = false, byHand = false }: { build?: boolean; from?: View; manual?: ManualIntro; making?: boolean; byHand?: boolean } = {}): ReactNode {
  const settings = useStore((s) => s.settings)
  const handles = useStore((s) => s.agents.map((a) => a.handle))
  const connectors = useStore((s) => s.connectors)

  const steps = STEPS
  const [step, setStep] = useState<Step>('agent')
  const [template, setTemplate] = useState<Template>(() => TEMPLATES()[0]!)
  // From the introduction it starts on Normal, as the introduction's own agent does; the builder follows Settings.
  const [agent, setAgent] = useState<Agent>(() => ({ ...fromTemplate(newAgentDraft(), TEMPLATES()[0]!, readyModels(settings.engines)), ...(manual ? { autonomy: storedAutonomy(FIRST_AUTONOMY, settings.autonomy) } : {}) }))
  const [computer, setComputer] = useState<Computer>('none')
  const [task, setTask] = useState(() => TEMPLATES()[0]!.tasks[0]!)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('') // why the agent wasn't created (a person's name, a taken @)
  const [grants, setGrants] = useState<Record<string, GrantLevel>>({})
  // What it studies once created, to arrive knowing it (src/core/specialty.ts); null: it doesn't.
  const [spec, setSpec] = useState<SpecialtyChoice | null>(null)
  // The builder's form starts from what the agent will do: the sentence, and the one the agent shown was drafted from.
  const [job, setJob] = useState('')
  const [drafted, setDrafted] = useState<string | null>(null)
  // Made, and studying: its study takes the screen (the agent just created).
  const [studyOf, setStudyOf] = useState<string | null>(null)
  // The agent comes from the Tuca's card, or from the form for who prefers it (always, from the introduction).
  const [hand, setManual] = useState(!!manual || byHand)
  // Whether the form was reached from the Tuca's conversation ("Prefiro montar eu mesmo"): its "Voltar"
  // goes back there; opened on the form, it closes the screen.
  const [handFromTuca, setHandFromTuca] = useState(false)
  const [fromTuca, setFromTuca] = useState<{ messageId: string; task?: string } | null>(null)
  // The person's conversation with the Tuca, where they left it: every way in (the sidebar, the + by
  // Agentes, a mission, the command menu) opens the same one, messages, cards and what was being
  // typed, and his session goes on. "Nova conversa" starts another on purpose.
  const [called, setTucaConv] = useState<{ id?: string; error?: string }>({})
  // With the app just opened, that conversation may still be on its way: until all of it is here, he is still being called.
  const coming = useStore((s) => !!called.id && !!s.coming?.conversations.has(called.id))
  useEffect(() => void (coming && bring(called.id!, true)), [coming, called.id])
  const tucaConv: typeof called = coming ? NO_ONE : called

  // The Tuca's screen (not the form). Beside his conversation sits what it is about: the team he passes
  // requests to, or the proposal of an agent while he builds one, and only then the named steps on top.
  const withTuca = build && !hand
  const tucaAt = useStore((s) => (tucaConv.id ? tucaStage(newestDraft(messagesIn(s, tucaConv.id))) : 'talk'))
  // What the person asked this screen for: to make an agent (until they go back to the team), and which
  // made agent's card they already closed.
  const [want, setWant] = useState<Want>(making ? { build: {} } : {})
  // "To make an agent" holds until something asked after that is passed on: here is what was asked last.
  const lastAsk = (): string => (tucaConv.id ? (latestAsk(messagesIn(getState(), tucaConv.id))?.id ?? '') : '')
  useEffect(() => {
    if (tucaConv.id && want.build && want.build.asked === undefined) setWant({ build: { asked: lastAsk() } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tucaConv.id])
  // While he is being called, the team is beside him already, unless there is none yet or the person came to make an agent.
  const subject = useStore((s): Subject => {
    const tuca = s.agents.find((a) => a.kind === 'tuca')
    if (tucaConv.id && tuca) return subjectOf(s, tuca.id, tucaConv.id, messagesIn(s, tucaConv.id), want)
    return tuca && !called.error && !want.build && s.agents.some(isTeam) ? 'team' : 'build'
  })
  const newest = useStore((s) => (tucaConv.id ? newestDraft(messagesIn(s, tucaConv.id))?.id : undefined))

  const models = readyModels(settings.engines)
  const ready = usableEngines(settings)
  const at = steps.indexOf(step)
  // Which way the next step slides in: forward from the right, back from the left.
  const [dir, setDir] = useState<'next' | 'back'>('next')
  const go = (s: Step): void => {
    setDir(steps.indexOf(s) < at ? 'back' : 'next')
    setStep(s)
  }
  const next = (): void => go(steps[at + 1]!)
  const back = (): void => go(steps[at - 1]!)
  const patch = (p: Partial<Agent>): void => (setAgent((a) => ({ ...a, ...p })), setError(''))
  const leave = (): void => {
    const channel = getState().conversations.find((c) => c.kind === 'channel')
    navigate(from ?? (channel ? { kind: 'conversation', id: channel.id } : { kind: 'approvals' }))
  }
  const close = (): void => (manual ? manual.onBack() : leave())

  // On the builder screen the Tuca starts on his own model.
  useEffect(() => {
    if (!build || step !== 'agent' || called.id || called.error) return
    ensureTuca(agent.modelId)
      .then((r) => setTucaConv({ id: r.conversationId }))
      .catch((e: unknown) => setTucaConv({ error: e instanceof Error ? e.message : String(e) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  // The first harness that works sets the model; a template keeps it. Off a plan
  // (a gateway, OpenCode, Pi) the person picks from what the harness lists.
  useEffect(() => {
    const m = modelInfo(agent.modelId)
    if (m && ready.includes(m.engine)) return
    if (models.length) patch({ modelId: models[0]!.id })
    else if (ready[0]) patch({ modelId: customModel(ready[0], '') })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready.join()])

  const pick = (t: Template): void => {
    setTemplate(t)
    setAgent((a) => fromTemplate(a, t, models))
    setTask(t.tasks[0]!)
  }

  // A Tuca card: its agent becomes the new one (same id), with its access; powers and first task follow.
  const useDraft = (d: AgentDraft, messageId: string): void => {
    setAgent((a) => ({ ...draftAgent(d), id: a.id, limit: a.limit, autonomy: a.autonomy }))
    setGrants(Object.fromEntries(connectors.map((c) => [c.id, d.grants[c.id] ?? 'none'])))
    setFromTuca({ messageId, task: d.task })
    if (d.task) setTask(d.task)
    next()
  }

  const handle = unique(slug(agent.name).length >= 2 ? slug(agent.name) : L('ui.onboarding.agent'), handles)
  const tasks = [
    ...(computer !== 'none' ? [L('ui.onboarding.makeAPageWithALiveClockAnd')] : []),
    ...(agent.browser ? [L('ui.onboarding.openApnewsComInYourBrowser')] : []),
    ...(fromTuca?.task ? [fromTuca.task] : []),
    ...(fromTuca ? [] : template.tasks)
  ]

  async function finish(): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const a: Agent = { ...agent, name: agent.name.trim(), role: agent.role.trim(), handle, computer: computer !== 'none', computerKind: computer === 'mac' ? 'mac' : 'linux', grants: Object.fromEntries(connectors.map((c) => [c.id, grants[c.id] ?? 'read'])) }
      // From the introduction: it makes #geral and leaves the first message there, unsent.
      const study = (): Promise<unknown> | undefined => (spec?.area.trim() ? specialize(a.id, spec).catch((e: unknown) => toast(`${L('ui.specialty.couldntStart')} ${e instanceof Error ? e.message : ''}`.trim())) : undefined)
      if (manual) {
        await manual.onCreate(a, task.trim())
        return void (await study())
      }
      // From the builder screen: the agent, then a DM with it and its first task.
      await saveAgent(a, [])
      const studies = await study()
      if (fromTuca) settleDraft(fromTuca.messageId, a.id)
      const dm = await dmWith(a.id)
      // An agent that studies shows its study first: it answers no one until it's done, so no first task goes yet.
      if (studies && typeof studies === 'object') return setStudyOf(a.id)
      navigate({ kind: 'conversation', id: dm })
      sendMessage(dm, task.trim())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (studyOf) return <StudyScreen agentId={studyOf} onClose={leave} />
  return (
    <div className="onb">
      <div className="onb__drag" />
      <header className={`onb__top ${withTuca ? 'onb__top--steps' : ''}`}>
        {withTuca ? (
          <>
            <span />
            {step !== 'agent' || subject === 'build' ? <TucaSteps stage={step === 'agent' ? tucaAt : 'proposal'} detail={step === 'powers' ? L('ui.onboarding.access') : step === 'first' ? L('ui.onboarding.firstTask') : undefined} /> : <span />}
          </>
        ) : (
          <div className="onb__dots" aria-label={L('ui.onboarding.stepAtOfStepscount', { at: at + 1, stepsCount: steps.length })}>
            {steps.map((s, i) => (
              <span key={s} className={i === at ? 'is-now' : i < at ? 'is-done' : ''} />
            ))}
          </div>
        )}
        <button className="btn btn--ghost btn--sm" onClick={close}>
          {manual ? L('ui.onboarding.back') : L('ui.onboarding.close')}
        </button>
      </header>

      <div className="onb__scroll">
        <div className={`onb__stage ${withTuca && step === 'agent' ? 'onb__stage--tuca' : ''}`} key={step} data-dir={dir}>
          {step === 'agent' &&
            (hand && manual ? (
              <MakeAgent agent={agent} handle={handle} template={template} pick={pick} patch={patch} computer={computer} onBack={manual.onBack} onNext={next} />
            ) : hand ? (
              <MakeAgentByJob
                agent={agent}
                handle={handle}
                template={template}
                pick={pick}
                patch={patch}
                computer={computer}
                setComputer={setComputer}
                spec={spec}
                setSpec={setSpec}
                job={job}
                setJob={setJob}
                drafted={drafted}
                setDrafted={setDrafted}
                onBack={() => (byHand && !handFromTuca ? leave() : setManual(false))}
                onTuca={build ? () => (setManual(false), setWant({ build: { asked: lastAsk() } })) : undefined}
                onNext={next}
              />
            ) : (
              <MeetTuca conv={tucaConv} setConv={(id) => setTucaConv({ id })} onUse={useDraft} onManual={() => (setHandFromTuca(true), setManual(true))} subject={subject} onBuild={() => setWant({ build: { asked: lastAsk() } })} onTeam={() => setWant({ closed: newest })} />
            ))}
          {step === 'powers' && <Powers agent={agent} handle={handle} patch={patch} computer={computer} setComputer={setComputer} grants={grants} setGrants={setGrants} onBack={back} onNext={spec && !manual ? () => void finish() : next} {...(spec && !manual ? { create: busy ? L('ui.onboarding.creating') : L('ui.onboarding.createAndStartStudying'), busy, error } : {})} />}
          {step === 'first' && <FirstTask agent={agent} handle={handle} computer={computer} manual={!!manual} tasks={tasks} task={task} setTask={setTask} busy={busy} error={error} onBack={back} onFinish={() => void finish()} />}
        </div>
      </div>
    </div>
  )
}

// `pinned`: a bar held at the bottom of the column, so it's in sight however long the form is.
function Nav({ onBack, onNext, next = L('ui.onboarding.continue'), disabled, pinned }: { onBack?: () => void; onNext: () => void; next?: ReactNode; disabled?: boolean; pinned?: boolean }): ReactNode {
  return (
    <div className={`onb__nav ${pinned ? 'onb__nav--pinned' : ''}`}>
      {onBack ? (
        <button className="btn btn--ghost" onClick={onBack}>
          <Icon name="back" size={14} /> {L('ui.onboarding.back')}
        </button>
      ) : (
        <span />
      )}
      <button className="btn btn--primary btn--lg" disabled={disabled} onClick={onNext}>
        {next}
      </button>
    </div>
  )
}

// ---------- 4. the agent ----------

// The top of the builder screen with the Tuca: where you are, by name. `detail`: which part of the
// proposal is being set (its access, its first task) once it left the chat.
function TucaSteps({ stage, detail }: { stage: TucaStage; detail?: string }): ReactNode {
  const steps = [L('ui.onboarding.conversation'), L('ui.onboarding.proposal'), L('ui.onboarding.done')]
  const now = stage === 'talk' ? 0 : stage === 'proposal' ? 1 : 2
  return (
    <ol className="onb-steps" aria-label={L('ui.onboarding.stepNowOf3Steps', { now: now + 1, steps: steps[now] })}>
      {steps.map((s, i) => (
        <li key={s} className={i < now ? 'is-done' : i === now ? 'is-now' : ''} aria-current={i === now ? 'step' : undefined}>
          <span className="onb-steps__n">{i < now || stage === 'done' ? <Icon name="check" size={11} /> : i + 1}</span>
          {s}
          {i === now && detail && <span className="onb-steps__detail"> · {detail}</span>}
        </li>
      ))}
    </ol>
  )
}

// Ways to start. With a team: two requests he passes on, one for a new agent, one for what else he does
// (look into what broke). With no one yet: two to make an agent, two of what else he does.
// A click sends it, so the conversation starts at once; he asks for the rest.
const REQUESTS = (): { label: string; say: string }[] => [
  { label: L('ui.onboarding.noticeToMyCustomers'), say: L('ui.onboarding.iNeedAShortNoticeToMyCustomers') },
  { label: L('ui.onboarding.lookIntoASubjectForMe'), say: L('ui.onboarding.iWantSomeoneToLookIntoASubject') },
  { label: L('ui.onboarding.newAgentOnTheTeam'), say: L('ui.onboarding.iWantANewAgentOnTheTeam') },
  { label: L('ui.onboarding.whyDidARoutineFail'), say: L('ui.onboarding.whyDidARoutineFail') }
]
const SUGGESTIONS = (): { label: string; say: string }[] => [
  { label: L('ui.onboarding.triageTheSupportTicketsEvery'), say: L('ui.onboarding.iWantSomeoneToTriageTheSupport') },
  { label: L('ui.onboarding.sumUpMyDayAt6Pm'), say: L('ui.onboarding.iWantSomeoneToSumUpMyDay') },
  { label: L('ui.onboarding.whyDidARoutineFail'), say: L('ui.onboarding.whyDidARoutineFail') },
  { label: L('ui.onboarding.howDoApprovalsWork'), say: L('ui.onboarding.howDoApprovalsWork') }
]

const modelName = (id: string): string => {
  const m = modelInfo(id)
  if (!m) return id || '—'
  return m.id ? `${ENGINES[m.engine].label} · ${m.label}` : ENGINES[m.engine].label
}

// The Tuca's model as a chip in his field: it opens the same picker, above it.
function ModelChip({ value, onPick, note, applying }: { value: string; onPick: (v: string) => void; note: string; applying: boolean }): ReactNode {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    // A pick in the picker's own menu (drawn outside, over the page) isn't a click outside.
    const down = (e: MouseEvent): void => {
      const t = e.target as Element | null
      if (box.current?.contains(t) || t?.closest?.('.select__menu')) return
      setOpen(false)
    }
    // Escape closes the picker's menu first, then this (caught before the menu closes).
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && !document.querySelector('.select__menu') && setOpen(false))
    document.addEventListener('mousedown', down)
    window.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key, true)
    }
  }, [open])
  return (
    <span className="onb-tc__model" ref={box}>
      <button className={`onb-tc__chip ${open ? 'is-open' : ''}`} title={note} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        {applying && <span className="onb-tc__dot" aria-hidden />}
        {value ? modelName(value) : L('ui.onboarding.pickTheModel')}
        <Icon name="caret" size={12} />
      </button>
      {open && (
        <div className="onb-tc__pop" role="dialog" aria-label={L('ui.onboarding.tucasModel')}>
          <b>{L('ui.onboarding.tucasModel')}</b>
          <ModelPicker value={value} onChange={onPick} />
          <span className="hint">{applying ? L('ui.onboarding.callingTucaWithThisModel') : note}</span>
        </div>
      )}
    </span>
  )
}

// The person's other conversations with the Tuca, to go back to one: each is kept, one per request.
export function TucaConversations({ current, onPick }: { current?: string; onPick: (id: string) => void }): ReactNode {
  // As text: the rows are made new at every look, and a string is the same while nothing in them changed.
  const rows = useStore((s) => JSON.stringify(tucaConversations(s).map((c) => ({ id: c.id, title: tucaTitle(s, c), at: lastSaid(s, c), removable: !c.pair && c.kind === 'dm' }))))
  const list = JSON.parse(rows) as { id: string; title: string; at: number; removable: boolean }[]
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent): void => void (!box.current?.contains(e.target as Element | null) && setOpen(false))
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && setOpen(false))
    document.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  if (list.length < 2) return null
  // Asked first, as when a DM is deleted from the sidebar: there's no way to undo it.
  const remove = (c: { id: string; title: string }): void => {
    setOpen(false)
    void confirmDialog({
      title: L('ui.onboarding.deleteConversationTitle', { title: c.title }),
      body: L('ui.sidebar.messagesAndRoutinesOfThis', { agentName: 'Tuca' }),
      confirm: L('ui.sidebar.deleteTheConversation2'),
      danger: true
    }).then((ok) => {
      if (ok) void deleteConversation(c.id)
    })
  }
  return (
    <span className="onb-tc__convs" ref={box}>
      <button className="btn btn--ghost btn--sm" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>
        {L('ui.onboarding.conversationsListcount', { listCount: list.length })} <Icon name="caret" size={12} />
      </button>
      {open && (
        <div className="onb-tc__convs-pop" role="menu" aria-label={L('ui.onboarding.yourConversationsWithTuca')}>
          {list.map((c) => (
            <div key={c.id} className={`onb-tc__conv ${c.id === current ? 'is-on' : ''}`}>
              <button type="button" role="menuitemradio" aria-checked={c.id === current} className="onb-tc__conv-open" onClick={() => (setOpen(false), onPick(c.id))}>
                <span className="onb-tc__conv-title">{c.title}</span>
                <span className="onb-tc__conv-when">{ago(c.at)}</span>
              </button>
              {/* The open conversation can't be deleted from here, nor one between two people (the core refuses). */}
              {c.removable && c.id !== current && (
                <button type="button" className="icon-btn icon-btn--sm onb-tc__conv-remove" title={L('ui.sidebar.deleteTheConversation')} aria-label={L('ui.onboarding.deleteConversationTitle', { title: c.title })} onClick={() => remove(c)}>
                  <Icon name="trash" size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </span>
  )
}

// What the person let the Tuca do himself, with a way to take each back: he asks again the next time.
// In sight only while there is something to take back.
function TucaLeavesMenu(): ReactNode {
  const rows = useStore((s) => JSON.stringify(leaveRows(s)))
  const list = JSON.parse(rows) as LeaveRow[]
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent): void => void (!box.current?.contains(e.target as Element | null) && setOpen(false))
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && setOpen(false))
    document.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  if (!list.length) return null
  return (
    <span className="onb-tc__convs" ref={box}>
      <button className="btn btn--ghost btn--sm" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)} title={L('ui.onboarding.whatYouLetTucaDoHimselfYou')}>
        {L('ui.onboarding.allowedListcount', { listCount: list.length })} <Icon name="caret" size={12} />
      </button>
      {open && (
        <div className="onb-tc__convs-pop" role="dialog" aria-label={L('ui.onboarding.whatTucaMayDoHimself')}>
          <p className="onb-tc__leaves-note">{L('ui.onboarding.whatYouLetTucaDoHimselfWhen')}</p>
          {list.map((l) => (
            <div key={l.id} className="onb-tc__leave">
              <span className="onb-tc__leave-text">
                <span className="onb-tc__leave-kind">{l.kind}</span>
                <span className="onb-tc__leave-sub">
                  {L('ui.onboarding.usingUses', { uses: l.uses })} · {l.where}
                </span>
              </span>
              <button className="link" onClick={() => void removeTucaLeave(l.id)}>
                {L('ui.onboarding.takeBack')}
              </button>
            </div>
          ))}
        </div>
      )}
    </span>
  )
}

// With the Tuca: he takes a request and passes it on, or asks and proposes an agent, and the card beside
// the chat fills in with what he proposes. He starts on his own model; changing it keeps the conversation
// (he goes on from it on the new one). "Nova conversa" starts another: this one stays in "Conversas".
function MeetTuca({ conv: session, setConv, onUse, onManual, subject, onBuild, onTeam }: { conv: { id?: string; error?: string }; setConv: (id: string) => void; onUse: (d: AgentDraft, messageId: string) => void; onManual: () => void; subject: Subject; onBuild: () => void; onTeam: () => void }): ReactNode {
  const conv = session.id
  const tuca = useStore((s) => s.agents.find((a) => a.kind === 'tuca'))
  // What he proposes inside the app is made when his reply ends (not in the introduction, nor when turned off).
  const applyNow = useStore((s) => s.settings.tucaApplyNow !== false && s.settings.onboarding?.done !== false && amAdmin(s))
  const [model, setModel] = useState(tuca?.modelId ?? '')
  const [applying, setApplying] = useState(false)
  const [modelError, setModelError] = useState('')
  const typed = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (!model && tuca?.modelId) setModel(tuca.modelId)
  }, [model, tuca?.modelId])
  useEffect(() => () => clearTimeout(typed.current), [])
  const error = session.error ?? ''
  const messages = useStore((s) => (conv ? messagesIn(s, conv) : []))
  const said = messages.some((m) => m.author.kind === 'person')
  const [starting, setStarting] = useState(false)
  const hasTeam = useStore((s) => s.agents.some(isTeam))
  const building = subject === 'build'

  // Another conversation: this one is kept as it is, cards and all, and stays in "Conversas".
  async function startOver(): Promise<void> {
    setStarting(true)
    try {
      setConv((await ensureTuca(undefined, true)).conversationId)
    } catch (e) {
      setModelError(e instanceof Error ? e.message : String(e))
    } finally {
      setStarting(false)
    }
  }

  async function start(value: string): Promise<void> {
    if (conv && value === tuca?.modelId) return
    setApplying(true)
    setModelError('')
    try {
      // He's made with the chosen model; once he exists, it's saved on him and he goes on in the same conversation.
      if (tuca) {
        const channels = getState().conversations.filter((c) => c.kind === 'channel' && c.members.includes(tuca.id)).map((c) => c.id)
        await saveAgent({ ...tuca, modelId: value }, channels)
      }
      setConv((await ensureTuca(value)).conversationId)
    } catch (e) {
      setModelError(e instanceof Error ? e.message : String(e))
    } finally {
      setApplying(false)
    }
  }

  // A model from the list starts him right away; a name being typed waits for a pause.
  // A harness alone (no model yet) waits for the model.
  function pick(value: string): void {
    setModel(value)
    setModelError('')
    clearTimeout(typed.current)
    const m = modelInfo(value)
    if (!m?.id) return
    if (MODELS.some((x) => x.id === value)) return void start(value)
    typed.current = setTimeout(() => void start(value), 900)
  }

  const note = conv
    ? L('ui.onboarding.changingTheModelKeepsThe')
    : L('ui.onboarding.pickTheModelTucaUsesToTalk')
  const chip = <ModelChip value={model} onPick={pick} note={note} applying={applying} />

  return (
    <div className="onb-tc">
      <section className="onb-tc__main">
        <header className="onb-tc__head">
          <AgentAvatar agent={tuca ?? { name: 'Tuca', color: 'amber', kind: 'tuca' }} size={36} />
          <div className="grow">
            <h1 className="onb-tc__title">Tuca</h1>
            <p className="onb-tc__lede">{L('ui.onboarding.takesYourRequestsPassesThem')}</p>
          </div>
          {conv && tuca && <TucaLeavesMenu />}
          {conv && tuca && <TucaConversations current={conv} onPick={setConv} />}
          {conv && tuca && (
            <button
              className="btn btn--ghost btn--sm"
              disabled={!said || starting}
              onClick={() => void startOver()}
              title={L('ui.onboarding.startsAnotherConversation')}
            >
              <Icon name="plus" size={13} /> {L('ui.onboarding.newConversation')}
            </button>
          )}
        </header>
        <div className={`onb-tc__chat ${said ? '' : 'is-fresh'}`}>
          {conv && tuca ? (
            <UseDraft.Provider value={onUse}>
              <MessageList messages={messages} conversationId={conv} />
              {!said && (
                <div className="onb-tc__ideas" aria-label={L('ui.onboarding.ideasToStartWith')}>
                  {(building ? SUGGESTIONS() : REQUESTS()).map((s) => (
                    <button key={s.label} className="onb-tc__idea" onClick={() => sendMessage(conv, s.say)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
              <Composer conversationId={conv} members={[tuca]} tools={chip} placeholder={said ? L('ui.onboarding.replyOrWriteSomethingElse') : building ? L('ui.onboarding.eGIWantSomeoneToTriageThe') : L('ui.onboarding.eGINeedAShortNoticeToMyCustomers')} />
            </UseDraft.Provider>
          ) : (
            <div className="onb-tc__wait">
              <p className="muted">{error || L('ui.onboarding.callingTuca')}</p>
              {chip}
            </div>
          )}
        </div>
        <div className="onb-tc__foot">
          <span>
            {!building && L('ui.onboarding.tucaPassesItToWhoeverOnThe')}
            {applyNow ? L('ui.onboarding.whatTucaCreatesTakesEffect') : L('ui.onboarding.nothingIsCreatedWithoutYou')}
          </span>
          {modelError && <span className="hint hint--warn">{modelError}</span>}
          {building && (
            <button className="onb-tc__manual" onClick={onManual}>
              {L('ui.onboarding.idRatherBuildItMyself')}
            </button>
          )}
        </div>
      </section>
      <aside className="onb-tc__aside">
        {building || !tuca ? <ProposalSide message={newestDraft(messages)} model={model} onUse={onUse} onTeam={hasTeam ? onTeam : undefined} /> : <TeamSide conversationId={conv ?? ''} tucaId={tuca.id} onBuild={onBuild} />}
      </aside>
    </div>
  )
}

// Beside the chat: the proposal filling in. Before the Tuca proposes, its rows wait ("—") and the
// model is his own (a proposal that names none gets his). With a proposal, "Criar agente" makes it as
// proposed (and tries its first task); "Editar antes" sets its access and first task first.
function ProposalSide({ message, model, onUse, onTeam }: { message?: Message; model: string; onUse: (d: AgentDraft, messageId: string) => void; onTeam?: () => void }): ReactNode {
  const stage = tucaStage(message)
  const d = stage === 'talk' ? undefined : message?.run?.agentDraft
  const connectors = useStore((s) => s.connectors)
  const created = useStore((s) => (d?.agentId ? s.agents.find((a) => a.id === d.agentId) : undefined))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  useEffect(() => (setError(''), setMore(false)), [message?.id])
  // Its schedule, when he proposed a routine for it in the same reply.
  const routines = d && message ? proposalsOf(message.run).flatMap((p) => (p.kind === 'routine' && (p.needs?.some((n) => n.toLowerCase() === d.name.toLowerCase()) || (!!d.agentId && p.routine.agentId === d.agentId)) ? [p.routine] : [])) : []
  const access = d ? Object.entries(d.grants).map(([id, level]) => `${connectors.find((c) => c.id === id)?.name ?? L('ui.onboarding.connector')} (${level === 'read_write' ? L('ui.onboarding.readAndWrite') : L('ui.onboarding.read')})`) : []
  const does = d?.instructions.split('\n').find((l) => l.trim())?.trim() ?? ''

  async function create(): Promise<void> {
    if (!message || !d || busy) return
    setBusy(true)
    setError('')
    try {
      const { conversationId } = await createFromDraft(message.id)
      // As "Criar e testar" does: the first task goes out, and the screen shows it made.
      if (d.task) sendMessage(conversationId, d.task)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
    } finally {
      setBusy(false)
    }
  }

  // Made by itself when his reply ended: taken back, the card is a conversation again.
  async function undo(): Promise<void> {
    if (!message || busy) return
    setBusy(true)
    setError('')
    try {
      await undoProposal(message.id, undefined, true)
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
    } finally {
      setBusy(false)
    }
  }

  const rows: { label: string; value: ReactNode; quiet?: boolean; title?: string }[] = [
    { label: L('ui.onboarding.name'), value: d ? (d.role ? `${d.name} · ${d.role}` : d.name) : '—' },
    {
      label: L('ui.onboarding.whatItDoes'),
      value: d ? (
        <span className={`onb-tc__does ${more ? 'is-open' : ''}`} onClick={() => setMore(!more)} title={more ? undefined : L('ui.onboarding.showAll')}>
          {more ? d.instructions : does}
        </span>
      ) : (
        '—'
      )
    },
    { label: L('ui.onboarding.when'), value: d ? (routines.length ? routines.map((r) => describeRoutine(r)).join('; ') : L('ui.onboarding.whenYouAsk')) : '—' },
    { label: L('ui.onboarding.access2'), value: d ? [d.web ? L('ui.onboarding.web') : L('ui.onboarding.noWeb'), access.length ? access.join(', ') : L('ui.onboarding.noConnectors')].join(' · ') : '—' },
    {
      label: L('ui.onboarding.model'),
      value: d ? `${modelName(d.modelId)} · ${EFFORT()[d.effort]}` : model ? modelName(model) : '—',
      quiet: !d,
      title: d ? undefined : L('ui.onboarding.unlessTucaChoosesAnother')
    }
  ]

  return (
    <div className={`onb-tc__card is-${stage}`}>
      <div className="onb-tc__card-head" key={d ? `${message?.id}-${stage}` : 'empty'}>
        {d ? <AgentAvatar agent={created ?? { name: d.name, color: d.color, ...FELT_LOOK }} size={36} /> : <span className="onb-tc__ghost" aria-hidden />}
        <div className="grow">
          <strong>{created?.name ?? d?.name ?? L('ui.onboarding.proposal')}</strong>
          <span className="muted small">
            {stage === 'done' ? L('ui.onboarding.joinedTheTeam') : d ? L('ui.onboarding.tucasProposalReadyToCreate') : L('ui.onboarding.updatesAsYouTalkToTuca')}
          </span>
        </div>
      </div>
      <dl className="onb-tc__rows">
        {rows.map((r) => (
          <div key={r.label} title={r.title}>
            <dt>{r.label}</dt>
            <dd className={r.value === '—' ? 'is-empty' : r.quiet ? 'is-quiet' : ''}>{r.value}</dd>
          </div>
        ))}
      </dl>
      {error && <p className="note note--error">{error}</p>}
      {stage === 'done' ? (
        <div className="onb-tc__actions">
          {created && (
            <>
              {/* Made by itself as he proposed it: its first test waits for this click, as "Criar agente" would send it. */}
              {d?.auto && d.task ? (
                <button className="btn btn--primary onb-tc__go" onClick={() => void askAgent(created.id, d.task!).then((id) => navigate({ kind: 'conversation', id }), () => undefined)}>
                  {L('ui.onboarding.tryName', { name: created.name })}
                </button>
              ) : (
                <button className="btn btn--primary onb-tc__go" onClick={() => void openDm(created.id)}>
                  {L('ui.onboarding.openConversationWithName', { name: created.name })}
                </button>
              )}
              {d?.auto && d.task && <p className="hint">“{d.task}”</p>}
              <div className="onb-tc__more">
                <button className="link" onClick={() => navigate({ kind: 'agent', id: created.id })}>
                  {L('ui.onboarding.seeProfile')}
                </button>
                {d?.undo && Date.now() < d.undo.until && message && (
                  <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void undo()}>
                    {L('ui.onboarding.undo')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="onb-tc__actions">
          <button className="btn btn--primary onb-tc__go" disabled={!d || busy} onClick={() => void create()}>
            {busy ? L('ui.onboarding.creating') : L('ui.onboarding.createAgent')}
          </button>
          {d && message && (
            <>
              {d.task && <p className="hint">{L('ui.onboarding.onceCreatedItTriesAFirst', { task: d.task })}</p>}
              <div className="onb-tc__more">
                <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => onUse(d, message.id)} title={L('ui.onboarding.pickWhatItCanUseAndItsFirst')}>
                  {L('ui.onboarding.editFirst')}
                </button>
                <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => settleDraft(message.id)}>
                  {L('ui.onboarding.discard')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {onTeam && stage !== 'proposal' && (
        <button className="link onb-tc__back" onClick={onTeam}>
          {L('ui.onboarding.seeTheTeam')}
        </button>
      )}
    </div>
  )
}

function MakeAgent(p: {
  agent: Agent
  handle: string
  template: Template
  pick: (t: Template) => void
  patch: (a: Partial<Agent>) => void
  computer: Computer
  onBack: () => void
  onTuca?: () => void // the Tuca's conversation, to describe the agent to him instead
  onNext: () => void
}): ReactNode {
  const { agent, patch } = p
  // Color and face fold into one line until opened: the form fits the window without scrolling.
  const [looks, setLooks] = useState(false)
  const lookId = useId()
  const [color, face] = lookSummary(agent)
  return (
    <div className="onb__split">
      <section className="onb__main">
        <span className="onb__kicker">{L('ui.onboarding.newAgent')}</span>
        <h1>{L('ui.onboarding.whosGoingToWorkWithYou')}</h1>
        <p className="onb__lead">{L('ui.onboarding.startFromOneOfTheExamples')}</p>
        {p.onTuca && (
          <button type="button" className="link onb__to-tuca" onClick={p.onTuca}>
            <Icon name="bubble" size={14} /> {L('ui.onboarding.idRatherDescribeItToTuca')}
          </button>
        )}
        <div className="onb-templates">
          {TEMPLATES().map((t) => (
            <button key={t.id} className={`onb-template ${p.template.id === t.id ? 'is-active' : ''}`} onClick={() => p.pick(t)}>
              <span className={`onb-template__icon c-${t.color}`}>
                <Icon name={t.icon} size={15} />
              </span>
              <strong>{t.title}</strong>
              <span>{t.pitch}</span>
            </button>
          ))}
        </div>
        <div className="onb__row">
          <label className="onb__field">
            <span>{L('ui.onboarding.name')}</span>
            <input value={agent.name} placeholder={L('ui.onboarding.eGIris')} onChange={(e) => patch({ name: e.target.value })} />
          </label>
          <label className="onb__field">
            <span>{L('ui.onboarding.role')}</span>
            <input value={agent.role} placeholder={L('ui.onboarding.eGResearch')} onChange={(e) => patch({ role: e.target.value })} />
          </label>
        </div>
        <div className={`onb-look ${looks ? 'is-open' : ''}`}>
          <button type="button" className="onb-look__head" aria-expanded={looks} aria-controls={lookId} onClick={() => setLooks(!looks)}>
            <AgentAvatar agent={{ ...agent, name: agent.name.trim() || '?' }} size={28} still />
            <strong>{L('ui.onboarding.look')}</strong>
            <span className="onb-look__sum">
              · {color.toLocaleLowerCase()} · {face}
            </span>
            <Icon name="chevron" size={14} />
          </button>
          {looks && (
            <div className="onb-look__body" id={lookId}>
              <span className="field__label">{L('ui.onboarding.color')}</span>
              <ColorPicker agent={agent} patch={patch} />
              <span className="field__label">{L('ui.onboarding.face')}</span>
              <LookPicker agent={agent} patch={patch} tile />
            </div>
          )}
        </div>
        <div className="onb__field onb__field--model">
          <span>{L('ui.onboarding.model')}</span>
          <ModelPicker value={agent.modelId} onChange={(modelId) => patch({ modelId })} />
        </div>
        <label className="onb__field">
          <span>{L('ui.onboarding.whatTheAgentDoes', { name: agent.name.trim(), hasName: !!agent.name.trim() })}</span>
          <textarea rows={3} value={agent.instructions} placeholder={L('ui.onboarding.writeItAsYoudExplainItTo')} onChange={(e) => patch({ instructions: e.target.value })} />
          {instructionLengthNote(agent.instructions.length) && <p className="hint hint--warn">{instructionLengthNote(agent.instructions.length)}</p>}
        </label>
        <Nav pinned onBack={p.onBack} onNext={p.onNext} disabled={!agent.name.trim() || !usable(modelInfo(agent.modelId))} />
      </section>
      <aside className="onb__aside">
        <AgentCard agent={agent} handle={p.handle} computer={p.computer} />
      </aside>
    </div>
  )
}

// The builder's form, from what the agent will do: one question, then the agent as the Tucano drafted it from
// the answer (who, model, what it studies), every piece the person's to change, and "adjust it all" for who
// wants the whole form. An agent that studies writes its own instructions at the end, for the person to
// approve (src/core/specialty.ts), so there's no field for them unless the person would rather write them.
function MakeAgentByJob(p: {
  agent: Agent
  handle: string
  template: Template
  pick: (t: Template) => void
  patch: (a: Partial<Agent>) => void
  computer: Computer
  setComputer: (c: Computer) => void
  spec: SpecialtyChoice | null
  setSpec: (c: SpecialtyChoice | null) => void
  job: string
  setJob: (s: string) => void
  drafted: string | null
  setDrafted: (s: string | null) => void
  onBack: () => void
  onTuca?: () => void
  onNext: () => void
}): ReactNode {
  const { agent, patch, spec } = p
  const [busy, setBusy] = useState(false)
  const name = agent.name.trim() || L('ui.onboarding.it')
  const examples = TEMPLATES().filter((t) => t.id !== 'zero')
  const zero = TEMPLATES().find((t) => t.id === 'zero')!
  const job = p.job.trim()
  const model = modelInfo(agent.modelId)

  const draft = async (): Promise<void> => {
    if (!job || busy) return
    setBusy(true)
    try {
      const d = await call('draftAgentFromJob', { job })
      // An example keeps its own name and role; anything else gets the ones drafted for it.
      const example = examples.find((t) => t.instructions.trim() === job)
      if (example) p.pick(example)
      else p.pick(zero)
      patch({ ...(example ? {} : { name: d.name, role: d.role }), instructions: job })
      p.setSpec({ area: d.area, topics: d.topics, sources: [], files: p.spec?.files ?? [] })
      p.setDrafted(job)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  // 1 · the question
  if (p.drafted === null)
    return (
      <div className="onb__split">
        <section className="onb__main">
          <span className="onb__kicker">{L('ui.onboarding.newAgent')}</span>
          <h1 className="onb-job__h1">{L('ui.onboarding.whatWillItDo')}</h1>
          <p className="onb__lead">{L('ui.onboarding.sayItInYourWords')}</p>
          <textarea
            className="onb-job__field"
            rows={4}
            autoFocus
            value={p.job}
            aria-label={L('ui.onboarding.whatWillItDo')}
            placeholder={L('ui.onboarding.jobPlaceholder')}
            onChange={(e) => p.setJob(e.target.value)}
            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && void draft()}
          />
          <div className="onb-job__examples">
            <span>{L('ui.onboarding.orStartFromOne')}</span>
            <div>
              {examples.map((t) => (
                <button key={t.id} type="button" className={`onb-job__ex ${job === t.instructions.trim() ? 'is-active' : ''}`} onClick={() => p.setJob(t.instructions)}>
                  {t.title}
                </button>
              ))}
            </div>
          </div>
          {p.onTuca && (
            <button type="button" className="link onb__to-tuca" onClick={p.onTuca}>
              <Icon name="bubble" size={14} /> {L('ui.onboarding.idRatherDescribeItToTuca')}
            </button>
          )}
          <Nav pinned onBack={p.onBack} onNext={() => void draft()} next={busy ? L('ui.onboarding.assembling') : undefined} disabled={!job || busy} />
        </section>
        <aside className="onb__aside">
          <div className={`onb-job__empty ${busy ? 'is-busy' : ''}`}>
            <span className="onb-job__ghost" aria-hidden />
            <strong>{busy ? L('ui.onboarding.assemblingTheAgent') : L('ui.onboarding.yourAgentShowsHere')}</strong>
            <span>{L('ui.onboarding.tucanoProposesItAll')}</span>
          </div>
        </aside>
      </div>
    )

  const ok = !!agent.name.trim() && !!usable(model) && (!spec || !!spec.area.trim())
  // 2 · the agent as drafted: who it is, on its card, each piece changed right there; what it studies, here.
  return (
    <div className="onb__split">
      <section className="onb__main">
        <span className="onb__kicker">{L('ui.onboarding.newAgent')}</span>
        <h1>{L('ui.onboarding.whatWillItDo')}</h1>
        <textarea className="onb-job__field onb-job__field--small" rows={2} value={p.job} aria-label={L('ui.onboarding.whatWillItDo')} onChange={(e) => p.setJob(e.target.value)} />
        {job && job !== p.drafted && (
          <button type="button" className="btn btn--sm onb-job__again" disabled={busy} onClick={() => void draft()}>
            {busy ? L('ui.onboarding.assembling') : L('ui.onboarding.assembleAgain')}
          </button>
        )}
        <div className="onb-study">
          <div className="onb-study__head">
            <div>
              <strong>{L('ui.onboarding.beforeStartingNameStudies', { name })}</strong>
              <p>{spec ? L('ui.onboarding.oneTopicAtATime') : L('ui.onboarding.offItStartsWithTheInstructions', { name })}</p>
            </div>
            <Toggle label={L('ui.specialty.specializeBeforeStarting')} on={!!spec} onChange={(v) => p.setSpec(v ? emptyChoice(agent.role) : null)} />
          </div>
          {spec ? (
            <SpecialtyTopics value={spec} onChange={p.setSpec} />
          ) : (
            <div className="onb-study__write">
              <textarea rows={4} value={agent.instructions} aria-label={L('ui.onboarding.whatTheAgentDoes', { name: agent.name.trim(), hasName: !!agent.name.trim() })} placeholder={L('ui.onboarding.writeItAsYoudExplainItTo')} onChange={(e) => patch({ instructions: e.target.value })} />
              {instructionLengthNote(agent.instructions.length) && <p className="hint hint--warn">{instructionLengthNote(agent.instructions.length)}</p>}
            </div>
          )}
          {spec && (
            <div className="onb-study__foot">
              <span>{L('ui.onboarding.nameWritesItsOwn', { name })}</span>
              <button type="button" className="link" onClick={() => p.setSpec(null)}>
                {L('ui.onboarding.idRatherWriteThem')}
              </button>
            </div>
          )}
        </div>
        <Nav pinned onBack={() => p.setDrafted(null)} onNext={p.onNext} disabled={!ok} />
      </section>
      <aside className="onb__aside">
        <EditableAgentCard agent={agent} handle={p.handle} patch={patch} computer={p.computer} setComputer={p.setComputer} says={spec ? L('ui.onboarding.illStudyFirst') : undefined} />
        <p className="onb-card__tip">{L('ui.onboarding.clickToChange')}</p>
      </aside>
    </div>
  )
}

// The agent's card, each piece changed where it is: the face opens its look, the name and the role are typed
// in place, the model opens its list, and what it can use turns on and off at a click.
function EditableAgentCard({ agent, handle, patch, computer, setComputer, says }: { agent: Agent; handle: string; patch: (a: Partial<Agent>) => void; computer: Computer; setComputer: (c: Computer) => void; says?: string }): ReactNode {
  const isolated = useStore((s) => s.isolatedComputers)
  const model = modelInfo(agent.modelId)
  const name = agent.name.trim() || L('ui.onboarding.yourAgent')
  const first = agent.instructions.trim().split(/(?<=\.)\s/)[0]
  return (
    <div className="onb-card onb-card--edit">
      <Popover label={<AgentAvatar agent={{ ...agent, name }} size={64} />} title={L('ui.onboarding.look')} className="onb-card__face" panelClass="look-pop onb-card__pop onb-card__pop--look">
        {() => (
          <>
            <span className="field__label">{L('ui.onboarding.color')}</span>
            <ColorPicker agent={agent} patch={patch} />
            <span className="field__label">{L('ui.onboarding.face')}</span>
            <LookPicker agent={agent} patch={patch} />
          </>
        )}
      </Popover>
      <input className="onb-card__name" value={agent.name} aria-label={L('ui.onboarding.name')} placeholder={L('ui.onboarding.name')} onChange={(e) => patch({ name: e.target.value })} />
      <span className="onb-card__sub muted">
        @{handle} ·
        <input className="onb-card__role" value={agent.role} aria-label={L('ui.onboarding.role')} placeholder={L('ui.onboarding.role')} onChange={(e) => patch({ role: e.target.value })} />
      </span>
      <Popover
        label={
          <>
            {model ? `${ENGINES[model.engine].label} · ${model.label}` : L('ui.onboarding.model')} <Icon name="caret" size={11} />
          </>
        }
        title={L('ui.onboarding.model')}
        className="onb-card__model onb-card__model--pick"
        panelClass="onb-card__pop onb-card__pop--model"
      >
        {() => <ModelPicker value={agent.modelId} onChange={(modelId) => patch({ modelId })} />}
      </Popover>
      <div className="onb-card__powers">
        <button type="button" className={`onb-power onb-power--pick ${agent.web !== false ? 'is-on' : ''}`} aria-pressed={agent.web !== false} onClick={() => patch({ web: agent.web === false })}>
          <Icon name="globe" size={12} /> Web
        </button>
        <Popover
          label={
            <>
              <Icon name={computer === 'mac' ? 'laptop' : 'terminal'} size={12} /> {computer === 'mac' ? L('ui.onboarding.yourComputer') : L('ui.onboarding.computer')}
            </>
          }
          title={L('ui.onboarding.computer')}
          className={`onb-power onb-power--pick ${computer !== 'none' ? 'is-on' : ''}`}
          panelClass="onb-card__pop onb-card__pop--computer"
        >
          {() => (
            <>
              <div className="segmented segmented--wide">
                {(
                  [
                    ['none', L('ui.onboarding.none')],
                    ['linux', L('ui.onboarding.isolatedLinux')],
                    ['mac', L('ui.onboarding.thisComputer')]
                  ] as const
                )
                  .filter(([k]) => k !== 'linux' || isolated)
                  .map(([k, label]) => (
                    <button key={k} type="button" className={computer === k ? 'is-active' : ''} onClick={() => setComputer(k)}>
                      {label}
                    </button>
                  ))}
              </div>
              {computer === 'none' && <p className="hint">{L('ui.onboarding.justChatWebAndBrowserYou')}</p>}
              {computer === 'linux' && <p className="hint">{L('ui.onboarding.computerOfItsOwnApartFrom')}</p>}
              {computer === 'mac' && (
                <p className="hint hint--warn">
                  <Icon name="lock" size={13} /> {L('ui.onboarding.agentRunsCommandsOnYourComputer', { name: agent.name.trim(), hasName: !!agent.name.trim() })}
                </p>
              )}
            </>
          )}
        </Popover>
        <button type="button" className={`onb-power onb-power--pick ${agent.browser ? 'is-on' : ''}`} aria-pressed={!!agent.browser} onClick={() => patch({ browser: !agent.browser })}>
          <Icon name="pointer" size={12} /> {L('ui.onboarding.browser')}
        </button>
      </div>
      <div className="onb-card__bubble">
        <AgentAvatar agent={{ ...agent, name }} size={22} />
        <p>
          {L('ui.onboarding.hiImYourAgent', { hasName: !!agent.name.trim(), name: agent.name.trim() })}
          {says ? ` ${says}` : first ? ` ${first}` : L('ui.onboarding.tellMeWhatIDoAndIllGetStarted')}
        </p>
      </div>
    </div>
  )
}

// `says`: what its bubble says after the hello, instead of the first line of its instructions.
function AgentCard({ agent, handle, computer, says }: { agent: Agent; handle: string; computer: Computer; says?: string }): ReactNode {
  const model = modelInfo(agent.modelId)
  const name = agent.name.trim() || L('ui.onboarding.yourAgent')
  const first = agent.instructions.trim().split(/(?<=\.)\s/)[0]
  return (
    <div className="onb-card">
      <AgentAvatar agent={{ ...agent, name }} size={64} />
      <h2>{name}</h2>
      <span className="muted">
        @{handle}
        {agent.role.trim() ? ` · ${agent.role.trim()}` : ''}
      </span>
      {model && (
        <span className="onb-card__model">
          {ENGINES[model.engine].label} · {model.label}
        </span>
      )}
      <div className="onb-card__powers">
        <Power on={agent.web !== false} icon="globe" label="Web" />
        <Power on={computer !== 'none'} icon={computer === 'mac' ? 'laptop' : 'terminal'} label={computer === 'mac' ? L('ui.onboarding.yourComputer') : L('ui.onboarding.computer')} />
        <Power on={!!agent.browser} icon="pointer" label={L('ui.onboarding.browser')} />
      </div>
      <div className="onb-card__bubble">
        <AgentAvatar agent={{ ...agent, name }} size={22} />
        <p>
          {L('ui.onboarding.hiImYourAgent', { hasName: !!agent.name.trim(), name: agent.name.trim() })}{says ? ` ${says}` : first ? ` ${first}` : L('ui.onboarding.tellMeWhatIDoAndIllGetStarted')}
        </p>
      </div>
    </div>
  )
}

function Power({ on, icon, label }: { on: boolean; icon: IconName; label: string }): ReactNode {
  return (
    <span className={`onb-power ${on ? 'is-on' : ''}`}>
      <Icon name={icon} size={12} /> {label}
    </span>
  )
}

// ---------- 5. powers ----------

function Powers(p: {
  agent: Agent
  handle: string
  patch: (a: Partial<Agent>) => void
  computer: Computer
  setComputer: (c: Computer) => void
  grants: Record<string, GrantLevel>
  setGrants: (g: Record<string, GrantLevel>) => void
  onBack: () => void
  onNext: () => void
  create?: string // this step makes the agent (one that studies first): its button's words
  busy?: boolean
  error?: string
}): ReactNode {
  const { agent, patch, computer } = p
  const name = agent.name.trim() || L('ui.onboarding.it')
  const connectors = useStore((s) => s.connectors)
  const isolated = useStore((s) => s.isolatedComputers)
  const settingsLevel = useStore((s) => s.settings.autonomy)
  const settings = useStore((s) => s.settings)
  return (
    <div className="onb__split">
      <section className="onb__main">
        <span className="onb__kicker">{L('ui.onboarding.newAgentWhatNameCanUse', { name })}</span>
        <h1>{L('ui.onboarding.giveToolsNotKeys')}</h1>
        <p className="onb__lead">{L('ui.onboarding.turnOnOnlyWhatTheRoleNeeds')}</p>
        <div className="onb-powers">
          <div className="onb-power-row">
            <span className="onb-power-row__icon">
              <Icon name="globe" size={18} />
            </span>
            <div>
              <strong>{L('ui.onboarding.webSearch')}</strong>
              <p>{L('ui.onboarding.searchesAndReadsPagesToAnswer')}</p>
            </div>
            <Toggle on={agent.web !== false} onChange={(v) => patch({ web: v })} />
          </div>
          <div className="onb-power-row">
            <span className="onb-power-row__icon">
              <Icon name="pointer" size={18} />
            </span>
            <div>
              <strong>{L('ui.onboarding.itsOwnBrowser')}</strong>
              <p>{L('ui.onboarding.chromeOfItsOwnOpensSites')}</p>
            </div>
            <Toggle on={!!agent.browser} onChange={(v) => patch({ browser: v })} />
          </div>
          <div className="onb-power-row onb-power-row--stack">
            <span className="onb-power-row__icon">
              <Icon name="terminal" size={18} />
            </span>
            <div>
              <strong>{L('ui.onboarding.computer')}</strong>
              <p>{L('ui.onboarding.whereItRunsCommandsCreates')}</p>
              <div className="segmented segmented--wide">
                {(
                  [
                    ['none', L('ui.onboarding.none')],
                    ['linux', L('ui.onboarding.isolatedLinux')],
                    ['mac', L('ui.onboarding.thisComputer')]
                  ] as const
                )
                  .filter(([k]) => k !== 'linux' || isolated)
                  .map(([k, label]) => (
                  <button key={k} className={computer === k ? 'is-active' : ''} onClick={() => p.setComputer(k)}>
                    {label}
                  </button>
                ))}
              </div>
              {computer === 'none' && <p className="hint">{L('ui.onboarding.justChatWebAndBrowserYou')}</p>}
              {computer === 'linux' && <p className="hint">{L('ui.onboarding.computerOfItsOwnApartFrom')}</p>}
              {computer === 'mac' && (
                <p className="hint hint--warn">
                  <Icon name="lock" size={13} /> {L('ui.onboarding.agentRunsCommandsOnYourComputer', { name: agent.name.trim(), hasName: !!agent.name.trim() })}
                </p>
              )}
            </div>
          </div>
        </div>
        {connectors.length > 0 && (
          <div className="onb-powers onb-powers--tools">
            {connectors.map((c) => {
              const level = p.grants[c.id] ?? 'read' // reading is safe to start with
              return (
                <div key={c.id} className="onb-power-row">
                  <span className="onb-power-row__icon onb-power-row__icon--tile">
                    <ConnectorTile c={c} size={22} />
                  </span>
                  <div>
                    <strong>{c.name}</strong>
                    <p>{c.tools.length ? L('ui.onboarding.toolscountTools', { toolsCount: c.tools.length }) : L('ui.onboarding.connecting')}</p>
                  </div>
                  <div className="segmented">
                    {(
                      [
                        ['none', L('ui.onboarding.noAccess')],
                        ['read', L('ui.onboarding.read2')],
                        ['read_write', L('ui.onboarding.readAndWrite2')]
                      ] as const
                    ).map(([v, label]) => (
                      <button key={v} className={level === v ? 'is-active' : ''} onClick={() => p.setGrants({ ...p.grants, [c.id]: v })}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <AutonomyPick compact name={agent.name.trim() || L('ui.onboarding.agent2')} value={autonomyChosen(agent.autonomy, settingsLevel)} guard={guardOf(agent, settings)} onPick={(level) => patch({ autonomy: storedAutonomy(level, settingsLevel) })} />
        {p.error && (
          <p className="note note--error" role="alert">
            {p.error}
          </p>
        )}
        <Nav onBack={p.onBack} onNext={p.onNext} {...(p.create ? { next: p.create, disabled: !!p.busy } : {})} />
      </section>
      <aside className="onb__aside">
        <AgentCard agent={agent} handle={p.handle} computer={computer} />
      </aside>
    </div>
  )
}

// ---------- 6. the first task ----------

function FirstTask(p: {
  agent: Agent
  handle: string
  computer: Computer
  manual: boolean // from the introduction: #geral, with the message waiting there
  tasks: string[]
  task: string
  setTask: (t: string) => void
  busy: boolean
  error?: string
  onBack: () => void
  onFinish: () => void
}): ReactNode {
  const name = p.agent.name.trim()
  return (
    <div className="onb__split">
      <section className="onb__main">
        <span className="onb__kicker">{L('ui.onboarding.newAgentHandsOn')}</span>
        <h1>{L('ui.onboarding.whatDoesNameDoFirst', { name })}</h1>
        <p className="onb__lead">
          {p.manual
            ? L('ui.onboarding.illBringNameIntoGeneralAnd', { name })
            : L('ui.onboarding.illOpenAConversationWith', { name })}
        </p>
        <div className="onb-tasks">
          {p.tasks.map((t) => (
            <button key={t} className={`onb-task ${p.task === t ? 'is-active' : ''}`} onClick={() => p.setTask(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="onb-composer">
          <span className="onb-composer__at">@{p.handle}</span>
          <textarea rows={3} value={p.task} onChange={(e) => p.setTask(e.target.value)} />
        </div>
        {p.error && (
          <p className="note note--error" role="alert">
            {p.error}
          </p>
        )}
        <Nav
          onBack={p.onBack}
          onNext={p.onFinish}
          disabled={!p.task.trim() || p.busy}
          next={
            <>
              {p.manual ? L('ui.onboarding.bringNameToTheTeam', { name }) : <><Icon name="send" size={14} /> {L('ui.onboarding.createNameAndSend', { name })}</>}
            </>
          }
        />
      </section>
      <aside className="onb__aside">
        <AgentCard agent={p.agent} handle={p.handle} computer={p.computer} />
      </aside>
    </div>
  )
}
