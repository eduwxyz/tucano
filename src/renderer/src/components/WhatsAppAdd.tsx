// WhatsApp for agents, the two windows over a number's screen: adding a number, and choosing
// which conversations an agent may use.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ALL_CHATS, DESCRIPTION_MAX, isGroupChat, NAME_MAX, phoneChat, phoneDigits, type WhatsAppAccess, type WhatsAppChat, type WhatsAppCloudInput, type WhatsAppKind, type WhatsAppNumber } from '../../../shared/whatsapp'
import { call } from '../rpc'
import { useStore, type Agent } from '../store'
import { Modal } from './Modal'
import { BanRisk, ChatWho, errText, holderName, levelOf, ModeChoice, phoneText, type AccessMode } from './WhatsAppParts'
import { AgentAvatar, Icon, ago } from './ui'

// ---------- adding a number ----------

const EMPTY_KEYS: WhatsAppCloudInput = { phoneId: '', wabaId: '', token: '', appSecret: '' }

// A name and what it is for, and how the number is linked: by QR code (its screen then shows the code to
// scan), or on Meta's official API (its keys are checked with Meta before it is added).
export function AddNumber({ onClose, onAdded }: { onClose: () => void; onAdded: (n: WhatsAppNumber) => void }): ReactNode {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState<WhatsAppKind>('qr')
  const [keys, setKeys] = useState<WhatsAppCloudInput>(EMPTY_KEYS)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const filled = kind === 'qr' || Object.values(keys).every((v) => v.trim())
  const ready = name.trim().length > 0 && filled
  const key = (k: keyof WhatsAppCloudInput, v: string): void => setKeys((cur) => ({ ...cur, [k]: v }))

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      const cloud: WhatsAppCloudInput = { phoneId: keys.phoneId.trim(), wabaId: keys.wabaId.trim(), token: keys.token.trim(), appSecret: keys.appSecret.trim() }
      onAdded(await call('whatsappAdd', { number: { name: name.trim(), description: description.trim(), kind, ...(kind === 'cloud' ? { cloud } : {}) } }))
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }

  const fields: { k: keyof WhatsAppCloudInput; label: string; secret?: boolean }[] = [
    { k: 'phoneId', label: 'Phone number ID' },
    { k: 'wabaId', label: 'WhatsApp Business Account ID' },
    { k: 'token', label: L('ui.whatsAppAdd.permanentAccessTokenSystem'), secret: true },
    { k: 'appSecret', label: L('ui.whatsAppAdd.appSecret'), secret: true }
  ]

  return (
    <Modal usage="whatsapp" title={L('ui.whatsAppAdd.addANumber')} onClose={busy ? () => undefined : onClose} className="wa-modal">
      <form className="wa-modal__body" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field__label">{L('ui.whatsAppAdd.name')}</span>
          <input autoFocus value={name} maxLength={NAME_MAX} placeholder={L('ui.whatsAppAdd.eGSupport')} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{L('ui.whatsAppAdd.whatItsForTheAgentsReadThis')}</span>
          <textarea rows={2} value={description} maxLength={DESCRIPTION_MAX} placeholder={L('ui.whatsAppAdd.eGSupportForStudentsAndClass')} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <span className="field__label wa-modal__label">{L('ui.whatsAppAdd.howToLinkIt')}</span>
        <div className="wa-opts" role="radiogroup" aria-label={L('ui.whatsAppAdd.howToLinkIt')}>
          <button type="button" role="radio" aria-checked={kind === 'qr'} className={`wa-opt ${kind === 'qr' ? 'is-on' : ''}`} onClick={() => setKind('qr')}>
            <strong>{L('ui.whatsAppAdd.qrCode')}</strong>
            <span className="muted small">{L('ui.whatsAppAdd.whatsappAlreadyOnAPhoneLinked')}</span>
          </button>
          <button type="button" role="radio" aria-checked={kind === 'cloud'} className={`wa-opt ${kind === 'cloud' ? 'is-on' : ''}`} onClick={() => setKind('cloud')}>
            <strong>{L('ui.whatsAppAdd.metasOfficialApi')}</strong>
            <span className="muted small">{L('ui.whatsAppAdd.numberOnTheWhatsappBusiness')}</span>
          </button>
        </div>

        {kind === 'cloud' ? (
          <>
            <ol className="small steps-list wa-steps">
              <li>{L('ui.whatsAppAdd.inMetaForDevelopersCreate')}</li>
              <li>{L('ui.whatsAppAdd.inWhatsappApiSetupCopyThe')}</li>
              <li>{L('ui.whatsAppAdd.inBusinessSettingsSystem')}</li>
              <li>{L('ui.whatsAppAdd.inTheAppsSettingsBasicCopy')}</li>
              <li>{L('ui.whatsAppAdd.inWhatsappConfigurationUnder')}</li>
            </ol>
            <div className="wa-keys">
              {fields.map((f) => (
                <label className="field" key={f.k}>
                  <span className="field__label">{f.label}</span>
                  <input type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} value={keys[f.k]} onChange={(e) => key(f.k, e.target.value)} />
                </label>
              ))}
            </div>
            <p className="hint">
              <Icon name="shield" size={13} />
              {L('ui.whatsAppAdd.tucanoChecksTheKeysWithMeta')}
            </p>
            <p className="hint hint--warn">
              <Icon name="hand" size={13} />
              {L('ui.whatsAppAdd.metasBusinessApiIsForABusiness')}
            </p>
            <p className="hint hint--warn">
              <Icon name="shield" size={13} />
              {L('ui.whatsAppAdd.tucanoTakesOverThisWhatsapp')}
            </p>
          </>
        ) : (
          <>
            <p className="hint">
              <Icon name="shield" size={13} />
              {L('ui.whatsAppAdd.afterAddingACodeShowsUpTo')}
            </p>
            <BanRisk />
          </>
        )}

        {error && <p className="note note--error" role="alert">{error}</p>}
        <div className="row wa-modal__foot">
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClose}>{L('ui.whatsAppAdd.cancel')}</button>
          <button type="submit" className="btn btn--primary" disabled={!ready || busy}>
            {busy ? (kind === 'cloud' ? L('ui.whatsAppAdd.checkingWithMeta') : L('ui.whatsAppAdd.adding')) : L('ui.whatsAppAdd.addNumber')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------- choosing conversations ----------

// How the conversations ticked here are added is chosen here too, all three ways in view. A conversation
// another agent already answers says who, and can only be added to read: one agent answers each.
export function ChatPicker({ n, agent, mode: initial = 'read', onClose, onSubmit }: {
  n: WhatsAppNumber
  agent: Agent
  mode?: AccessMode // the way picked when the window opens
  onClose: () => void
  // Saves the new rows (and the conversations' names, for the screen to show at once); throws a sentence.
  onSubmit: (rows: WhatsAppAccess[], chats: WhatsAppChat[]) => Promise<void>
}): ReactNode {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [chats, setChats] = useState<WhatsAppChat[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<AccessMode>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  // The phone's conversations arrive over time: each change to the numbers reads the list again.
  const rev = useStore((s) => s.whatsappRev)
  const known = useRef(new Map<string, WhatsAppChat>())
  const seq = useRef(0)
  const agents = useStore((s) => s.agents)
  const have = new Set(n.access.filter((a) => a.agentId === agent.id).map((a) => a.chat))
  const holderOf = (chat: string): string | undefined => holderName(n.access, agents, agent.id, chat)
  // Only reading is open where another agent answers.
  const closed = (chat: string): boolean => mode !== 'read' && holderOf(chat) !== undefined
  const pickMode = (next: AccessMode): void => {
    setMode(next)
    if (next !== 'read') setPicked((cur) => new Set([...cur].filter((id) => holderName(n.access, agents, agent.id, id) === undefined)))
  }

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    const mine = ++seq.current
    setLoadError('')
    call('whatsappChats', { id: n.id, ...(query ? { q: query } : {}) })
      .then((list) => {
        if (mine !== seq.current) return
        for (const c of list) known.current.set(c.id, c)
        setChats(list)
      })
      .catch((e: unknown) => {
        if (mine === seq.current) setLoadError(errText(e))
      })
  }, [n.id, n.status, query, attempt, rev])

  // A cloud number has no contacts list: someone is added by their phone number.
  const [phone, setPhone] = useState('')
  const [byPhone, setByPhone] = useState<WhatsAppChat[]>([])
  const phoneOk = phoneDigits(phone)
  const addPhone = (): void => {
    if (!phoneOk) return
    const id = phoneChat(phoneOk)
    const c: WhatsAppChat = known.current.get(id) ?? { id, name: `+${phoneOk}`, phone: phoneOk }
    known.current.set(id, c)
    setByPhone((cur) => [c, ...cur.filter((x) => x.id !== id)])
    if (!closed(id) && !have.has(id)) setPicked((cur) => new Set([...cur, id]))
    setPhone('')
  }
  const shown = [...byPhone, ...(chats ?? []).filter((c) => !byPhone.some((x) => x.id === c.id))].filter((c) => !have.has(c.id))
  const showAll = !query && !have.has(ALL_CHATS)
  const toggle = (id: string): void => {
    if (closed(id)) return
    setPicked((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const submit = async (): Promise<void> => {
    if (!picked.size || busy) return
    setBusy(true)
    setError('')
    const rows: WhatsAppAccess[] = [...picked].map((chat) => ({ agentId: agent.id, chat, ...levelOf(mode) }))
    const names = [...picked].flatMap((id) => {
      const c = known.current.get(id)
      return c ? [c] : []
    })
    try {
      await onSubmit(rows, names)
      onClose()
    } catch (e) {
      setError(errText(e))
      setBusy(false)
    }
  }

  const count = picked.size
  const search = n.kind === 'cloud' ? L('ui.whatsAppAdd.searchAContact') : L('ui.whatsAppAdd.searchAContactOrGroup')
  const emptyText = (): string => {
    if (query) return L('ui.whatsAppAdd.nothingWithThatNameTryAnother')
    if (chats && chats.length > 0) return L('ui.whatsAppAdd.everyContactHereIsAlreadyAllowed')
    if (n.kind === 'cloud') return L('ui.whatsAppAdd.noOneHasWrittenYetAddSomeone')
    if (n.status !== 'connected') return L('ui.whatsAppAdd.thisNumberIsntConnectedYet')
    return L('ui.whatsAppAdd.noConversationHasShownUp')
  }

  return (
    <Modal usage="whatsapp" title={L('ui.whatsAppAdd.allowConversationsForName', { name: agent.name })} onClose={busy ? () => undefined : onClose} className="wa-modal">
      <div className="wa-modal__body wa-picker">
        <div className="wa-picker__agent">
          <AgentAvatar agent={agent} size={24} still />
          <span className="muted small">{L('ui.whatsAppAdd.nameWillOnlySeeWhatYouTick', { name: agent.name })}</span>
        </div>
        {n.kind === 'cloud' && (
          <div className="row wa-byphone">
            <input
              className="grow"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={phone}
              placeholder={L('ui.whatsAppAdd.phoneWithCountryAndAreaCode')}
              aria-label={L('ui.whatsAppAdd.addByPhoneNumber')}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d+ ()-]/g, '').slice(0, 24))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addPhone()
                }
              }}
            />
            <button type="button" className="btn" disabled={!phoneOk} onClick={addPhone}>{L('ui.whatsAppAdd.addByPhoneNumber')}</button>
          </div>
        )}
        <input autoFocus={n.kind !== 'cloud'} type="search" value={q} placeholder={search} aria-label={search} onChange={(e) => setQ(e.target.value)} />

        <div className="member-list wa-picker__list">
          {showAll && (
            <button type="button" className={`member ${picked.has(ALL_CHATS) ? 'is-on' : ''}`} aria-pressed={picked.has(ALL_CHATS)} disabled={closed(ALL_CHATS)} onClick={() => toggle(ALL_CHATS)}>
              <span className="member__check">{picked.has(ALL_CHATS) && <Icon name="check" size={12} />}</span>
              <ChatWho all />
              <span className="member__text grow">
                <strong>{L('ui.whatsAppAdd.everyConversation')}</strong>
                <span className="muted small">{n.kind === 'cloud' ? L('ui.whatsAppAdd.whoeverWritesToTheNumber') : L('ui.whatsAppAdd.whoeverWritesGroupsApart')}</span>
              </span>
              <Answered name={holderOf(ALL_CHATS)} />
            </button>
          )}
          {shown.map((c) => (
            <button type="button" key={c.id} className={`member ${picked.has(c.id) ? 'is-on' : ''}`} aria-pressed={picked.has(c.id)} disabled={closed(c.id)} onClick={() => toggle(c.id)}>
              <span className="member__check">{picked.has(c.id) && <Icon name="check" size={12} />}</span>
              <ChatWho chat={c} />
              <span className="member__text grow">
                <strong className="wa-chat__name">{c.name}</strong>
                {(c.phone || c.lastAt || isGroupChat(c.id)) && <span className="muted small">{[isGroupChat(c.id) ? L('ui.whatsAppParts.group') : phoneText(c.phone), c.lastAt ? ago(c.lastAt) : ''].filter(Boolean).join(' · ')}</span>}
              </span>
              <Answered name={holderOf(c.id)} />
            </button>
          ))}
          {chats === null && !loadError && (
            <p className="wa-picker__note muted small"><span className="spinner wa-inline-spinner" />{L('ui.whatsAppAdd.lookingForTheConversations')}</p>
          )}
          {loadError && (
            <div className="wa-picker__note note note--error">
              <p>{loadError}</p>
              <button className="btn btn--sm" onClick={() => setAttempt((a) => a + 1)}>{L('ui.whatsAppAdd.tryAgain')}</button>
            </div>
          )}
          {chats !== null && !loadError && shown.length === 0 && !showAll && <p className="wa-picker__note muted small">{emptyText()}</p>}
        </div>

        {picked.has(ALL_CHATS) && (
          <p className="hint hint--warn">
            <Icon name="shield" size={13} />
            {L('ui.whatsAppAdd.withEveryConversationName', { name: agent.name })}
          </p>
        )}
        {mode !== 'read' && [...picked].some(isGroupChat) && (
          <p className="hint">
            <Icon name="users" size={13} />
            {L('ui.whatsAppAdd.inAGroupNameAnswersWhenCalled', { name: agent.name })}
          </p>
        )}
        {error && <p className="note note--error" role="alert">{error}</p>}
        <div className="row row--between wa-wrap wa-modal__foot">
          <ModeChoice value={mode} onChange={pickMode} />
          <button className="btn btn--primary" disabled={count === 0 || busy} onClick={() => void submit()}>
            {busy ? L('ui.whatsAppAdd.allowing') : count === 0 ? L('ui.whatsAppAdd.tickAConversation') : L('ui.whatsAppAdd.allowCountConversations', { count })}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// Who already answers a conversation in the list, by name: there the agent being given it can only read.
function Answered({ name }: { name?: string }): ReactNode {
  return name ? <span className="tag">{L('ui.whatsAppAdd.answersName', { name })}</span> : null
}
