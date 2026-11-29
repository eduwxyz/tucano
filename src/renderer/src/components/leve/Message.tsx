// A conversation's parts as Leve draws them (the prototype's "Um pedido ao Tuca" and "Pedido
// demorado"): someone at work is a card of what they did and what they're doing now; the work the
// Tuca handed on is one card of who does what, with how they did it folded at its foot; what got
// arranged on the way is a list with Desfazer; an approval waiting is a card with its two buttons.
// No step counts, times, models or tokens on the reply itself.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { answerLabel, isAnswered, questionsOf } from '../../../../shared/questions'
import { proposalsOf, type Agent, type Approval, type DelegationRef, type Message, type Step } from '../../../../shared/types'
import { AnswersSummary } from '../Decisions'
import { describeRoutine } from '../Routines'
import { asksKey, leveWhat, noWayBack, verbOf } from './what'
import { agentById, canDecide, decideApproval, forgetMemory, navigate, personName, removeRoutine, repliesOf, stopRun, teamMode, undoProposal, useStore, type State } from '../../store'
import { firstName } from './team/bits'
import { keeperOf } from './team/home-data'
import { AgentAvatar, Icon } from '../ui'
import { clock, firstLine } from './leve-data'

const shown = (steps: Step[]): Step[] => steps.filter((s) => s.kind !== 'steer' && s.label.trim())

function StepLine({ step, color }: { step: Step; color?: string }): ReactNode {
  const now = step.status === 'running'
  return (
    <li className={`lvw__step is-${step.status}`}>
      <span className="lvw__mark" aria-hidden>
        {now ? <span className="lvw__pulse" style={color ? { background: color } : undefined} /> : <Icon name={step.status === 'error' ? 'x' : 'check'} size={12} />}
      </span>
      <span className="lvw__label">{now ? L(`Agora: ${lower(step.label)}`, `Now: ${lower(step.label)}`) : step.label}</span>
    </li>
  )
}
const lower = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1)

// The newest reply of `who` working on a request handed to them: where its steps are.
const workOf = (s: State, at: DelegationRef): Message | undefined => repliesOf(s, at.conversationId, at.threadId ?? at.rootId).findLast((m) => m.author.kind === 'agent' && m.author.id === at.to && !!m.run)

// Someone at work on this reply: what they did, what they're on now, and Parar.
// own: the card sits under the worker's own face, so it doesn't repeat it.
export function LeveWork({ message, agent, own = false }: { message: Message; agent?: Agent; own?: boolean }): ReactNode {
  const run = message.run!
  const steps = shown(run.steps).slice(-6)
  const running = steps.some((s) => s.status === 'running')
  const name = agent?.name ?? L('Alguém do time', 'Someone on the team')
  return (
    <section className="lvw" aria-label={L(`O que ${name} está fazendo`, `What ${name} is doing`)}>
      <div className="lvw__head">
        {agent && !own && <AgentAvatar agent={agent} size={32} still />}
        <span className="lvw__who">
          <strong>{L(`${name} está trabalhando`, `${name} is working`)}</strong>
          <span>{L(`desde ${clock(run.startedAt ?? message.at)}`, `since ${clock(run.startedAt ?? message.at)}`)}</span>
        </span>
      </div>
      <ul className="lvw__steps">
        {steps.map((s, i) => (
          <StepLine key={i} step={s} color={agentColor(agent)} />
        ))}
        {!running && <StepLine step={{ label: steps.length ? L('Pensando no próximo passo', 'Thinking of the next step') : L('Lendo o pedido', 'Reading the request'), status: 'running' } as Step} color={agentColor(agent)} />}
      </ul>
      <div className="lvw__actions">
        <span className="grow" />
        <button className="lv-btn lv-btn--quiet" onClick={() => stopRun(message.id)}>
          {L('Parar', 'Stop')}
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
      {L('Pensando…', 'Thinking…')}
    </p>
  )
}

// What the Tuca handed on: one row per colleague and how it stands; while one works, their card.
export function LeveHanded({ refs }: { refs: DelegationRef[] }): ReactNode {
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
        <LeveWork key={r.at.id} message={r.work!} agent={r.agent} />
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
                    <Icon name="check" size={14} /> {L('pronto', 'done')}
                  </span>
                ) : approval ? (
                  <button className="lv-link lvh__state" onClick={() => navigate({ kind: 'decide', id: approval.id })}>
                    {L('esperando você', 'waiting for you')}
                  </button>
                ) : d.asking ? (
                  <button className="lv-link lvh__state" onClick={() => navigate({ kind: 'conversation', id: at.conversationId, message: d.asking })}>
                    {L('tem uma pergunta', 'has a question')}
                  </button>
                ) : d.state === 'open' ? (
                  <span className="lvh__state">{L('na fila', 'queued')}</span>
                ) : (
                  <span className="lvh__state is-bad">{d.state === 'cancelled' ? L('cancelado', 'cancelled') : L('não terminou', 'didn’t finish')}</span>
                )}
              </div>
            ))}
          {steps > 0 && (
            <button className="lvh__how" aria-expanded={open} onClick={() => setOpen(!open)}>
              <span className={`lvh__chev ${open ? 'is-open' : ''}`}>
                <Icon name="chevron" size={13} />
              </span>
              {rows.length === 1 ? L(`Ver como ${rows[0]!.agent.name} fez · ${steps} ${steps === 1 ? 'passo' : 'passos'}`, `See how ${rows[0]!.agent.name} did it · ${steps} ${steps === 1 ? 'step' : 'steps'}`) : L(`Ver como eles fizeram · ${steps} passos`, `See how they did it · ${steps} steps`)}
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
  const applied = proposalsOf(run)
    .map((p, index) => ({ p, index }))
    .filter(({ p }) => p.state === 'applied')
  const nameOf = (id?: string): string => agents.find((a) => a.id === id)?.name ?? L('alguém do time', 'someone on the team')
  const items: { key: string; icon: 'clock' | 'doc' | 'user' | 'users'; text: string; undo?: () => void; open?: () => void }[] = [
    ...applied.map(({ p, index }) => ({
      key: `p${index}`,
      icon: p.kind === 'routine' ? ('clock' as const) : p.kind === 'team' ? ('users' as const) : ('user' as const),
      text:
        p.kind === 'routine'
          ? L(`${capital(describeRoutine(p.routine))}, ${nameOf(p.routine.agentId)} faz: ${firstLine(p.routine.prompt, 80)}`, `${capital(describeRoutine(p.routine))}, ${nameOf(p.routine.agentId)} does: ${firstLine(p.routine.prompt, 80)}`)
          : p.kind === 'agent'
            ? L(`Ajustei ${nameOf(p.agentId)} do jeito que você pediu.`, `I changed ${nameOf(p.agentId)} the way you asked.`)
            : p.kind === 'team'
              ? L(`Montei o time: ${p.agents.map((a) => a.name).join(', ')}.`, `I put the team together: ${p.agents.map((a) => a.name).join(', ')}.`)
              : L(`Abri a conversa ${p.name}.`, `I opened the ${p.name} conversation.`),
      ...(p.undo && Date.now() < p.undo.until ? { undo: () => void undoProposal(message.id, index) } : {})
    })),
    ...routines.map((r) => ({ key: r.id, icon: 'clock' as const, text: L(`${capital(describeRoutine(r))}: ${firstLine(r.prompt, 80) || r.name}`, `${capital(describeRoutine(r))}: ${firstLine(r.prompt, 80) || r.name}`), undo: () => removeRoutine(r.id), open: () => navigate({ kind: 'feito', tab: 'rotinas' }) })),
    ...memories.map((m) => ({ key: m.id, icon: 'doc' as const, text: L(`Anotei: ${m.text}`, `Noted: ${m.text}`), undo: () => forgetMemory(m.id) }))
  ]
  if (!items.length) return null
  return (
    <div className="lva">
      <p className="lva__lead">{L('No caminho, deixei arrumado:', 'On the way, I set up:')}</p>
      {items.map((it) => (
        <div key={it.key} className="lva__row">
          <Icon name={it.icon} size={16} />
          <span className="grow">{it.text}</span>
          {it.open && (
            <button className="lva__btn" onClick={it.open}>
              {L('Abrir', 'Open')}
            </button>
          )}
          {it.undo && (
            <button className="lva__btn" onClick={it.undo}>
              {L('Desfazer', 'Undo')}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)

// An approval this reply waits on, where it happened: what, and the two buttons Início has.
export function LeveApproval({ approval, agent }: { approval: Approval; agent?: Agent }): ReactNode {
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
  if (approval.state !== 'pending')
    return (
      <p className="lvm__decided">
        <Icon name={approval.state === 'approved' ? 'check' : 'x'} size={13} />{' '}
        {approval.state === 'approved'
          ? other
            ? L(`${other} deixou: ${leveWhat(approval)}`, `${other} allowed it: ${leveWhat(approval)}`)
            : L(`Você deixou: ${leveWhat(approval)}`, `You allowed it: ${leveWhat(approval)}`)
          : other
            ? L(`${other} não deixou: ${leveWhat(approval)}`, `${other} said no: ${leveWhat(approval)}`)
            : L(`Você não deixou: ${leveWhat(approval)}`, `You said no: ${leveWhat(approval)}`)}
      </p>
    )
  if (!mine)
    return (
      <div className="lvq">
        <div className="lvq__text">
          <span className="lvq__kicker">{L(`${agent?.name ?? 'Alguém do time'} parou antes de continuar`, `${agent?.name ?? 'Someone on the team'} stopped before going on`)}</span>
          <strong>{leveWhat(approval)}</strong>
          <span className="lvq__why">{keeper ? L(`Esperando o ok de ${firstName(keeper.name)}.`, `Waiting for ${firstName(keeper.name)}’s ok.`) : L('Esperando o ok de quem cuida do Tucano.', 'Waiting for the ok of whoever looks after Tucano.')}</span>
        </div>
        {asked && (
          <div className="lvq__actions">
            <button className="lv-btn" onClick={() => navigate({ kind: 'espera', id: approval.id })}>
              {L('Ver', 'See')}
            </button>
          </div>
        )}
      </div>
    )
  return (
    <div className="lvq">
      <div className="lvq__text">
        <span className="lvq__kicker">{L(`${agent?.name ?? 'Alguém do time'} parou antes de continuar`, `${agent?.name ?? 'Someone on the team'} stopped before going on`)}</span>
        <strong>{leveWhat(approval)}</strong>
        {approval.why && <span className="lvq__why">{approval.why}</span>}
      </div>
      <div className="lvq__actions">
        {approval.highRisk || noWayBack(approval) || asksKey(approval) ? (
          <button className="lv-btn lv-btn--go" onClick={see}>
            {L('Ver e decidir', 'See and decide')}
          </button>
        ) : (
          <>
            <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => decide('approved')}>
              {verbOf(approval) ? L(`Pode ${verbOf(approval)}`, 'Go ahead') : L('Pode fazer', 'Go ahead')}
            </button>
            <button className="lv-btn" onClick={see}>
              {L('Ver', 'See')}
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
        <Icon name="x" size={13} /> {L('Pergunta deixada de lado', 'Question set aside')}
      </p>
    )
  const said = questions.flatMap((q, i) => {
    const a = run?.answers?.[i]
    return a && isAnswered(a) && !a.skipped ? [answerLabel(q, a)] : []
  })
  return (
    <p className="lva-line">
      <Icon name="check" size={13} /> {said.length ? L('Você respondeu: ', 'You answered: ') : L('Você respondeu na conversa', 'You answered in the conversation')}
      {said.length > 0 && <b>{said.join(' · ')}</b>}
    </p>
  )
}
