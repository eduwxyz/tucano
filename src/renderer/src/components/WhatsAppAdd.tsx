// WhatsApp for agents, the two windows over a number's screen: adding a number, and choosing
// which conversations an agent may use.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ALL_CHATS, DESCRIPTION_MAX, NAME_MAX, type WhatsAppAccess, type WhatsAppChat, type WhatsAppCloudInput, type WhatsAppLevel, type WhatsAppNumber, type WhatsAppState } from '../../../shared/whatsapp'
import { call } from '../rpc'
import { useStore, type Agent } from '../store'
import { Modal } from './Modal'
import { ChatWho, errText } from './WhatsAppParts'
import { AgentAvatar, Icon, ago } from './ui'

// ---------- adding a number ----------

const EMPTY_KEYS: WhatsAppCloudInput = { phoneId: '', wabaId: '', token: '', appSecret: '' }

export function AddNumber({ cloud, onClose, onAdded }: { cloud: WhatsAppState['cloud']; onClose: () => void; onAdded: (n: WhatsAppNumber) => void }): ReactNode {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState<'qr' | 'cloud'>('qr')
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
      const trimmed: WhatsAppCloudInput = { phoneId: keys.phoneId.trim(), wabaId: keys.wabaId.trim(), token: keys.token.trim(), appSecret: keys.appSecret.trim() }
      const n = await call('whatsappAdd', { number: { name: name.trim(), description: description.trim(), kind, ...(kind === 'cloud' ? { cloud: trimmed } : {}) } })
      onAdded(n)
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }

  const fields: { k: keyof WhatsAppCloudInput; label: string; where: string; secret?: boolean }[] = [
    { k: 'phoneId', label: L('ui.whatsAppAdd.phoneNumberId'), where: L('ui.whatsAppAdd.inYourAppsPanelAtMetaWhatsapp') },
    { k: 'wabaId', label: L('ui.whatsAppAdd.whatsappBusinessAccountId'), where: L('ui.whatsAppAdd.onTheSamePageUnderWhatsapp') },
    { k: 'token', label: L('ui.whatsAppAdd.accessToken'), where: L('ui.whatsAppAdd.inBusinessSettingsSystem'), secret: true },
    { k: 'appSecret', label: L('ui.whatsAppAdd.appSecret'), where: L('ui.whatsAppAdd.inTheAppsPanelSettingsBasic'), secret: true }
  ]

  return (
    <Modal title={L('ui.whatsAppAdd.addANumber')} onClose={busy ? () => undefined : onClose} className="wa-modal">
      <form className="wa-modal__body" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field__label">{L('ui.whatsAppAdd.name')}</span>
          <input autoFocus value={name} maxLength={NAME_MAX} placeholder={L('ui.whatsAppAdd.eGSupport')} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{L('ui.whatsAppAdd.whatItsForTheAgentsReadThis')}</span>
          <textarea rows={2} value={description} maxLength={DESCRIPTION_MAX} placeholder={L('ui.whatsAppAdd.eGSupportForStudentsAndClass')} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <span className="field__label wa-modal__label">{L('ui.whatsAppAdd.howToConnect')}</span>
        <div className="wa-opts" role="radiogroup" aria-label={L('ui.whatsAppAdd.howToConnect')}>
          <button type="button" role="radio" aria-checked={kind === 'qr'} className={`wa-opt ${kind === 'qr' ? 'is-on' : ''}`} onClick={() => setKind('qr')}>
            <strong>{L('ui.whatsAppAdd.scanAQrCode')} <span className="tag tag--ok">{L('ui.whatsAppAdd.readyIn1Minute')}</span></strong>
            <ul>
              <li><b className="wa-yes">✓</b>{L('ui.whatsAppAdd.usesAWhatsappYouAlreadyHave')}</li>
              <li><b className="wa-yes">✓</b>{L('ui.whatsAppAdd.contactsAndGroups')}</li>
              <li><b className="wa-no">!</b>{L('ui.whatsAppAdd.notOfficialNoBulkSending')}</li>
            </ul>
          </button>
          <button type="button" role="radio" aria-checked={kind === 'cloud'} disabled={!cloud.available} className={`wa-opt ${kind === 'cloud' ? 'is-on' : ''}`} onClick={() => setKind('cloud')}>
            <strong>{L('ui.whatsAppAdd.metasOfficialApi')} <span className="tag">{L('ui.whatsAppAdd.forVolume')}</span></strong>
            <ul>
              <li><b className="wa-yes">✓</b>{L('ui.whatsAppAdd.officialNoRiskOfABlock')}</li>
              <li><b className="wa-no">!</b>{L('ui.whatsAppAdd.contactsOnlyNoGroups')}</li>
              <li><b className="wa-no">!</b>{L('ui.whatsAppAdd.needsAMetaBusinessAccount')}</li>
            </ul>
            {!cloud.available && <span className="wa-opt__why">{cloud.why || L('ui.whatsAppAdd.onlyWorksWithTucanoOnAServer')}</span>}
          </button>
        </div>

        {kind === 'cloud' ? (
          <div className="wa-keys">
            {fields.map((f) => (
              <label className="field" key={f.k}>
                <span className="field__label">{f.label}</span>
                <input type={f.secret ? 'password' : 'text'} autoComplete="off" value={keys[f.k]} onChange={(e) => key(f.k, e.target.value)} />
                <span className="hint">{f.where}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="hint">
            <Icon name="shield" size={13} />
            {L('ui.whatsAppAdd.afterAddingACodeShowsUpTo')}
          </p>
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

type Filter = 'all' | 'contact' | 'group'

export function ChatPicker({ n, agent, onClose, onSubmit }: {
  n: WhatsAppNumber
  agent: Agent
  onClose: () => void
  // Saves the new rows (and the conversations' names, for the screen to show at once); throws a sentence.
  onSubmit: (rows: WhatsAppAccess[], chats: WhatsAppChat[]) => Promise<void>
}): ReactNode {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [chats, setChats] = useState<WhatsAppChat[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [level, setLevel] = useState<WhatsAppLevel>('read')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  // The phone's conversations arrive over time: each change to the numbers reads the list again.
  const rev = useStore((s) => s.whatsappRev)
  const known = useRef(new Map<string, WhatsAppChat>())
  const seq = useRef(0)
  const have = new Set(n.access.filter((a) => a.agentId === agent.id).map((a) => a.chat))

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

  const shown = (chats ?? []).filter((c) => !have.has(c.id) && (filter === 'all' || c.kind === filter) && (n.kind !== 'cloud' || c.kind === 'contact'))
  const showAll = !query && filter === 'all' && !have.has(ALL_CHATS)
  const toggle = (id: string): void =>
    setPicked((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const submit = async (): Promise<void> => {
    if (!picked.size || busy) return
    setBusy(true)
    setError('')
    const rows: WhatsAppAccess[] = [...picked].map((chat) => ({ agentId: agent.id, chat, level, send: 'ask' }))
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
  const emptyText = (): string => {
    if (query) return L('ui.whatsAppAdd.nothingWithThatNameTryAnother')
    if (n.status !== 'connected' && n.kind === 'qr') return L('ui.whatsAppAdd.thisNumberIsntConnectedYet')
    if (n.kind === 'cloud') return L('ui.whatsAppAdd.withTheOfficialApiAConversation')
    if (chats && chats.length > 0) return L('ui.whatsAppAdd.nothingLeftInThisFilterThe')
    return L('ui.whatsAppAdd.noConversationHasShownUp')
  }

  return (
    <Modal title={L('ui.whatsAppAdd.allowConversationsForName', { name: agent.name })} onClose={busy ? () => undefined : onClose} className="wa-modal">
      <div className="wa-modal__body wa-picker">
        <div className="wa-picker__agent">
          <AgentAvatar agent={agent} size={24} still />
          <span className="muted small">{L('ui.whatsAppAdd.nameWillOnlySeeWhatYouTick', { name: agent.name })}</span>
        </div>
        <input autoFocus type="search" value={q} placeholder={L('ui.whatsAppAdd.searchAContactOrGroup')} aria-label={L('ui.whatsAppAdd.searchAContactOrGroup')} onChange={(e) => setQ(e.target.value)} />
        {n.kind === 'qr' && (
          <div className="wa-chips" role="radiogroup" aria-label={L('ui.whatsAppAdd.kindOfConversation')}>
            {(['all', 'contact', 'group'] as const).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={filter === f} className={`chip ${filter === f ? 'is-on' : ''}`} onClick={() => setFilter(f)}>
                {f === 'all' ? L('ui.whatsAppAdd.all') : f === 'contact' ? L('ui.whatsAppAdd.contacts') : L('ui.whatsAppAdd.groups')}
              </button>
            ))}
          </div>
        )}

        <div className="member-list wa-picker__list">
          {showAll && (
            <button type="button" className={`member ${picked.has(ALL_CHATS) ? 'is-on' : ''}`} aria-pressed={picked.has(ALL_CHATS)} onClick={() => toggle(ALL_CHATS)}>
              <span className="member__check">{picked.has(ALL_CHATS) && <Icon name="check" size={12} />}</span>
              <ChatWho all />
              <span className="member__text grow">
                <strong>{L('ui.whatsAppAdd.everyConversation')}</strong>
                <span className="muted small">{L('ui.whatsAppAdd.whoeverWritesToTheNumber')}</span>
              </span>
            </button>
          )}
          {shown.map((c) => (
            <button type="button" key={c.id} className={`member ${picked.has(c.id) ? 'is-on' : ''}`} aria-pressed={picked.has(c.id)} onClick={() => toggle(c.id)}>
              <span className="member__check">{picked.has(c.id) && <Icon name="check" size={12} />}</span>
              <ChatWho chat={c} />
              <span className="member__text grow">
                <strong className="wa-chat__name">{c.name}</strong>
                <span className="muted small">
                  {c.kind === 'group' ? (c.size ? L('ui.whatsAppAdd.groupSizePeople', { size: c.size }) : L('ui.whatsAppAdd.group')) : L('ui.whatsAppAdd.contact')}
                  {c.lastAt ? ` · ${ago(c.lastAt)}` : ''}
                </span>
              </span>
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
        {error && <p className="note note--error" role="alert">{error}</p>}
        <div className="row row--between wa-wrap wa-modal__foot">
          <div className="segmented" role="radiogroup" aria-label={L('ui.whatsAppAdd.whatTheAgentMayDo')}>
            <button type="button" role="radio" aria-checked={level === 'read'} className={level === 'read' ? 'is-active' : ''} onClick={() => setLevel('read')}>{L('ui.whatsAppAdd.readOnly')}</button>
            <button type="button" role="radio" aria-checked={level === 'reply'} className={level === 'reply' ? 'is-active' : ''} onClick={() => setLevel('reply')}>{L('ui.whatsAppAdd.readAndReply')}</button>
          </div>
          <button className="btn btn--primary" disabled={count === 0 || busy} onClick={() => void submit()}>
            {busy ? L('ui.whatsAppAdd.allowing') : count === 0 ? L('ui.whatsAppAdd.tickAConversation') : L('ui.whatsAppAdd.allowCountConversations', { count })}
          </button>
        </div>
        {level === 'reply' && <p className="hint">{L('ui.whatsAppAdd.answersStartByAskingForYour')}</p>}
      </div>
    </Modal>
  )
}
