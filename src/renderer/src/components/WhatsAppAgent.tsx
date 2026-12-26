// An agent's page, "Canais e skills": where this agent answers on WhatsApp. The same rows as the number's
// "Quem pode usar" in Configurações › Celular, seen from the agent: each number, the contacts this agent has
// there and how it answers each. Numbers are linked only in Configurações; here contacts are added, changed
// and taken off. It reads and saves through admin-only calls, so the page shows it to admins only.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import { ALL_CHATS, isGroupChat, pausesOnHuman, type WhatsAppAccess, type WhatsAppChat, type WhatsAppNumber, type WhatsAppState, type WhatsAppWake } from '../../../shared/whatsapp'
import { call } from '../rpc'
import { amOwner, navigate, setTab, useStore, type Agent } from '../store'
import { Section } from './Pages'
import { ChatPicker } from './WhatsAppAdd'
import { AloneWarning, ChatWho, errText, holderName, levelOf, ModeChoice, modeOf, phoneText, StatusTag, WaIcon, WakeChoice, type AccessMode } from './WhatsAppParts'
import { Icon } from './ui'

export function AgentWhatsApp({ agent }: { agent: Agent }): ReactNode {
  const rev = useStore((s) => s.whatsappRev)
  const agents = useStore((s) => s.agents)
  const owner = useStore(amOwner)
  const [state, setState] = useState<WhatsAppState | null>(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [pickOn, setPickOn] = useState<string | null>(null)
  const seq = useRef(0)

  // The latest answer wins: two reads in a row can come back in the other order.
  const load = useCallback(async (): Promise<void> => {
    const mine = ++seq.current
    try {
      const next = await call('whatsappState')
      if (mine !== seq.current) return
      setState(next)
      setLoadError('')
    } catch (e) {
      if (mine === seq.current) setLoadError(errText(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [rev, load])

  // The newest copy: every change starts from it, and saves go one after another, so a second change is
  // built on what the first one left.
  const latest = useRef(state)
  latest.current = state
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const replace = (n: WhatsAppNumber): void => {
    const next = latest.current ? { ...latest.current, numbers: latest.current.numbers.map((x) => (x.id === n.id ? n : x)) } : latest.current
    latest.current = next
    setState(next)
  }
  // The whole list of the number is saved, as Configurações does. A refusal reads the number again and says why.
  const save = (numberId: string, edit: (rows: WhatsAppAccess[]) => WhatsAppAccess[], names: WhatsAppChat[] = []): Promise<void> => {
    const step = async (): Promise<void> => {
      const n = latest.current?.numbers.find((x) => x.id === numberId)
      if (!n) return
      const access = edit(n.access)
      replace({ ...n, access, chats: [...n.chats.filter((c) => !names.some((x) => x.id === c.id)), ...names] })
      try {
        replace(await call('whatsappSetAccess', { id: numberId, access }))
      } catch (e) {
        void load()
        throw e
      }
    }
    const run = queue.current.then(step, step)
    queue.current = run.catch(() => undefined)
    return run
  }
  const go = (p: Promise<void>): void => {
    setError('')
    p.catch((e: unknown) => setError(errText(e)))
  }

  const title = L('ui.whatsAppAgent.whereItAnswersOnWhatsapp')
  const help = (
    <>
      <p>{L('ui.whatsAppAgent.agentAnswersAsYouFromYour')}</p>
      <p>{L('ui.whatsAppAgent.eachConversationHasOneAgent')}</p>
      <p>{L('ui.whatsAppAgent.inAGroupTheAgentIsCalled')}</p>
    </>
  )
  if (!state)
    return loadError ? (
      <Section title={title} help={help}>
        <p className="note note--error" role="alert">{loadError}</p>
        <button className="btn btn--sm" onClick={() => void load()}>{L('ui.whatsApp.tryAgain')}</button>
      </Section>
    ) : null

  if (state.numbers.length === 0)
    return (
      <Section title={title} help={help}>
        <p className="muted small">
          {L('ui.whatsAppAgent.noWhatsappNumberLinkedYet')}{' '}
          {owner && (
            <button className="link" onClick={() => (setTab('settings', 'conexoes'), navigate({ kind: 'settings' }))}>
              {L('ui.whatsAppAgent.linkOneInSettingsPhone')}
            </button>
          )}
        </p>
      </Section>
    )

  // The numbers this agent already uses first.
  const uses = (n: WhatsAppNumber): boolean => n.access.some((a) => a.agentId === agent.id)
  const numbers = [...state.numbers.filter(uses), ...state.numbers.filter((n) => !uses(n))]
  const picking = pickOn ? state.numbers.find((n) => n.id === pickOn) : undefined
  return (
    <Section title={title} help={help}>
      {error && <p className="note note--error" role="alert">{error}</p>}
      {numbers.map((n) => {
        const rows = n.access.filter((a) => a.agentId === agent.id)
        const ordered = [...rows.filter((r) => r.chat === ALL_CHATS), ...rows.filter((r) => r.chat !== ALL_CHATS)]
        const same = (x: WhatsAppAccess, chat: string): boolean => x.agentId === agent.id && x.chat === chat
        return (
          <div className="wa-agent" key={n.id} data-number={n.id}>
            <div className="wa-agent__head">
              <span className={`wa-mark wa-mark--sm ${n.status === 'disconnected' ? 'wa-mark--off' : ''}`}><WaIcon size={16} /></span>
              <div className="grow">
                <strong>{n.name}</strong> {n.phone && <span className="muted small">{phoneText(n.phone)}</span>}
              </div>
              <StatusTag n={n} />
              <button className="btn btn--sm btn--ghost" onClick={() => setPickOn(n.id)}>
                <Icon name="plus" size={14} />
                {n.kind === 'cloud' ? L('ui.whatsAppAgent.addContact') : L('ui.whatsAppAgent.addContactOrGroup')}
              </button>
            </div>
            {ordered.length === 0 ? (
              <p className="wa-chat muted small">{n.kind === 'cloud' ? L('ui.whatsAppAgent.noContactOnThisNumberYet') : L('ui.whatsAppAgent.noContactOrGroupOnThisNumberYet')}</p>
            ) : (
              ordered.map((a) => (
                <ContactRow
                  key={a.chat}
                  n={n}
                  a={a}
                  holder={holderName(n.access, agents, agent.id, a.chat)}
                  onMode={(mode) => go(save(n.id, (cur) => cur.map((r) => (same(r, a.chat) ? { ...r, ...levelOf(mode) } : r))))}
                  onWake={(wake) => go(save(n.id, (cur) => cur.map((r) => (same(r, a.chat) ? { ...r, wake } : r))))}
                  onRemove={() => go(save(n.id, (cur) => cur.filter((r) => !same(r, a.chat))))}
                />
              ))
            )}
            {ordered.some((a) => pausesOnHuman([a], a.chat)) && (
              <p className="wa-chat muted small">
                <Icon name="clock" size={13} />
                {n.settings.pauseOnHumanMin > 0
                  ? L('ui.whatsAppAgent.ifYouAnswerFromThePhoneName', { name: agent.name, pauseOnHumanMin: n.settings.pauseOnHumanMin })
                  : L('ui.whatsAppAgent.ifYouAnswerFromThePhoneName2', { name: agent.name })}
              </p>
            )}
          </div>
        )
      })}
      {picking && <ChatPicker n={picking} agent={agent} mode="ask" onClose={() => setPickOn(null)} onSubmit={(rows, names) => save(picking.id, (cur) => [...cur, ...rows], names)} />}
    </Section>
  )
}

function ContactRow({ n, a, holder, onMode, onWake, onRemove }: { n: WhatsAppNumber; a: WhatsAppAccess; holder?: string; onMode: (mode: AccessMode) => void; onWake: (wake: WhatsAppWake) => void; onRemove: () => void }): ReactNode {
  const all = a.chat === ALL_CHATS
  const chat = all ? undefined : n.chats.find((c) => c.id === a.chat)
  const name = all ? L('ui.whatsAppParts.everyConversation') : (chat?.name ?? L('ui.whatsAppParts.unnamedConversation'))
  const paused = chat?.pausedUntil && chat.pausedUntil > Date.now() ? new Date(chat.pausedUntil).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : undefined
  const sub = all ? L('ui.whatsAppParts.whoeverWritesToThisNumber') : isGroupChat(a.chat) ? L('ui.whatsAppParts.group') : phoneText(chat?.phone)
  return (
    <div className="wa-chat" data-chat={a.chat}>
      <div className="wa-chat__who">
        <ChatWho chat={chat} all={all} />
        <div className="grow">
          <strong className="wa-chat__name">{name}</strong>
          {sub && <div className="muted small">{sub}</div>}
          {holder && <div className="muted small">{L('ui.whatsAppParts.answeredByHolder', { holder })}</div>}
          {paused && <div className="muted small">{L('ui.whatsAppAgent.youAnsweredFromThePhoneQuiet', { paused })}</div>}
        </div>
      </div>
      <div className="wa-chat__ctl">
        <WakeChoice a={a} onChange={onWake} />
        <ModeChoice value={modeOf(a)} holder={holder} onChange={onMode} />
        <button className="icon-btn icon-btn--sm" title={L('ui.whatsAppParts.removeThisConversation')} aria-label={L('ui.whatsAppParts.removeThisConversation')} onClick={onRemove}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <AloneWarning n={n} a={a} />
    </div>
  )
}
