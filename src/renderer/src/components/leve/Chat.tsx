// Pedidos ao Tuca: every request made to the Tuca and every conversation straight with a colleague, newest first, and one of them open as a plain
// conversation (no channel bar, members or summary). Any other conversation opened from Leve (an
// agent's, where a card pointed) opens the same way.
import { useEffect, useState, type ReactNode } from 'react'
import { newestDraft } from '../../tuca-screen'
import { STORE } from '../../../../shared/store'
import { L } from '../../../../shared/lang'
import { isTeam, type Agent, type Conversation } from '../../../../shared/types'
import { amAdmin, ensureTuca, getState, markRead, messagesIn, navigate, sendMessage, useStore } from '../../store'
import { lastSaid, tucaConversations, tucaOf, tucaTitle } from '../../tuca-conversations'
import { Composer, MessageList } from '../Conversation'
import { AgentAvatar, Icon, TucaMark } from '../ui'
import { Back, PageHead } from './Leve'
import { askTuca, newRequest } from './Home'
import { ago } from './leve-data'
import { useNow } from './hooks'

export function Requests(): ReactNode {
  const list = useStore((s) => [
    ...tucaConversations(s).map((c) => {
      // Who took it, and how it stands: the first colleague the Tuca handed it to.
      const asked = s.delegations.filter((d) => d.originConversationId === c.id)
      const d = asked.find((x) => x.state === 'open') ?? asked.at(-1)
      const agent = d ? s.agents.find((a) => a.id === d.to) : undefined
      const waiting = !!d && d.state === 'open' && (!!d.asking || (!!d.approval && s.approvals.some((a) => a.id === d.approval && a.state === 'pending')))
      return { id: c.id, title: tucaTitle(s, c), at: lastSaid(s, c), unread: c.unread ?? 0, agent, state: !d ? undefined : waiting ? 'waiting' : d.state === 'open' ? 'doing' : d.state === 'done' ? 'done' : 'stopped' }
    }),
    // And what was said straight to a colleague (from its card): here too, under its name, so nothing asked is
    // anywhere but this list.
    ...directConversations(s).map((c) => ({ id: c.conv.id, title: c.agent.name, at: lastSaid(s, c.conv), unread: c.conv.unread ?? 0, agent: c.agent, state: 'direct' as const }))
  ].sort((a, b) => b.at - a.at))
  const now = useNow()
  const [text, setText] = useState('')
  return (
    <div className="lv-page">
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
              {c.agent ? <AgentAvatar agent={c.agent} size={20} still /> : <TucaMark size={20} />}
              <span className="lv-row__text">
                <strong>{c.title}</strong>
                <span>
                  {c.agent && c.state === 'doing' && L(`${c.agent.name} está fazendo · `, `${c.agent.name} is on it · `)}
                  {c.agent && c.state === 'waiting' && <b className="lv-row__wait">{L('Esperando você · ', 'Waiting for you · ')}</b>}
                  {c.agent && c.state === 'done' && L(`${c.agent.name} fez · `, `${c.agent.name} did it · `)}
                  {c.state === 'direct' && L('Conversa direta · ', 'Direct conversation · ')}
                  {c.at ? ago(c.at, now) : ''}
                </span>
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

// My conversations straight with a colleague that have something in them, the one last talked in first.
function directConversations(s: ReturnType<typeof getState>): { conv: Conversation; agent: Agent }[] {
  const tuca = tucaOf(s)
  const owner = s.people.find((p) => p.role === 'owner')?.id
  const mine = (c: Conversation): boolean => !s.you || (c.owner ?? owner ?? s.you) === s.you
  return s.conversations.flatMap((c) => {
    if (c.kind !== 'dm' || c.name === tuca?.id || !mine(c) || !(c.lastAt || (s.messages[c.id] ?? []).some((m) => m.author.kind === 'person'))) return []
    const agent = s.agents.find((a) => c.members.includes(a.id) && isTeam(a))
    return agent ? [{ conv: c, agent }] : []
  })
}

export function LeveConversation({ id, focus }: { id: string; focus?: string }): ReactNode {
  const conv = useStore((s) => s.conversations.find((c) => c.id === id))
  const messages = useStore((s) => messagesIn(s, id))
  const tuca = useStore(tucaOf)
  const isTuca = useStore((s) => !!conv && conv.kind === 'dm' && conv.name === tucaOf(s)?.id)
  const title = useStore((s) => (conv ? (isTuca ? tucaTitle(s, conv) : conv.kind === 'dm' ? (s.agents.find((a) => conv.members.includes(a.id))?.name ?? conv.name) : conv.name) : ''))
  const members = useStore((s) => s.agents.filter((a) => conv?.members.includes(a.id) && (isTeam(a) || a.kind === 'tuca')))
  // A colleague's own conversation: their face and name open their page, as a contact's do in a chat app.
  const colleague = useStore((s) => (conv?.kind === 'dm' && !isTuca ? s.agents.find((a) => conv.members.includes(a.id) && isTeam(a)) : undefined))
  useEffect(() => markRead(id), [id, messages.length])
  // The Tuca's hello opens every new request; once something was asked, it's only in the way.
  const shown = isTuca && messages.length > 1 && messages[0]?.author.kind === 'agent' && !messages[0].run ? messages.slice(1) : messages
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
        <Back to={isTuca || conv.kind === 'dm' ? { kind: 'pedidos' } : { kind: 'home' }} label={isTuca || conv.kind === 'dm' ? L('Pedidos', 'Requests') : L('Início', 'Home')} />
        {colleague ? (
          <button className="lv-chat__title lv-chat__who" title={L(`Ver ${colleague.name}: o que faz, rotinas e regras`, `See ${colleague.name}: what they do, routines and rules`)} onClick={() => navigate({ kind: 'agent', id: colleague.id, from: id })}>
            <AgentAvatar agent={colleague} size={24} still />
            <span>{title}</span>
            <Icon name="chevron" size={12} />
          </button>
        ) : (
          <div className="lv-chat__title">
            <span>{title}</span>
          </div>
        )}
        {/* A new request to the Tuca, beside this one (once this one has something asked: an empty one is
            already the new one). A colleague has one conversation per person, so this is the Tuca's alone. */}
        {isTuca && messages.some((m) => m.author.kind === 'person') && (
          <button type="button" className="lv-chat__new" onClick={newRequest}>
            <Icon name="edit" size={13} />
            {L('Nova conversa', 'New chat')}
          </button>
        )}
      </header>
      <div className="lv-chat__body">
        <MessageList messages={shown} conversationId={id} focus={focus} />
      </div>
      <div className="lv-chat__compose">
        <Composer conversationId={id} members={members.length ? members : tuca ? [tuca] : []} placeholder={colleague ? L(`Peça ou pergunte qualquer coisa pra ${colleague.name}`, `Ask ${colleague.name} anything`) : L('Responda ou peça mais alguma coisa', 'Reply or ask for something else')} plain />
      </div>
    </div>
  )
}

// Someone new for the team, made by talking to the Tuca: what you want someone to do, then his
// proposal as "O combinado com …" (leve/Draft.tsx), changed by talking and started with one click.
// The same conversation comes back until someone from it joins the team.
let making: string | undefined
const IDEAS = (): string[] => [
  L('Alguém pra cuidar das minhas contas e me avisar antes de vencer', 'Someone to look after my bills and tell me before they’re due'),
  L('Alguém pra organizar meu e-mail e a minha agenda', 'Someone to sort my email and my calendar'),
  L('Alguém pra planejar viagens e compras', 'Someone to plan trips and purchases')
]

export function NewColleague(): ReactNode {
  const [id, setId] = useState<string | undefined>(() => {
    const s = getState()
    if (!making || !s.conversations.some((c) => c.id === making)) return undefined
    return newestDraft(messagesIn(s, making))?.run?.agentDraft?.state === 'created' ? undefined : making
  })
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const tuca = useStore(tucaOf)
  const admin = useStore(amAdmin)
  const messages = useStore((s) => (id ? messagesIn(s, id) : []))
  const asked = messages.some((m) => m.author.kind === 'person')
  useEffect(() => {
    if (id) return
    ensureTuca(undefined, true)
      .then((r) => {
        making = r.conversationId
        setId(r.conversationId)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [id])
  useEffect(() => {
    if (id) markRead(id)
  }, [id, messages.length])
  const ask = (what: string): void => {
    const say = what.trim()
    if (!say || !id) return
    sendMessage(id, L(`Quero alguém novo no time: ${say}`, `I want someone new on the team: ${say}`))
    setText('')
  }
  return (
    <div className="lv-chat">
      <header className="lv-chat__head">
        <Back to={{ kind: 'home' }} label={L('Início', 'Home')} />
        <div className="lv-chat__title">
          <span>{L('Alguém novo no time', 'Someone new on the team')}</span>
        </div>
      </header>
      <div className="lv-chat__body">
        {error && <p className="lv-calm">{error}</p>}
        {id && !asked ? (
          <div className="lv-new">
            <TucaMark size={44} />
            <h1 className="lv-title lv-title--sheet">{L('Quem você quer no time?', 'Who do you want on the team?')}</h1>
            <p className="lv-lead">{L('Conte o que essa pessoa vai fazer por você. O Tuca monta e mostra o combinado antes de ela começar.', 'Say what they’ll do for you. Tuca puts them together and shows you the deal before they start.')}</p>
            <form
              className="lv-ask__box"
              onSubmit={(e) => {
                e.preventDefault()
                ask(text)
              }}
            >
              <label className="sr-only" htmlFor="lv-new-who">
                {L('O que essa pessoa vai fazer', 'What they’ll do')}
              </label>
              <input id="lv-new-who" autoFocus value={text} placeholder={L('Ex.: alguém pra me lembrar dos remédios da minha mãe', 'E.g. someone to remind me of my mom’s medicines')} onChange={(e) => setText(e.target.value)} />
              <button type="submit" className="lv-ask__go" aria-label={L('Enviar', 'Send')} disabled={!text.trim()}>
                <Icon name="up" size={16} />
              </button>
            </form>
            <div className="lv-chips">
              {IDEAS().map((idea) => (
                <button key={idea} className="lv-chip" onClick={() => ask(idea)}>
                  {idea}
                </button>
              ))}
            </div>
            {/* Or someone ready-made: the Loja (components/store), for whoever may add to the team, once it has something in it. */}
            {admin && STORE.length > 0 && (
              <p className="lv-new__store">
                {L('Ou escolha alguém pronto: ', 'Or pick someone ready-made: ')}
                <button type="button" className="lv-link" onClick={() => navigate({ kind: 'store' })}>
                  {L('veja a Loja', 'see the Store')}
                </button>
              </p>
            )}
          </div>
        ) : (
          id && <MessageList messages={messages.length > 1 && messages[0]?.author.kind === 'agent' && !messages[0].run ? messages.slice(1) : messages} conversationId={id} />
        )}
      </div>
      {id && asked && (
        <div className="lv-chat__compose">
          <Composer conversationId={id} members={tuca ? [tuca] : []} placeholder={L('Ex.: e me avisa também no domingo', 'E.g. and tell me on Sundays too')} plain />
        </div>
      )}
    </div>
  )
}
