// Pedidos ao Tuca: every request made to the Tuca, newest first, and one of them open as a plain
// conversation (no channel bar, members or summary). Any other conversation opened from Leve (an
// agent's, where a card pointed) opens the same way.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { isTeam } from '../../../../shared/types'
import { markRead, messagesIn, navigate, useStore } from '../../store'
import { lastSaid, tucaConversations, tucaOf, tucaTitle } from '../../tuca-conversations'
import { Composer, MessageList } from '../Conversation'
import { AgentAvatar, Icon, TucaMark } from '../ui'
import { Back, PageHead } from './Leve'
import { askTuca } from './Home'
import { ago } from './leve-data'
import { useNow } from './hooks'

export function Requests(): ReactNode {
  const list = useStore((s) => tucaConversations(s).map((c) => ({ id: c.id, title: tucaTitle(s, c), at: lastSaid(s, c), unread: c.unread ?? 0 })))
  const now = useNow()
  const [text, setText] = useState('')
  return (
    <div className="lv-page lv-narrow">
      <PageHead title={L('Pedidos ao Tuca', 'Requests to Tuca')} lead={L('Você pede, o Tuca passa pra quem do time faz.', 'You ask, Tuca passes it to whoever on the team does it.')} />
      <form
        className="lv-ask__box"
        onSubmit={(e) => {
          e.preventDefault()
          void askTuca(text)
        }}
      >
        <TucaMark size={28} />
        <label className="sr-only" htmlFor="lv-new">
          {L('Novo pedido', 'New request')}
        </label>
        <input id="lv-new" value={text} placeholder={L('Um pedido novo, do seu jeito', 'A new request, your way')} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="lv-ask__go" aria-label={L('Enviar', 'Send')} disabled={!text.trim()}>
          <Icon name="up" size={16} />
        </button>
      </form>
      {list.length === 0 ? (
        <p className="lv-calm">{L('Nenhum pedido ainda. O primeiro começa aqui em cima.', 'No requests yet. The first one starts up here.')}</p>
      ) : (
        <div className="lv-card lv-rows">
          {list.map((c) => (
            <button key={c.id} className="lv-row" onClick={() => navigate({ kind: 'conversation', id: c.id })}>
              <span className="lv-row__text">
                <strong>{c.title}</strong>
                <span>{c.at ? ago(c.at, now) : ''}</span>
              </span>
              {c.unread > 0 && <span className="lv-badge">{c.unread}</span>}
              <Icon name="chevron" size={13} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function LeveConversation({ id, focus }: { id: string; focus?: string }): ReactNode {
  const conv = useStore((s) => s.conversations.find((c) => c.id === id))
  const messages = useStore((s) => messagesIn(s, id))
  const tuca = useStore(tucaOf)
  const isTuca = useStore((s) => !!conv && conv.kind === 'dm' && conv.name === tucaOf(s)?.id)
  const title = useStore((s) => (conv ? (isTuca ? tucaTitle(s, conv) : conv.kind === 'dm' ? (s.agents.find((a) => conv.members.includes(a.id))?.name ?? conv.name) : conv.name) : ''))
  const members = useStore((s) => s.agents.filter((a) => conv?.members.includes(a.id) && (isTeam(a) || a.kind === 'tuca')))
  const lead = members.find((a) => a.kind !== 'tuca') ?? tuca
  useEffect(() => markRead(id), [id, messages.length])
  if (!conv)
    return (
      <div className="lv-page lv-narrow">
        <Back to={{ kind: 'pedidos' }} label={L('Pedidos', 'Requests')} />
        <p className="lv-calm">{L('Essa conversa não existe mais.', 'This conversation no longer exists.')}</p>
      </div>
    )
  return (
    <div className="lv-chat">
      <header className="lv-chat__head">
        <Back to={isTuca ? { kind: 'pedidos' } : { kind: 'home' }} label={isTuca ? L('Pedidos', 'Requests') : L('Início', 'Home')} />
        <div className="lv-chat__title">
          {isTuca || !lead ? <TucaMark size={26} /> : <AgentAvatar agent={lead} size={26} still />}
          <span>{title}</span>
        </div>
      </header>
      <div className="lv-chat__body">
        <MessageList messages={messages} conversationId={id} focus={focus} />
      </div>
      <div className="lv-chat__compose">
        <Composer conversationId={id} members={members.length ? members : tuca ? [tuca] : []} placeholder={L('Responda ou peça mais alguma coisa', 'Reply or ask for something else')} />
      </div>
    </div>
  )
}
