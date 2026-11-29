// Leve's Início: what needs me (one card each, with the buttons that settle it), the Tuca to ask
// anything, what the team did today, who is doing what now, and the team's numbers.
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { isTeam, type Agent } from '../../../../shared/types'
import { agentNow } from '../../agent-card'
import { authorizeConnector, decideApproval, decideMemory, decideSkill, ensureTuca, navigate, sendMessage, useStore } from '../../store'
import { resetsIn } from '../../../../shared/quota-window'
import { asksKey, leveWhat, noWayBack, verbOf } from './what'
import { setComposerDraft, useDictation, VoiceButton } from '../Conversation'
import { AgentAvatar, Icon, TucaMark } from '../ui'
import { useDone, useNeeds, useNow } from './hooks'
import { ago, clock, dayStart, firstLine, greeting, longDate, stoppedWords, type Need } from './leve-data'
import { Numbers } from './Numbers'

// Ask the Tuca from anywhere: a new request of its own, and the page goes to it.
export async function askTuca(text: string): Promise<void> {
  const say = text.trim()
  if (!say) return
  const { conversationId } = await ensureTuca(undefined, true)
  sendMessage(conversationId, say)
  navigate({ kind: 'conversation', id: conversationId })
}

// A new conversation with the Tuca, the field already started: "Quero uma rotina: …".
export async function startWithTuca(start: string): Promise<void> {
  const { conversationId } = await ensureTuca(undefined, true)
  setComposerDraft(conversationId, start)
  navigate({ kind: 'conversation', id: conversationId })
}

// The kinds that always pass through the person, whatever the level: their lock says so on the card.
const ALWAYS = ['pagar', 'comprar', 'enviar', 'apagar', 'transferir']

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
    <div className={`lv-page lv-home ${fresh ? 'is-first' : ''}`}>
      <header className="lv-hello">
        <span className="lv-kicker">{longDate(now)}</span>
        <h1 className="lv-title">{fresh ? L(`Boas-vindas, ${me.trim().split(/\s+/)[0] ?? ''}.`, `Welcome, ${me.trim().split(/\s+/)[0] ?? ''}.`) : greeting(now, me)}</h1>
        {fresh && <Newcomer agent={agents.at(-1)!} />}
      </header>
      <Ask ideas={!fresh} />
      {fresh ? (
        <FirstDay />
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
              {needs.length === 0 ? (
                <div className="lv-card lv-clear">
                  <span className="lv-clear__icon" aria-hidden>
                    <Icon name="check" size={16} />
                  </span>
                  <span className="lv-clear__text">
                    <b>{L('Nada esperando você', 'Nothing waiting on you')}</b>
                    <span>{L('O time segue sozinho. Quando alguém precisar de você, aparece aqui.', 'The team carries on. When someone needs you, it shows up here.')}</span>
                  </span>
                </div>
              ) : (
                needs.map((n) => <NeedCard key={n.key} need={n} now={now} />)
              )}
            </section>
            <section className="lv-sec lv-today" aria-labelledby="lv-today">
              <div className="lv-sec__head">
                <h2 id="lv-today" className="lv-h3">
                  {L('Feito hoje', 'Done today')}
                </h2>
              </div>
              {today.length === 0 ? (
                <p className="lv-calm">{L('Nada terminado hoje ainda.', 'Nothing finished today yet.')}</p>
              ) : (
                <div className="lv-list">
                  {today.slice(0, 6).map((d) => (
                    <DoneRow key={d.id} at={d.at} agentId={d.agentId} text={d.text} failed={d.failed} face={false} onOpen={() => navigate({ kind: 'conversation', id: d.conversationId, message: d.id })} />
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

function Ask({ ideas = true }: { ideas?: boolean }): ReactNode {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const insert = (said: string): void => {
    setText((t) => (t.trim() ? `${t.trimEnd()} ${said}` : said))
    field.current?.focus()
  }
  const [voice, controls] = useDictation(insert, setNote, 'leve-ask')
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
        <input id="lv-ask" ref={field} value={text} placeholder={L('Peça ao Tuca, do seu jeito', 'Ask Tuca, your way')} onChange={(e) => setText(e.target.value)} />
        <span className="lv-ask__voice">
          <VoiceButton controls={controls} state={voice} />
        </span>
        <button type="submit" className="lv-ask__go" aria-label={L('Enviar', 'Send')} disabled={!text.trim() || busy}>
          <Icon name="up" size={16} />
        </button>
      </form>
      {note && (
        <p className="lv-muted lv-ask__note" role="status">
          {note}
        </p>
      )}
      {ideas && (
        <div className="lv-chips">
          {IDEAS().map((i) => (
            <button key={i} className="lv-chip" onClick={() => go(i)}>
              {i}
            </button>
          ))}
        </div>
      )}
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
  const role = useStore((s) => s.agents.find((a) => a.id === need.agentId)?.role ?? '')
  const [busy, setBusy] = useState(false)
  const open = (): void => (need.conversationId ? navigate({ kind: 'conversation', id: need.conversationId, message: need.messageId }) : undefined)
  const decide = (d: 'approved' | 'refused'): void => {
    if (!need.approval) return
    setBusy(true)
    void decideApproval(need.approval.id, d).finally(() => setBusy(false))
  }
  // Who, and what they look after: "Bia · Contas da casa". A service or the plan stops everyone: said by where it's fixed.
  const kicker = need.kind === 'service' ? L('Serviços ligados', 'Connected services') : need.kind === 'ai' ? L('Plano', 'Plan') : role ? `${name} · ${role}` : name
  let title = ''
  let text = need.text
  let actions: ReactNode = null
  let note: ReactNode = null
  const see = (): void => (need.approval ? navigate({ kind: 'decide', id: need.approval.id }) : open())
  if (need.kind === 'approval' && need.approval) {
    title = leveWhat(need.approval)
    // "Apagar a tarefa" → "apagar": the buttons and the lock say the verb, as the prototype does.
    const verb = verbOf(need.approval)
    const always = need.highRisk || noWayBack(need.approval) || (!!verb && ALWAYS.includes(verb))
    if (asksKey(need.approval)) {
      actions = (
        <button className="lv-btn lv-btn--go" onClick={see}>
          {L('Ver e responder', 'See and answer')}
        </button>
      )
    } else if (always) {
      actions = (
        <>
          <button className="lv-btn lv-btn--go" onClick={see}>
            {L('Ver e decidir', 'See and decide')}
          </button>
          <button className="lv-btn" disabled={busy} onClick={() => decide('refused')}>
            {verb ? L(`Não ${verb}`, `Don’t ${verb}`) : L('Não', 'No')}
          </button>
        </>
      )
    } else
      actions = (
        <>
          <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => decide('approved')}>
            {verb ? L(`Pode ${verb}`, `Go ahead`) : L('Pode fazer', 'Go ahead')}
          </button>
          <button className="lv-btn" onClick={see}>
            {L('Ver', 'See')}
          </button>
        </>
      )
    if (always)
      note = (
        <span className="lv-lock">
          <Icon name="lock" size={12} /> {verb ? L(`${verb.charAt(0).toUpperCase() + verb.slice(1)} é sempre com você`, `${verb} is always up to you`) : L('Isso é sempre com você', 'This is always up to you')}
        </span>
      )
  } else if (need.kind === 'question') {
    title = L(`${name} perguntou`, `${name} asked`)
    actions = (
      <button className="lv-btn lv-btn--go" onClick={open}>
        {L('Responder', 'Answer')}
      </button>
    )
  } else if (need.kind === 'memory' && need.memory) {
    const memory = need.memory
    title = need.agentId ? L(`${name} percebeu`, `${name} noticed`) : L('Aprendi isto sobre você', 'I learned this about you')
    actions = (
      <>
        <button className="lv-btn lv-btn--go" onClick={() => decideMemory(memory.id, true)}>
          {L('Guardar', 'Keep')}
        </button>
        <button className="lv-btn" onClick={() => decideMemory(memory.id, false)}>
          {L('Não precisa', 'No need')}
        </button>
      </>
    )
  } else if (need.kind === 'skill' && need.skill) {
    const skill = need.skill
    title = L(`${name} aprendeu um jeito de fazer`, `${name} learned a way of doing it`)
    text = `${skill.name.replace(/-/g, ' ')}: ${skill.description}`
    actions = (
      <>
        <button className="lv-btn lv-btn--go" onClick={() => decideSkill(skill.id, true)}>
          {L('Guardar pra próxima vez', 'Keep it for next time')}
        </button>
        <button className="lv-btn" onClick={() => decideSkill(skill.id, false)}>
          {L('Não precisa', 'No need')}
        </button>
      </>
    )
  } else if (need.kind === 'service' && need.service) {
    const svc = need.service
    if (svc.status === 'needs_auth') {
      title = L(`Precisa entrar de novo no ${svc.name}`, `Sign in to ${svc.name} again`)
      text = L('Até você entrar, o time não consegue usar o que vem de lá.', 'Until you sign in, the team can’t use what comes from there.')
      actions = (
        <>
          <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => { setBusy(true); authorizeConnector(svc.id); setTimeout(() => setBusy(false), 4000) }}>
            {L('Entrar de novo', 'Sign in again')}
          </button>
          <button className="lv-btn" onClick={() => navigate({ kind: 'connectors' })}>
            {L('Ver', 'See')}
          </button>
        </>
      )
    } else {
      title = L(`${svc.name} não está respondendo`, `${svc.name} isn’t answering`)
      text = L('O time tenta de novo sozinho. Se continuar assim, vale ligar de novo.', 'The team tries again by itself. If it stays like this, connect it again.')
      actions = (
        <button className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'connectors' })}>
          {L('Ver', 'See')}
        </button>
      )
    }
  } else if (need.kind === 'ai' && need.ai) {
    title = L(`A assinatura do ${need.ai.who} chegou no limite`, `Your ${need.ai.who} subscription hit its limit`)
    text = L(`O time para até ela voltar, ${resetsIn(need.ai.resetsAt, now)}.`, `The team waits until it’s back, ${resetsIn(need.ai.resetsAt, now)}.`)
    actions = (
      <button className="lv-btn lv-btn--go" onClick={() => navigate({ kind: 'settings' })}>
        {L('Ver o plano', 'See the plan')}
      </button>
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
          {need.kind !== 'service' && need.kind !== 'ai' && <span>{ago(need.at, now)}</span>}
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

export function DoneRow({ at, agentId, text, failed, face = true, onOpen }: { at: number; agentId: string; text: string; failed?: boolean; face?: boolean; onOpen: () => void }): ReactNode {
  const name = useStore((s) => s.agents.find((a) => a.id === agentId)?.name ?? '')
  return (
    <div className="lv-done">
      <span className="lv-done__at">{clock(at)}</span>
      {face && <Face agentId={agentId} size={20} />}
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
  const approvals = useStore((s) => s.approvals)
  const all = useMemo(() => Object.values(messages).flat(), [messages])
  const now = useNow()
  if (!agents.length) return null
  const doing = (a: Agent): string => {
    const n = agentNow(a, all)
    if (n.kind === 'working') {
      // What it's on, in the words it was asked: the last thing a person said there before it began.
      const asked = (messages[n.conversationId] ?? []).findLast((m) => m.author.kind === 'person' && m.at <= n.since)
      return asked ? L(`Fazendo: ${firstLine(asked.text, 60)}`, `Doing: ${firstLine(asked.text, 60)}`) : L('Trabalhando agora', 'Working now')
    }
    if (n.kind === 'waiting') {
      const pending = approvals.findLast((p) => p.agentId === a.id && p.state === 'pending')
      return n.on === 'approval' ? (pending ? L(`Esperando você: ${leveWhat(pending)}`, `Waiting for you: ${leveWhat(pending)}`) : L('Esperando o seu ok', 'Waiting for your ok')) : L('Esperando a sua resposta', 'Waiting for your answer')
    }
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

// The newest on the team, just arrived, under the greeting: their card opens with a click.
function Newcomer({ agent }: { agent: Agent }): ReactNode {
  return (
    <button className="lv-newcomer" onClick={() => navigate({ kind: 'agent', id: agent.id })}>
      <AgentAvatar agent={agent} size={40} still />
      <span className="lv-newcomer__text">
        <strong>{L(`${agent.name} acabou de chegar`, `${agent.name} just arrived`)}</strong>
        {agent.role && <span>{agent.role}</span>}
      </span>
      <Icon name="chevron" size={13} />
    </button>
  )
}

// The first day: three first requests, each one click from going to the Tuca, and where to connect
// the e-mail and the calendar the team will want.
function FirstDay(): ReactNode {
  const starts = [
    {
      t: L('Organizar a minha caixa de entrada', 'Sort my inbox'),
      s: L('Separa o que importa do resto e conta o que precisa de resposta.', 'Sets what matters apart and tells what needs an answer.'),
      ask: L('Organiza a minha caixa de entrada: separa o que importa e me diz o que precisa de resposta.', 'Sort my inbox: set apart what matters and tell me what needs an answer.'),
      icon: 'mail' as const
    },
    {
      t: L('Me contar a minha semana', 'Tell me my week'),
      s: L('Junta os compromissos e avisa do que está pra vencer.', 'Gathers the appointments and warns of what’s coming due.'),
      ask: L('Me conta a minha semana: os compromissos e o que está pra vencer.', 'Tell me my week: the appointments and what’s coming due.'),
      icon: 'calendar' as const
    },
    {
      t: L('Me lembrar de uma coisa', 'Remind me of something'),
      s: L('Na hora certa, do jeito que você pedir.', 'At the right time, the way you ask.'),
      ask: L('Me lembra de uma coisa: ', 'Remind me of something: '),
      icon: 'clock' as const,
      draft: true
    }
  ]
  return (
    <section className="lv-sec lv-first">
      <h2 className="lv-h2">{L('Comece por uma destas', 'Start with one of these')}</h2>
      <div className="lv-starts">
        {starts.map((x) => (
          <button key={x.t} className="lv-card lv-start" onClick={() => void (x.draft ? startWithTuca(x.ask) : askTuca(x.ask))}>
            <span className="lv-start__icon">
              <Icon name={x.icon} size={18} />
            </span>
            <strong>{x.t}</strong>
            <span className="lv-start__sub">{x.s}</span>
            <span className="lv-start__go">
              {L('Começar', 'Start')} <Icon name="forward" size={13} />
            </span>
          </button>
        ))}
      </div>
      <button className="lv-hint lv-hint--link" onClick={() => navigate({ kind: 'connectors' })}>
        <Icon name="link" size={13} /> {L('Pra o time ver o seu e-mail e a sua agenda, ligue os dois em Ajustes. Leva um minuto.', 'For the team to see your e-mail and calendar, connect them in Settings. It takes a minute.')}
      </button>
    </section>
  )
}
