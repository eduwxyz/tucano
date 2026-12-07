import { useState, type ComponentProps, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import type { Approval, Delegation } from '../../../shared/types'
import { agentById, navigate, openThread, useStore } from '../store'
import { relayOf, type Strand } from '../relay'
import { AgentAvatar, Icon, ago, time } from './ui'

// A request that fanned out into many hand-offs, under the person's message: who is on it now at the top, how far
// it got in one line, and the path (who passed it on to whom, by subject) a click away.

const goToThread = (d: Delegation): void => {
  navigate({ kind: 'conversation', id: d.conversationId, message: d.threadId ?? d.rootId })
  openThread(d.threadId ?? d.rootId)
}

// Whoever was asked, or a plain stand-in when that agent is gone.
function useAgent(id: string): ComponentProps<typeof AgentAvatar>['agent'] {
  return useStore((s) => agentById(s, id)) ?? { name: L('Agente', 'Agent'), color: 'graphite' }
}

const clock = (at: number): string => new Date(at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const plain = (text: string): string => text.replace(/^\s*[-*•]\s+/gm, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim()
const both = (names: string[]): string => (names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} ${L('e', 'and')} ${names[names.length - 1]}`)

// Who is on one thread right now, as the same folded line a request between agents reads as elsewhere: who asked
// whom, how it stands, the start of what was asked, and its deadline. Hand-offs to the same thread (several agents
// asked in one place) are one row, never one per agent; a click opens that thread.
function NowRow({ ds, renderApproval }: { ds: Delegation[]; renderApproval: (a: Approval) => ReactNode }): ReactNode {
  const first = ds[0]!
  const ids = [...new Set(ds.map((d) => d.to))] // each agent once, however many hand-offs it has here
  const fromIds = [...new Set(ds.map((d) => d.from))]
  const agents = useStore((s) => ids.map((id) => agentById(s, id) ?? { id, name: L('Agente', 'Agent'), color: 'graphite' as const }))
  const askers = useStore((s) => fromIds.map((id) => agentById(s, id) ?? { id, name: L('Agente', 'Agent'), color: 'graphite' as const }))
  const approvals = useStore((s) => ds.flatMap((d) => (d.approval ? s.approvals.filter((a) => a.id === d.approval && a.state === 'pending') : [])))
  const state = ds.some((d) => d.asking)
    ? { tone: 'is-warn', text: L('com uma dúvida', 'has a question') }
    : approvals.length
      ? { tone: 'is-warn', text: L('esperando sua aprovação', 'waiting for your approval') }
      : { tone: 'is-live', text: L('em andamento', 'under way') }
  const due = ds.reduce<number | undefined>((at, d) => (d.dueAt && (!at || d.dueAt < at) ? d.dueAt : at), undefined)
  const from = both(askers.map((a) => a.name))
  const to = both(agents.map((a) => a.name))
  return (
    <div className="relay-row">
      <button className="relay-row__head" onClick={() => goToThread(first)} title={L('Abrir a thread', 'Open the thread')}>
        <span className="relay-row__faces" aria-hidden="true">
          <AgentAvatar agent={askers[0]!} size={20} still />
          <Icon name="chevron" size={11} />
          <span className={`relay-row__to ${agents.length > 1 ? 'is-many' : ''}`}>
            {agents.slice(0, 3).map((a) => (
              <AgentAvatar key={a.id} agent={a} size={20} still />
            ))}
          </span>
        </span>
        <span className="relay-row__main">
          <span className="relay-row__who">
            <b>{askers.length > 1 ? L(`${from} pediram a ${to}`, `${from} asked ${to}`) : L(`${from} pediu a ${to}`, `${from} asked ${to}`)}</b>
            <span className="msg__time">{time(first.createdAt)}</span>
            <span className={`request-note__state ${state.tone}`}>
              <i />
              {state.text}
            </span>
          </span>
          <span className="relay-row__sum">{plain(first.text)}</span>
        </span>
        <span className="relay-row__side">
          <span className="relay-row__when">{due ? L(`prazo ${clock(due)}`, `due ${clock(due)}`) : ago(first.createdAt)}</span>
          <Icon name="chevron" size={14} />
        </span>
      </button>
      {approvals.map((a) => (
        <div key={a.id} className="relay-row__approval">
          {renderApproval(a)}
        </div>
      ))}
    </div>
  )
}

function Face({ id, size }: { id: string; size: number }): ReactNode {
  const agent = useAgent(id)
  return (
    <span className="relay-node__face">
      <AgentAvatar agent={agent} size={size} still />
    </span>
  )
}

const MARK = { done: 'is-done', open: 'is-live', cancelled: 'is-off', failed: 'is-warn' } as const

function Node({ d, shown, onPeek }: { d: Delegation; shown: boolean; onPeek: () => void }): ReactNode {
  const to = useAgent(d.to)
  const from = useAgent(d.from)
  return (
    <button className={`relay-node ${d.state === 'open' ? 'is-live' : ''}`} aria-expanded={shown} title={L(`${from.name} pediu a ${to.name}`, `${from.name} asked ${to.name}`)} onClick={onPeek}>
      {d.state === 'open' && <span className="relay-node__ring" />}
      <Face id={d.to} size={30} />
      <span className={`relay-node__mark ${MARK[d.state]}`}>{d.state === 'done' ? <Icon name="check" size={9} /> : d.state === 'cancelled' ? <Icon name="x" size={8} /> : d.state === 'failed' ? '!' : null}</span>
      <span className="relay-node__name">{to.name}</span>
    </button>
  )
}

// The chain of a strand. Hand-offs made one after another by the same agent stack after a single arrow; one that
// doesn't continue from the last agent starts again from whoever made it, set off by a thin divider.
function Chain({ strand, peek, onPeek }: { strand: Strand; peek: string | undefined; onPeek: (id: string) => void }): ReactNode {
  const parts: ReactNode[] = []
  const items = strand.items
  let prevTo: string | undefined
  for (let i = 0; i < items.length; ) {
    const from = items[i]!.from
    let n = 1
    while (items[i + n]?.from === from) n++
    const group = items.slice(i, i + n)
    if (from !== prevTo) {
      if (prevTo) parts.push(<span key={`gap${i}`} className="relay-gap" aria-hidden="true" />)
      parts.push(
        <span key={`from${i}`} className="relay-node relay-node--origin">
          <Face id={from} size={30} />
          <AgentName id={from} />
        </span>,
      )
    }
    parts.push(<span key={`arrow${i}`} className="relay-arrow" aria-hidden="true" />)
    const nodes = group.map((d) => <Node key={d.id} d={d} shown={peek === d.id} onPeek={() => onPeek(d.id)} />)
    parts.push(
      group.length > 1 ? (
        <span key={`split${i}`} className="relay-split">
          {nodes}
        </span>
      ) : (
        nodes[0]
      ),
    )
    prevTo = group[group.length - 1]!.to
    i += n
  }
  return <div className="relay-chain">{parts}</div>
}

function AgentName({ id }: { id: string }): ReactNode {
  return <span className="relay-node__name">{useAgent(id).name}</span>
}

function Peek({ d }: { d: Delegation }): ReactNode {
  const where = useStore((s) => s.conversations.find((c) => c.id === d.conversationId))
  const from = useAgent(d.from)
  const to = useAgent(d.to)
  const state = d.state === 'open' ? L('trabalhando', 'working') : d.state === 'done' ? L('pronto', 'done') : d.state === 'cancelled' ? L('cancelado', 'cancelled') : L('não terminou', 'did not finish')
  const answer = d.state !== 'open' ? d.originThreadId : undefined
  return (
    <div className="relay-peek">
      <div>
        <b>
          {from.name} → {to.name}
        </b>{' '}
        · {state}
        {where && <span className="relay-peek__where"> · {where.kind === 'dm' ? L('na DM', 'in the DM') : `#${where.name}`}</span>}
      </div>
      <div className="relay-peek__text">{d.text}</div>
      <div className="relay-peek__acts">
        <button className="link" onClick={() => goToThread(d)}>
          {L('Abrir a thread', 'Open the thread')}
        </button>
        {answer && (
          <button className="link" onClick={() => openThread(answer)}>
            {L('Ver a resposta', 'See the answer')}
          </button>
        )}
      </div>
    </div>
  )
}

const PILL = {
  open: { tone: 'is-live', text: () => L('em andamento', 'in progress') },
  failed: { tone: 'is-warn', text: () => L('não terminou', 'did not finish') },
  done: { tone: 'is-done', text: () => L('pronto', 'done') },
  cancelled: { tone: '', text: () => L('cancelado', 'cancelled') },
} as const

function Topic({ strand, peek, onPeek }: { strand: Strand; peek: string | undefined; onPeek: (id: string) => void }): ReactNode {
  const pill = PILL[strand.state]
  const shown = strand.items.find((d) => d.id === peek)
  return (
    <div className={`relay-topic ${strand.state === 'cancelled' ? 'is-off' : ''}`}>
      <div className="relay-topic__head">
        <span className="relay-topic__name">{strand.subject}</span>
        <span className={`request-note__state ${pill.tone}`}>
          <i />
          {pill.text()}
        </span>
        {strand.state === 'open' && strand.items.some((d) => d.state === 'failed') && (
          <span className="request-note__state is-warn">
            <i />
            {L('uma parte não terminou', 'a part did not finish')}
          </span>
        )}
      </div>
      <Chain strand={strand} peek={peek} onPeek={onPeek} />
      {shown && <Peek d={shown} />}
    </div>
  )
}

export function RequestRelay({ delegations, renderApproval }: { delegations: Delegation[]; renderApproval: (a: Approval) => ReactNode }): ReactNode {
  const [path, setPath] = useState(false)
  const [peek, setPeek] = useState<string>()
  const [cancelledShown, setCancelledShown] = useState(false)
  const relay = relayOf(delegations)
  const { counts } = relay
  const togglePeek = (id: string): void => setPeek((p) => (p === id ? undefined : id))
  // One row per thread. Every thread waiting on the person shows; of the rest, two at most, so the top stays one glance.
  const byThread = new Map<string, Delegation[]>()
  for (const d of relay.open) {
    const key = `${d.conversationId}:${d.threadId ?? d.rootId}`
    byThread.set(key, [...(byThread.get(key) ?? []), d])
  }
  const threads = [...byThread.values()]
  const waits = (ds: Delegation[]): boolean => ds.some((d) => d.asking || d.approval)
  const waiting = threads.filter(waits)
  const shownNow = [...waiting, ...threads.filter((ds) => !waits(ds)).slice(0, Math.max(0, 2 - waiting.length))]
  const moreNow = relay.open.length - shownNow.reduce((n, ds) => n + ds.length, 0)
  const live = relay.strands.filter((s) => s.state !== 'cancelled')
  const cancelled = relay.strands.filter((s) => s.state === 'cancelled')
  const topics = relay.strands.length
  const rest = !relay.open.length
  return (
    <div className="relay">
      {relay.open.length > 0 && (
        <>
          {shownNow.map((ds) => (
            <NowRow key={ds[0]!.id} ds={ds} renderApproval={renderApproval} />
          ))}
          {moreNow > 0 && (
            <button className="relay-more" onClick={() => setPath(true)}>
              {moreNow === 1 ? L('+1 trabalhando', '+1 working') : L(`+${moreNow} trabalhando`, `+${moreNow} working`)}
            </button>
          )}
        </>
      )}
      {/* At rest the card is this one line: a mark, how many came back, and the path. */}
      <div className={`relay-sum ${rest ? 'relay-sum--rest' : ''}`}>
        {rest && (
          <span className={`relay-sum__mark ${counts.failed ? 'is-warn' : ''}`} aria-hidden="true">
            {counts.failed ? '!' : <Icon name="check" size={12} />}
          </span>
        )}
        <span className="relay-sum__text">
          {rest && !counts.failed ? (
            <>
              <b>{L(counts.done === 1 ? '1 pronto' : `${counts.done} prontos`, `${counts.done} done`)}</b> · {L(topics === 1 ? '1 assunto' : `${topics} assuntos`, topics === 1 ? '1 topic' : `${topics} topics`)}
            </>
          ) : (
            <>
              <b>{L(counts.done === 1 ? '1 pronto' : `${counts.done} prontos`, `${counts.done} done`)}</b> {L('de', 'of')} {counts.total} · {L(topics === 1 ? '1 assunto' : `${topics} assuntos`, topics === 1 ? '1 topic' : `${topics} topics`)}
              {counts.failed > 0 && <span className="relay-sum__warn"> · {L(counts.failed === 1 ? '1 não terminou' : `${counts.failed} não terminaram`, `${counts.failed} did not finish`)}</span>}
            </>
          )}
        </span>
        {!rest && (
          <span className="relay-bar" aria-hidden="true">
            {[...delegations].filter((d) => d.state !== 'cancelled').sort((a, b) => a.createdAt - b.createdAt).map((d) => (
              <span key={d.id} className={MARK[d.state]} />
            ))}
          </span>
        )}
        <button className="relay-toggle" aria-expanded={path} onClick={() => setPath((v) => !v)}>
          {path ? L('Esconder o caminho', 'Hide the path') : L('Ver o caminho', 'See the path')}
          <Icon name="chevron" size={12} />
        </button>
      </div>
      {path && (
        <div className="relay-path">
          {live.map((s) => (
            <Topic key={s.id} strand={s} peek={peek} onPeek={togglePeek} />
          ))}
          {cancelled.length > 0 &&
            (cancelledShown ? (
              cancelled.map((s) => <Topic key={s.id} strand={s} peek={peek} onPeek={togglePeek} />)
            ) : (
              <div className="relay-folded">
                <button className="link" onClick={() => setCancelledShown(true)}>
                  {cancelled.length === 1 ? L('Mostrar 1 assunto cancelado', 'Show 1 cancelled topic') : L(`Mostrar ${cancelled.length} assuntos cancelados`, `Show ${cancelled.length} cancelled topics`)}
                </button>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
