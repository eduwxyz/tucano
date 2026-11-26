// Leve's Início: what needs me (one card each, with the buttons that settle it), the Tuca to ask
// anything, what the team did today, who is doing what now, and the team's numbers.
import { useMemo, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { isTeam, type Agent } from '../../../../shared/types'
import { agentNow } from '../../agent-card'
import { decideApproval, decideMemory, decideSkill, ensureTuca, navigate, sendMessage, useStore } from '../../store'
import { approvalWhat } from '../Pages'
import { AgentAvatar, Icon, TucaMark } from '../ui'
import { useDone, useNeeds, useNow } from './hooks'
import { ago, clock, dayStart, greeting, longDate, stoppedWords, type Need } from './leve-data'
import { Numbers } from './Numbers'

// Ask the Tuca from anywhere: a new request of its own, and the page goes to it.
export async function askTuca(text: string): Promise<void> {
  const say = text.trim()
  if (!say) return
  const { conversationId } = await ensureTuca(undefined, true)
  sendMessage(conversationId, say)
  navigate({ kind: 'conversation', id: conversationId })
}

const IDEAS = (): string[] => [L('Organiza a minha semana', 'Plan my week'), L('O que chegou de importante no meu e-mail?', 'What important came into my e-mail?'), L('Me lembra das contas que vencem este mês', 'Remind me of the bills due this month')]

export function Home(): ReactNode {
  const me = useStore((s) => s.me.name)
  const agents = useStore((s) => s.agents.filter(isTeam))
  const now = useNow()
  const needs = useNeeds()
  const { done } = useDone(1)
  const today = done.filter((d) => d.at >= dayStart(now))
  const fresh = agents.length > 0 && done.length === 0 && needs.length === 0
  return (
    <div className="lv-page lv-home">
      <header className="lv-hello">
        <span className="lv-kicker">{longDate(now)}</span>
        <div className="lv-hello__row">
          <h1 className="lv-title">{greeting(now, me)}</h1>
          {fresh && <Newcomer agent={agents.at(-1)!} />}
        </div>
      </header>
      <Ask />
      {fresh ? (
        <FirstDay agent={agents.at(-1)!} />
      ) : (
        <div className="lv-home__cols">
          <div className="lv-home__main">
            <section className="lv-sec" aria-labelledby="lv-needs">
              <div className="lv-sec__head">
                <h2 id="lv-needs" className="lv-h2">
                  {L('Precisa de você', 'Needs you')}
                </h2>
                {needs.length > 0 && <span className="lv-count">{needs.length}</span>}
              </div>
              {needs.length === 0 ? <p className="lv-calm">{L('Nada esperando você agora. O time segue sozinho.', 'Nothing is waiting on you right now. The team carries on.')}</p> : needs.map((n) => <NeedCard key={n.key} need={n} now={now} />)}
            </section>
            <section className="lv-sec" aria-labelledby="lv-today">
              <div className="lv-sec__head">
                <h2 id="lv-today" className="lv-h3">
                  {L('Feito hoje', 'Done today')}
                </h2>
                <button className="lv-link" onClick={() => navigate({ kind: 'feito' })}>
                  {L('Ver tudo', 'See all')}
                </button>
              </div>
              {today.length === 0 ? (
                <p className="lv-calm">{L('Nada terminado hoje ainda.', 'Nothing finished today yet.')}</p>
              ) : (
                <div className="lv-list">
                  {today.slice(0, 6).map((d) => (
                    <DoneRow key={d.id} at={d.at} agentId={d.agentId} text={d.text} failed={d.failed} onOpen={() => navigate({ kind: 'conversation', id: d.conversationId, message: d.id })} />
                  ))}
                </div>
              )}
            </section>
          </div>
          <aside className="lv-home__side">
            <TeamNow />
            <Numbers />
          </aside>
        </div>
      )}
    </div>
  )
}

function Ask(): ReactNode {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const go = (say: string): void => {
    if (!say.trim() || busy) return
    setBusy(true)
    void askTuca(say).finally(() => setBusy(false))
  }
  return (
    <div className="lv-ask">
      <form
        className="lv-ask__box"
        onSubmit={(e) => {
          e.preventDefault()
          go(text)
        }}
      >
        <TucaMark size={28} />
        <label className="sr-only" htmlFor="lv-ask">
          {L('Peça ao Tuca', 'Ask Tuca')}
        </label>
        <input id="lv-ask" value={text} placeholder={L('Peça ao Tuca, do seu jeito', 'Ask Tuca, your way')} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="lv-ask__go" aria-label={L('Enviar', 'Send')} disabled={!text.trim() || busy}>
          <Icon name="up" size={16} />
        </button>
      </form>
      <div className="lv-chips">
        {IDEAS().map((i) => (
          <button key={i} className="lv-chip" onClick={() => go(i)}>
            {i}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Face({ agentId, size = 40 }: { agentId?: string; size?: number }): ReactNode {
  const agent = useStore((s) => s.agents.find((a) => a.id === agentId))
  if (!agent) return <TucaMark size={size} />
  return <AgentAvatar agent={agent} size={size} still />
}

function NeedCard({ need, now }: { need: Need; now: number }): ReactNode {
  const name = useStore((s) => s.agents.find((a) => a.id === need.agentId)?.name ?? 'Tuca')
  const [busy, setBusy] = useState(false)
  const open = (): void => (need.conversationId ? navigate({ kind: 'conversation', id: need.conversationId, message: need.messageId }) : undefined)
  const decide = (d: 'approved' | 'refused'): void => {
    if (!need.approval) return
    setBusy(true)
    void decideApproval(need.approval.id, d).finally(() => setBusy(false))
  }
  let kicker = name
  let title = ''
  let text = need.text
  let actions: ReactNode = null
  let note: ReactNode = null
  const see = (): void => (need.approval ? navigate({ kind: 'decide', id: need.approval.id }) : open())
  if (need.kind === 'approval' && need.approval) {
    title = approvalWhat(need.approval)
    if (need.highRisk) {
      actions = (
        <>
          <button className="lv-btn lv-btn--go" onClick={see}>
            {L('Ver e decidir', 'See and decide')}
          </button>
          <button className="lv-btn" disabled={busy} onClick={() => decide('refused')}>
            {L('Não', 'No')}
          </button>
        </>
      )
      note = (
        <span className="lv-lock">
          <Icon name="lock" size={12} /> {L('Isso é sempre com você', 'This is always up to you')}
        </span>
      )
    } else
      actions = (
        <>
          <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => decide('approved')}>
            {L('Pode fazer', 'Go ahead')}
          </button>
          <button className="lv-btn" onClick={see}>
            {L('Ver', 'See')}
          </button>
          <button className="lv-btn lv-btn--quiet" disabled={busy} onClick={() => decide('refused')}>
            {L('Não', 'No')}
          </button>
        </>
      )
  } else if (need.kind === 'question') {
    title = L(`${name} perguntou`, `${name} asked`)
    kicker = L('Pergunta', 'Question')
    actions = (
      <button className="lv-btn lv-btn--go" onClick={open}>
        {L('Responder', 'Answer')}
      </button>
    )
  } else if (need.kind === 'memory' && need.memory) {
    const memory = need.memory
    title = need.agentId ? L(`${name} percebeu`, `${name} noticed`) : L('Aprendi isto sobre você', 'I learned this about you')
    kicker = L('O que o time sabe', 'What the team knows')
    actions = (
      <>
        <button className="lv-btn lv-btn--go" onClick={() => decideMemory(memory.id, true)}>
          {L('Guardar', 'Keep')}
        </button>
        <button className="lv-btn lv-btn--quiet" onClick={() => decideMemory(memory.id, false)}>
          {L('Não precisa', 'No need')}
        </button>
      </>
    )
  } else if (need.kind === 'skill' && need.skill) {
    const skill = need.skill
    title = L(`${name} aprendeu um jeito de fazer`, `${name} learned a way of doing it`)
    kicker = L('O que sabe fazer', 'What it knows how to do')
    text = `${skill.name.replace(/-/g, ' ')}: ${skill.description}`
    actions = (
      <>
        <button className="lv-btn lv-btn--go" onClick={() => decideSkill(skill.id, true)}>
          {L('Guardar pra próxima vez', 'Keep it for next time')}
        </button>
        <button className="lv-btn lv-btn--quiet" onClick={() => decideSkill(skill.id, false)}>
          {L('Não precisa', 'No need')}
        </button>
      </>
    )
  } else if (need.kind === 'stopped') {
    title = L(`${name} parou no meio`, `${name} stopped halfway`)
    text = stoppedWords(need.status)
    actions = (
      <button className="lv-btn lv-btn--go" onClick={open}>
        {L('Ver o que houve', 'See what happened')}
      </button>
    )
  }
  return (
    <article className="lv-card lv-need">
      <Face agentId={need.agentId} size={40} />
      <div className="lv-need__body">
        <div className="lv-need__meta">
          <span>{kicker}</span>
          <span>{ago(need.at, now)}</span>
        </div>
        <h3 className="lv-need__title">{title}</h3>
        {text && <p className="lv-need__text">{text}</p>}
        <div className="lv-need__actions">
          {actions}
          <span className="grow" />
          {note}
        </div>
      </div>
    </article>
  )
}

export function DoneRow({ at, agentId, text, failed, onOpen }: { at: number; agentId: string; text: string; failed?: boolean; onOpen: () => void }): ReactNode {
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name ?? '')
  return (
    <div className="lv-done">
      <span className="lv-done__at">{clock(at)}</span>
      <Face agentId={agentId} size={20} />
      <span className="lv-done__text">
        <strong>{name}</strong> {text}
      </span>
      {failed && <span className="lv-dot" title={L('Não terminou', 'Did not finish')} />}
      <button className="lv-btn lv-btn--small" onClick={onOpen}>
        {L('Ver', 'See')}
      </button>
    </div>
  )
}

// Each one of the team, and what they're on now: working, waiting on me, or the next routine.
function TeamNow(): ReactNode {
  const agents = useStore((s) => s.agents.filter(isTeam))
  const messages = useStore((s) => s.messages)
  const routines = useStore((s) => s.routines)
  const all = useMemo(() => Object.values(messages).flat(), [messages])
  const now = useNow()
  if (!agents.length) return null
  const doing = (a: Agent): string => {
    const n = agentNow(a, all)
    if (n.kind === 'working') return n.doing ? L(`Trabalhando: ${n.doing}`, `Working: ${n.doing}`) : L('Trabalhando agora', 'Working now')
    if (n.kind === 'waiting') return n.on === 'approval' ? L('Esperando o seu ok', 'Waiting for your ok') : L('Esperando a sua resposta', 'Waiting for your answer')
    if (n.kind === 'limit') return L('No limite do mês', 'At the monthly limit')
    const next = routines.filter((r) => r.agentId === a.id && r.enabled && r.nextAt).sort((x, y) => x.nextAt! - y.nextAt!)[0]
    if (next?.nextAt) return dayStart(next.nextAt) === dayStart(now) ? L(`${next.name}, às ${clock(next.nextAt)}`, `${next.name}, at ${clock(next.nextAt)}`) : L(`Próxima: ${next.name}`, `Next: ${next.name}`)
    return L('Livre', 'Free')
  }
  return (
    <section className="lv-sec" aria-labelledby="lv-now">
      <h2 id="lv-now" className="lv-h2">
        {L('O time agora', 'The team now')}
      </h2>
      <div className="lv-card lv-rows">
        {agents.map((a) => (
          <button key={a.id} className="lv-row" onClick={() => navigate({ kind: 'agent', id: a.id })}>
            <AgentAvatar agent={a} size={28} still />
            <span className="lv-row__text">
              <strong>{a.name}</strong>
              <span>{doing(a)}</span>
            </span>
            <Icon name="chevron" size={13} />
          </button>
        ))}
      </div>
    </section>
  )
}

// ---------- the first day ----------

// The newest on the team, just arrived, beside the greeting: their card opens with a click.
function Newcomer({ agent }: { agent: Agent }): ReactNode {
  return (
    <button className="lv-newcomer" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
      <AgentAvatar agent={agent} size={26} still />
      <span>
        <strong>{L(`${agent.name} acabou de chegar`, `${agent.name} just arrived`)}</strong>
        {agent.role && <span> · {agent.role}</span>}
      </span>
    </button>
  )
}

function FirstDay({ agent }: { agent: Agent }): ReactNode {
  const starts = [
    { t: L(`Conhecer ${agent.name}`, `Meet ${agent.name}`), s: L('O que sabe fazer e o que sempre pede antes', 'What it can do and what it always asks first'), go: () => navigate({ kind: 'agent', id: agent.id }), icon: 'user' as const },
    { t: L('Pedir a primeira coisa', 'Ask for the first thing'), s: L('Do seu jeito, como numa mensagem', 'Your way, like a message'), go: () => document.getElementById('lv-ask')?.focus(), icon: 'thread' as const },
    { t: L('Ligar o seu e-mail e a sua agenda', 'Connect your e-mail and calendar'), s: L('Pra o time ver o que chega e marcar compromissos', 'So the team sees what arrives and books things'), go: () => navigate({ kind: 'connectors' }), icon: 'plug' as const }
  ]
  return (
    <section className="lv-sec">
      <h2 className="lv-h2">{L('Comece por uma destas', 'Start with one of these')}</h2>
      <div className="lv-starts">
        {starts.map((x) => (
          <button key={x.t} className="lv-card lv-start" onClick={x.go}>
            <span className="lv-start__icon">
              <Icon name={x.icon} size={18} />
            </span>
            <strong>{x.t}</strong>
            <span>{x.s}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
