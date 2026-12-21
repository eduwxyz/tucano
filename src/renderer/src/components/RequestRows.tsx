import { memo, useMemo, useState, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { L, locale } from '../../../shared/lang'
import { saidAt, type Agent, type Delegation, type Message } from '../../../shared/types'
import { agentById, isMine, openThread, useStore, type State } from '../store'
import { safeUrl } from '../links'
import { AgentAvatar, Icon, MeAvatar, ago, time } from './ui'
import { localLinkFor } from './LocalLink'
import { DelegationActions } from './DelegationActions'

// How a request stands, in the words people read ("under way", "done"): the line under a request and the chip on its row.
export function requestState(d: Delegation | undefined): { tone: string; text: string } | null {
  if (!d) return null
  if (d.state === 'open') return d.asking ? { tone: 'is-warn', text: L('ui.requestRows.waitingForAnAnswer') } : { tone: 'is-live', text: L('ui.requestRows.underWay') }
  if (d.state === 'done') return { tone: 'is-done', text: L('ui.requestRows.done') }
  if (d.state === 'cancelled') return { tone: '', text: L('ui.requestRows.cancelled') }
  // It said why it couldn't (cant_do): that, not a bare "didn't finish".
  if (d.blocked) return { tone: 'is-bad', text: `${L('ui.requestRows.couldntDoIt')} · ${d.blocked}` }
  return { tone: 'is-warn', text: L('ui.requestRows.didNotFinish') }
}

// A request one agent wrote another reads as a folded line where it sits, not as that agent talking: in a DM
// (where it came in), and in a channel or a thread too, where its whole brief in the asker's words was most
// of what a person had to read. Anything else (an ordinary message): false.
export function isRequestRow(s: State, message: Message): boolean {
  const at = message.run?.delegation
  if (!at || at.rootId !== message.id || message.author.kind !== 'agent' || at.back) return false
  const conv = s.conversations.find((c) => c.id === message.conversationId)
  if (conv?.kind === 'dm') return conv.members[0] !== message.author.id
  return !!conv && message.author.id !== at.to
}

const clock = (at: number): string => new Date(at).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const DONE_WHEN = /\n\n\*\*(Pronto quando|Done when):\*\* [^\n]*/
const LEAD = /^@\S+?, (um pedido|a request):\s*/
const DUE = /\n\n\*\*(Prazo|By):\*\* [^\n]*\s*$/

const Face = ({ agent, size }: { agent: Agent | undefined; size: number }): ReactNode => (agent ? <AgentAvatar agent={agent} size={size} still /> : <MeAvatar initials="A" size={size} />)

// A request as one folded line: who asked whom, how it stands, the start of what was asked. Open, the whole of it
// and a way to the thread where it is answered. `replies`: that thread's messages.
// `inThread`: it sits inside a thread, where the work it asked for goes on right below it.
export const RequestRow = memo(function RequestRow({ message, replies, inThread = false }: { message: Message; replies: Message[]; inThread?: boolean }): ReactNode {
  const at = message.run?.delegation
  const d = useStore((s) => (at ? s.delegations.find((x) => x.id === at.id) : undefined))
  const asker = useStore((s) => (message.author.kind === 'agent' ? agentById(s, message.author.id) : undefined))
  const asked = useStore((s) => (at ? agentById(s, at.to) : undefined))
  const you = useStore((s) => s.you)
  const threadOpen = useStore((s) => s.panel?.kind === 'thread' && s.panel.id === message.id)
  const seen = useStore((s) => s.threadSeen[message.id] ?? 0)
  const [open, setOpen] = useState(false)
  const links = useMemo(() => ({ a: localLinkFor(message.id) }), [message.id])

  // The same count the thread link under a message makes: replies that ended, from others, after I last had the thread open.
  const done = replies.filter((m) => m.author.kind !== 'system' && m.run?.status !== 'working')
  const fresh = threadOpen ? 0 : done.filter((m) => !isMine({ you }, m.author) && saidAt(m) > seen).length

  const askerName = asker?.name ?? L('ui.requestRows.agent')
  const askedName = asked?.name ?? L('ui.requestRows.agent')
  const state = requestState(d)
  const due = d?.dueAt
  // The deadline has its own place on the row, so the line that repeats it leaves the text.
  const body = useMemo(() => {
    const clean = message.text.replace(LEAD, '').replace(DONE_WHEN, '')
    const text = (due ? clean.replace(DUE, '') : clean).trim()
    return text || message.text
  }, [message.text, due])
  const summary = body.replace(/^\s*[-*•]\s+/gm, '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim()

  // A request still going shows its deadline; one that ended, how long ago.
  const when = d && d.state !== 'open' ? ago(d.endedAt ?? message.at) : due ? L('ui.requestRows.dueClock', { clock: clock(due) }) : ago(message.at)
  const label = done.length === 0 ? L('ui.requestRows.openTheThread') : done.length === 1 ? L('ui.requestRows.seeTheReply') : L('ui.requestRows.seeTheDonecountReplies', { doneCount: done.length })
  const back = asker ? L('ui.requestRows.answerGoesBackToAskername', { askerName }) : L('ui.requestRows.answerGoesBackToWhoeverAsked')

  return (
    <div className={`request-row ${open ? 'is-open' : ''}`} data-id={message.id}>
      <button className="request-row__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="request-row__faces" aria-hidden="true">
          <Face agent={asker} size={20} />
          <span className="request-row__arrow">
            <Icon name="chevron" size={11} />
          </span>
          <Face agent={asked} size={20} />
        </span>
        <span className="request-row__main">
          <span className="request-row__who">
            <b>{L('ui.requestRows.askernameAskedAskedname', { askerName, askedName })}</b>
            <span className="msg__time">{time(saidAt(message))}</span>
            {state && (
              <span className={`request-note__state ${state.tone}`}>
                <i />
                {state.text}
              </span>
            )}
          </span>
          <span className="request-row__sum">{summary}</span>
        </span>
        <span className="request-row__side">
          {fresh > 0 && <span className="request-row__new">{fresh === 1 ? L('ui.requestRows.n1New') : L('ui.requestRows.freshNew', { fresh })}</span>}
          <span className="request-row__when">{when}</span>
          <span className="request-row__chev" aria-hidden="true">
            <Icon name="chevron" size={14} />
          </span>
        </span>
      </button>
      <DelegationActions delegation={d} />
      {open && (
        <div className="request-row__body">
          <div className="request-row__text md">
            <Markdown urlTransform={safeUrl} remarkPlugins={[remarkGfm]} components={links}>
              {body}
            </Markdown>
          </div>
          <div className="request-row__acts">
            {!inThread && (
              <button className="btn btn--primary btn--sm" onClick={() => openThread(at?.rootId ?? message.id)}>
                {label}
              </button>
            )}
            <span className="request-row__hint">{due ? `${back} · ${L('ui.requestRows.dueClock', { clock: clock(due) })}` : back}</span>
          </div>
        </div>
      )}
    </div>
  )
})

