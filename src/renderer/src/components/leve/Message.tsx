// A conversation's parts as Leve draws them (the prototype's "Um pedido ao Tuca" and "Pedido
// demorado"): someone at work is a card of what they did and what they're doing now; the work the
// Tuca handed on is one card of who does what, with how they did it folded at its foot; what got
// arranged on the way is a list with Desfazer; an approval waiting is a card with its two buttons.
// No step counts, times, models or tokens on the reply itself.
// With more people here, whose account each thing ran on shows where it matters: a step on the person's own
// account says so, an ok on it is theirs alone, a request to link it has its own card (leve/Connect.tsx), and work
// a colleague carried on in someone's private conversation is one line in the group, with a way in only for them.
// The same for the colleague's browser, which each person has their own of: a step and an ok there say so.
import { useState, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import { answerLabel, isAnswered, questionsOf } from '../../../../shared/questions'
import { proposalsOf, type Agent, type Approval, type DelegationRef, type Message, type Step } from '../../../../shared/types'
import { AnswersSummary } from '../Decisions'
import { DelegationActions } from '../DelegationActions'
import { message as errorText } from '../Invite'
import { describeRoutine } from '../Routines'
import { asksAccount, asksKey, leveService, leveWhat, noWayBack, ownService, verbOf } from './what'
import { agentById, browserProfiles, canDecide, decideApproval, forgetMemory, isPersonal, navigate, personName, removeRoutine, repliesOf, sharesConnectors, stopRun, teamMode, undoProposal, useStore, type State } from '../../store'
import { membersPhrase } from '../../members-change'
import { LeveConnect } from './Connect'
import { firstName } from './team/bits'
import { keeperOf } from './team/home-data'
import { AgentAvatar, Icon } from '../ui'
import { clock, firstLine } from './leve-data'
import { toolName } from '../../../../shared/tool-aliases'

const shown = (steps: Step[]): Step[] => steps.filter((s) => s.kind !== 'steer' && s.label.trim())

// Every tool of the colleague's own browser is named browser_… (BROWSER_TOOL_NAMES, src/core/browser.ts).
const BROWSER_TOOL = 'browser_'

// Whose account a step ran on, when people share this Tucano: "Seu Google" on the reader's own, "da empresa" on a
// service of the company's. The step names its service first ("Gmail · search_messages"); anything else says nothing.
// A step of the colleague's browser carries no account of a service: it ran in the browser that person has there.
function stepAccount(s: State, step: Step): string | undefined {
  if (step.account && step.tool && toolName(step.tool).startsWith(BROWSER_TOOL)) {
    if (!browserProfiles(s)) return undefined
    return step.account === s.you ? L('ui.leve.message.inYourBrowser') : L('ui.leve.message.inFirstnameSBrowser', { firstName: firstName(personName(s, step.account)) })
  }
  if (!sharesConnectors(s)) return undefined
  const service = step.tool ? step.detail?.split(' · ')[0]?.trim() : undefined
  if (step.account) {
    if (step.account !== s.you) return L('ui.leve.message.firstnameSAccount', { firstName: firstName(personName(s, step.account)) })
    return service ? capital(ownService(leveService(service), 'your')) : L('ui.leve.message.yourAccount')
  }
  const c = service ? s.connectors.find((x) => x.name === service) : undefined
  return c && !isPersonal(c) ? L('ui.leve.message.leveserviceTheCompanys', { leveService: leveService(c.name) }) : undefined
}

function StepLine({ step, color }: { step: Step; color?: string }): ReactNode {
  const now = step.status === 'running'
  const account = useStore((s) => stepAccount(s, step))
  return (
    <li className={`lvw__step is-${step.status}`}>
      <span className="lvw__mark" aria-hidden>
        {now ? <span className="lvw__pulse" style={color ? { background: color } : undefined} /> : <Icon name={step.status === 'error' ? 'x' : 'check'} size={12} />}
      </span>
      <span className="lvw__label">{now ? L('ui.leve.message.nowLower', { lower: lower(step.label) }) : step.label}</span>
      {account && <span className="lv-tag lvw__account">{account}</span>}
    </li>
  )
}
const lower = (t: string): string => t.charAt(0).toLocaleLowerCase(locale()) + t.slice(1)

// The newest reply of `who` working on a request handed to them: where its steps are.
const workOf = (s: State, at: DelegationRef): Message | undefined => repliesOf(s, at.conversationId, at.threadId ?? at.rootId).findLast((m) => m.author.kind === 'agent' && m.author.id === at.to && !!m.run)

// Someone at work on this reply: what they did, what they're on now, and Parar.
// own: the card sits under the worker's own face, so it doesn't repeat it.
export function LeveWork({ message, agent, own = false }: { message: Message; agent?: Agent; own?: boolean }): ReactNode {
  const run = message.run!
  const steps = shown(run.steps).slice(-6)
  const running = steps.some((s) => s.status === 'running')
  const name = agent?.name ?? L('ui.leve.message.someoneOnTheTeam')
  return (
    <section className="lvw" aria-label={L('ui.leve.message.whatNameIsDoing', { name })}>
      <div className="lvw__head">
        {agent && !own && <AgentAvatar agent={agent} size={32} still />}
        <span className="lvw__who">
          <strong>{L('ui.leve.message.nameIsWorking', { name })}</strong>
          <span>{L('ui.leve.message.sinceClock', { clock: clock(run.startedAt ?? message.at) })}</span>
        </span>
      </div>
      <ul className="lvw__steps">
        {steps.map((s, i) => (
          <StepLine key={i} step={s} color={agentColor(agent)} />
        ))}
        {!running && <StepLine step={{ label: steps.length ? L('ui.leve.message.thinkingOfTheNextStep') : L('ui.leve.message.readingTheRequest'), status: 'running' } as Step} color={agentColor(agent)} />}
      </ul>
      <div className="lvw__actions">
        <span className="grow" />
        <button className="lv-btn lv-btn--quiet" onClick={() => stopRun(message.id)}>
          {L('ui.leve.message.stop')}
        </button>
      </div>
    </section>
  )
}
const agentColor = (agent: Agent | undefined): string | undefined => (agent ? (agent.customColor ?? `var(--c-${agent.color})`) : undefined)

// The Tuca thinking before he answers or hands it on: one quiet line, not a card.
export function LeveThinking(): ReactNode {
  return (
    <p className="lvm__thinking">
      <span className="lvw__pulse" aria-hidden />
      {L('ui.leve.message.thinking')}
    </p>
  )
}

// What the Tuca handed on: one row per colleague and how it stands; while one works, their card.
export function LeveHanded({ refs }: { refs: DelegationRef[] }): ReactNode {
  const open = refs.filter((at) => !at.private)
  return (
    <>
      {open.length > 0 && <HandedRows refs={open} />}
      {refs
        .filter((at) => at.private)
        .map((at) => (
          <LevePrivate key={at.id} at={at} />
        ))}
    </>
  )
}

// A colleague carrying on, by itself, in its private conversation with whoever asked, for what needs that person's
// own account (prototype "No grupo, só as contas da empresa"): the group reads who works for whom and how it
// stands, and nothing of what is said there. Only whoever asked, who reads that conversation, gets the way in.
function LevePrivate({ at }: { at: DelegationRef }): ReactNode {
  const agent = useStore((s) => agentById(s, at.to))
  const person = useStore((s) => (at.person ? firstName(personName(s, at.person)) : L('ui.leve.message.whoeverAsked')))
  const d = useStore((s) => s.delegations.find((x) => x.id === at.id))
  // That conversation is among mine only when it is mine.
  const mine = useStore((s) => s.conversations.some((c) => c.id === at.conversationId))
  const who = agent?.name ?? L('ui.leve.message.colleague')
  // What it waits on from me there (an ok, an answer): said here too, where I asked.
  const waiting = useStore((s) => mine && d?.state === 'open' && (!!d.asking || (!!d.approval && s.approvals.some((a) => a.id === d.approval && a.state === 'pending'))))
  const state = waiting ? { tone: 'is-wait', text: L('ui.leve.message.waitingForYou') } : !d || d.state === 'open' ? { tone: '', text: L('ui.leve.message.working') } : d.state === 'done' ? { tone: 'is-done', text: L('ui.leve.message.done') } : { tone: 'is-bad', text: d.state === 'cancelled' ? L('ui.leve.message.cancelled') : L('ui.leve.message.didntFinish') }
  return (
    <div className="lvh lvh--private" data-handoff={at.id}>
      <div className="lvh__row">
        {agent && <AgentAvatar agent={agent} size={30} still />}
        <span className="lvh__what">
          <strong>
            {who} → {person}
          </strong>
          <span className={`lvh__state ${state.tone}`}>
            {' · '}
            {state.text}
          </span>
          <span className="lvh__where">
            {mine
              ? L('ui.leve.message.inYourPrivateConversation', { who })
              : L('ui.leve.message.inPersonSPrivateConversation', { person, who })}
          </span>
        </span>
        {mine && (
          <button className="lv-btn lv-btn--small" onClick={() => navigate({ kind: 'conversation', id: at.conversationId, message: at.threadId ?? at.rootId })}>
            {L('ui.leve.message.open')}
          </button>
        )}
      </div>
      <DelegationActions delegation={d} />
    </div>
  )
}

function HandedRows({ refs }: { refs: DelegationRef[] }): ReactNode {
  const rows = useStore((s) =>
    refs.flatMap((at) => {
      const d = s.delegations.find((x) => x.id === at.id)
      const agent = agentById(s, at.to)
      if (!d || !agent) return []
      const work = workOf(s, at)
      const approval = d.state === 'open' && d.approval ? s.approvals.find((a) => a.id === d.approval && a.state === 'pending') : undefined
      // A question of theirs still waiting: its message, so it's answered here, where it was asked from.
      const asking = d.state === 'open' && d.asking ? (s.messages[d.conversationId] ?? []).find((m) => m.id === d.asking && m.run?.status === 'waiting_input') : undefined
      return [{ at, d, agent, work, approval, asking }]
    })
  )
  const [open, setOpen] = useState(false)
  if (!rows.length) return null
  const working = rows.filter((r) => r.d.state === 'open' && !r.approval && !r.d.asking && r.work?.run?.status === 'working')
  const steps = rows.reduce((n, r) => n + shown(r.work?.run?.steps ?? []).length, 0)
  return (
    <>
      {working.map((r) => (
        <div key={r.at.id}>
          <LeveWork message={r.work!} agent={r.agent} />
          <DelegationActions delegation={r.d} />
        </div>
      ))}
      {rows.length > working.length && (
        <div className="lvh">
          {rows
            .filter((r) => !working.includes(r))
            .map(({ at, d, agent, approval }) => (
              <div key={at.id} className="lvh__row">
                <AgentAvatar agent={agent} size={30} still />
                <span className="lvh__what">
                  <strong>{agent.name}</strong> <span>{firstLine(d.text, 110)}</span>
                </span>
                {d.state === 'done' ? (
                  <span className="lvh__state is-done">
                    <Icon name="check" size={14} /> {L('ui.leve.message.done')}
                  </span>
                ) : approval ? (
                  <button className="lv-link lvh__state" onClick={() => navigate({ kind: 'decide', id: approval.id })}>
                    {L('ui.leve.message.waitingForYou')}
                  </button>
                ) : d.asking ? (
                  <button className="lv-link lvh__state" onClick={() => navigate({ kind: 'conversation', id: at.conversationId, message: d.asking })}>
                    {L('ui.leve.message.hasAQuestion')}
                  </button>
                ) : d.state === 'open' ? (
                  <span className="lvh__state">{L('ui.leve.message.queued')}</span>
                ) : (
                  <span className="lvh__state is-bad">{d.state === 'cancelled' ? L('ui.leve.message.cancelled') : L('ui.leve.message.didntFinish')}</span>
                )}
                <DelegationActions delegation={d} />
              </div>
            ))}
          {steps > 0 && (
            <button className="lvh__how" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span className={`lvh__chev ${open ? 'is-open' : ''}`}>
                <Icon name="chevron" size={13} />
              </span>
              {rows.length === 1 ? L('ui.leve.message.seeHowNameDidItStepsSteps', { name: rows[0]!.agent.name, steps }) : L('ui.leve.message.seeHowTheyDidItStepsSteps', { steps })}
            </button>
          )}
          {open && (
            <div className="lvh__steps">
              {rows.map((r) =>
                shown(r.work?.run?.steps ?? []).length ? (
                  <div key={r.at.id}>
                    {rows.length > 1 && <p className="lvh__steps-who">{r.agent.name}</p>}
                    <ul className="lvw__steps">
                      {shown(r.work!.run!.steps).map((s, i) => (
                        <StepLine key={i} step={s} />
                      ))}
                    </ul>
                  </div>
                ) : null
              )}
            </div>
          )}
        </div>
      )}
      {/* What a colleague waits on from me shows here, in the conversation I'm in, not only on Início. */}
      {rows.map((r) =>
        r.approval ? <LeveApproval key={`a${r.at.id}`} approval={r.approval} agent={r.agent} /> : r.asking ? <AnswersSummary key={`q${r.at.id}`} message={r.asking} /> : null
      )}
    </>
  )
}

// What got arranged on the way (a routine scheduled, something noted, a change the Tuca applied):
// a line each, with Desfazer while it can still be undone.
export function LeveArranged({ message }: { message: Message }): ReactNode {
  const run = message.run!
  const routines = useStore((s) => (run.routineIds ?? []).flatMap((id) => s.routines.filter((r) => r.id === id)))
  const memories = useStore((s) => (run.memoryIds ?? []).flatMap((id) => s.memories.filter((m) => m.id === id && m.state === 'active')))
  const agents = useStore((s) => s.agents)
  const conversations = useStore((s) => s.conversations)
  // Leve calls a channel by what was typed, without the "#".
  const channelLabel = (c: { channelId: string; name: string }): string => {
    const now = conversations.find((x) => x.id === c.channelId)
    return now ? (now.label ?? now.name) : c.name
  }
  const applied = proposalsOf(run)
    .map((p, index) => ({ p, index }))
    .filter(({ p }) => p.state === 'applied')
  const nameOf = (id?: string): string => agents.find((a) => a.id === id)?.name ?? L('ui.leve.message.someoneOnTheTeam2')
  const items: ArrangedItem[] = [
    ...applied.map(({ p, index }) => ({
      key: `p${index}`,
      icon: p.kind === 'routine' || p.kind === 'routines' ? ('clock' as const) : p.kind === 'team' || p.kind === 'archive' || p.kind === 'members' ? ('users' as const) : ('user' as const),
      text:
        p.kind === 'routine'
          ? L('ui.leve.message.capitalNameofDoesFirstline', { capital: capital(describeRoutine(p.routine)), nameOf: nameOf(p.routine.agentId), firstLine: firstLine(p.routine.prompt, 80) })
          : p.kind === 'agent'
            ? L('ui.leve.message.iChangedNameofTheWayYouAsked', { nameOf: nameOf(p.agentId) })
            : p.kind === 'team'
              ? L('ui.leve.message.iPutTheTeamTogetherAgents', { agents: p.agents.map((a) => a.name).join(', ') })
              : p.kind === 'routines'
                ? { delete: L('ui.leve.message.iDeletedNames', { names: p.names.join(', ') }), enable: L('ui.leve.message.iTurnedBackOnNames', { names: p.names.join(', ') }), disable: L('ui.leve.message.iPausedNames', { names: p.names.join(', ') }) }[p.action]
                : p.kind === 'archive'
                  ? L('ui.leve.message.iTookOffTheTeamForNowNames', { names: p.names.join(', ') })
                  : p.kind === 'members'
                    ? L('ui.leve.message.iChangedWhoIsInChanges', { changes: p.channels.map((c) => `${channelLabel(c)}: ${membersPhrase(c, (id) => agents.find((a) => a.id === id)?.name)}`).join('; ') })
                    : L('ui.leve.message.iOpenedTheNameConversation', { name: p.name }),
      ...(p.undo && Date.now() < p.undo.until ? { undo: () => undoProposal(message.id, index) } : {})
    })),
    ...routines.map((r) => ({ key: r.id, icon: 'clock' as const, text: L('ui.leve.message.capitalFirstline', { capital: capital(describeRoutine(r)), firstLine: firstLine(r.prompt, 80) || r.name }), undo: () => removeRoutine(r.id), open: () => navigate({ kind: 'feito', tab: 'rotinas' }) })),
    ...memories.map((m) => ({ key: m.id, icon: 'doc' as const, text: L('ui.leve.message.notedText', { text: m.text }), undo: () => forgetMemory(m.id) }))
  ]
  if (!items.length) return null
  return (
    <div className="lva">
      <p className="lva__lead">{L('ui.leve.message.onTheWayISetUp')}</p>
      {items.map((it) => (
        <ArrangedRow key={it.key} item={it} />
      ))}
    </div>
  )
}
type ArrangedItem = { key: string; icon: 'clock' | 'doc' | 'user' | 'users'; text: string; undo?: () => void | Promise<unknown>; open?: () => void }
// A refused Undo says why under its own line, as Complete's UndoButton does.
function ArrangedRow({ item }: { item: ArrangedItem }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const undo = (): void => {
    setBusy(true)
    setError('')
    void Promise.resolve(item.undo?.())
      .catch((e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  return (
    <>
      <div className="lva__row">
        <Icon name={item.icon} size={16} />
        <span className="grow">{item.text}</span>
        {item.open && (
          <button className="lva__btn" onClick={item.open}>
            {L('ui.leve.message.open')}
          </button>
        )}
        {item.undo && (
          <button className="lva__btn" disabled={busy} onClick={undo}>
            {busy ? L('ui.tuca.undoing') : L('ui.leve.message.undo')}
          </button>
        )}
      </div>
      {error && (
        <p className="note note--error lva__error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
const capital = (t: string): string => t.charAt(0).toLocaleUpperCase(locale()) + t.slice(1)

// An approval this reply waits on, where it happened: what, and the two buttons Início has.
export function LeveApproval({ approval, agent }: { approval: Approval; agent?: Agent }): ReactNode {
  // A request to link the person's own account: linked on its own card, never allowed with a yes.
  if (asksAccount(approval)) return <LeveConnect approval={approval} agent={agent} />
  return <LeveOk approval={approval} agent={agent} />
}

function LeveOk({ approval, agent }: { approval: Approval; agent?: Agent | undefined }): ReactNode {
  const [busy, setBusy] = useState(false)
  const decide = (d: 'approved' | 'refused'): void => {
    setBusy(true)
    void decideApproval(approval.id, d).finally(() => setBusy(false))
  }
  const see = (): void => navigate({ kind: 'decide', id: approval.id })
  // With a team, the ok may be someone else's: who gave it is said by name, and one that isn't mine to give
  // shows who it waits for instead of buttons that would do nothing.
  const other = useStore((s) => (teamMode(s) && approval.decidedBy && approval.decidedBy !== s.you ? firstName(personName(s, approval.decidedBy)) : ''))
  const mine = useStore((s) => !teamMode(s) || canDecide(s, approval))
  const keeper = useStore((s) => (teamMode(s) ? keeperOf(s, approval.agentId) : undefined))
  const asked = useStore((s) => approval.requestedBy === s.you)
  // On someone's own account (a service each person links): theirs alone to allow, whoever looks after the colleague.
  const whose = useStore((s) => (approval.account && approval.account !== s.you ? firstName(personName(s, approval.account)) : ''))
  if (approval.state !== 'pending')
    return (
      <p className="lvm__decided">
        <Icon name={approval.state === 'approved' ? 'check' : 'x'} size={13} />{' '}
        {approval.state === 'approved'
          ? other
            ? L('ui.leve.message.otherAllowedItLevewhat', { other, leveWhat: leveWhat(approval) })
            : L('ui.leve.message.youAllowedItLevewhat', { leveWhat: leveWhat(approval) })
          : other
            ? L('ui.leve.message.otherSaidNoLevewhat', { other, leveWhat: leveWhat(approval) })
            : L('ui.leve.message.youSaidNoLevewhat', { leveWhat: leveWhat(approval) })}
      </p>
    )
  if (!mine)
    return (
      <div className="lvq">
        <div className="lvq__text">
          <span className="lvq__kicker">{L('ui.leve.message.someoneOnTheTeamStoppedBefore', { name: agent?.name, hasName: agent?.name != null })}</span>
          <strong>{leveWhat(approval)}</strong>
          <span className="lvq__why">
            {whose
              ? L('ui.leve.message.waitingForWhoseSOkItIsAn', { whose })
              : keeper
                ? L('ui.leve.message.waitingForFirstnameSOk', { firstName: firstName(keeper.name) })
                : L('ui.leve.message.waitingForTheOkOfWhoever')}
          </span>
        </div>
        {asked && !whose && (
          <div className="lvq__actions">
            <button className="lv-btn" onClick={() => navigate({ kind: 'espera', id: approval.id })}>
              {L('ui.leve.message.see')}
            </button>
          </div>
        )}
      </div>
    )
  return (
    <div className="lvq">
      <div className="lvq__text">
        <span className="lvq__kicker">{L('ui.leve.message.someoneOnTheTeamStoppedBefore', { name: agent?.name, hasName: agent?.name != null })}</span>
        <strong>{leveWhat(approval)}</strong>
        {approval.why && <span className="lvq__why">{approval.why}</span>}
        {approval.account && (
          <span className="lv-lock">
            <Icon name="lock" size={12} />{' '}
            {approval.connectorId === 'navegador'
              ? L('ui.leve.message.itIsInAColleaguesBrowser', { name: agent?.name, hasName: agent?.name != null })
              : L('ui.leve.message.itIsAnActionOnYourAccount')}
          </span>
        )}
      </div>
      <div className="lvq__actions">
        {approval.highRisk || noWayBack(approval) || asksKey(approval) ? (
          <button className="lv-btn lv-btn--go" onClick={see}>
            {L('ui.leve.message.seeAndDecide')}
          </button>
        ) : (
          <>
            <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => decide('approved')}>
              {verbOf(approval) ? L('ui.leve.message.goAhead', { verbOf: verbOf(approval) }) : L('ui.leve.message.goAhead2')}
            </button>
            <button className="lv-btn" onClick={see}>
              {L('ui.leve.message.see')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// A question already answered: what was chosen, in one line ("Você respondeu: Pode fazer"). Waiting,
// the card to answer stays as it is.
export function LeveAnswered({ message }: { message: Message }): ReactNode {
  const run = message.run
  const questions = questionsOf(run)
  if (!questions.length) return null
  if (run?.cancelled)
    return (
      <p className="lva-line">
        <Icon name="x" size={13} /> {L('ui.leve.message.questionSetAside')}
      </p>
    )
  const said = questions.flatMap((q, i) => {
    const a = run?.answers?.[i]
    return a && isAnswered(a) && !a.skipped ? [answerLabel(q, a)] : []
  })
  return (
    <p className="lva-line">
      <Icon name="check" size={13} /> {said.length ? L('ui.leve.message.youAnswered') : L('ui.leve.message.youAnsweredInTheConversation')}
      {said.length > 0 && <b>{said.join(' · ')}</b>}
    </p>
  )
}
