// Settings › Phone, below the owner's own phone cards (the tab is the owner's): the numbers the team gave its agents, and one number's screen.
// Everything saves as soon as it changes; a change that fails goes back and says why.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ALL_CHATS, clampSettings, phoneDigits, type WhatsAppAccess, type WhatsAppChat, type WhatsAppNumber, type WhatsAppSettings, type WhatsAppState } from '../../../shared/whatsapp'
import { call } from '../rpc'
import { useStore, type Agent } from '../store'
import { confirmDialog } from './Dialogs'
import { Card } from './Pages'
import { Qr } from './People'
import { AddNumber, ChatPicker } from './WhatsAppAdd'
import { AccessCard, CloudCard, DraftText, InboundCard, KindTag, LimitsCard, StatusTag, WaIcon, errText, phoneText } from './WhatsAppParts'
import { AgentAvatar, Icon } from './ui'

// `onOpen`: told when one number's screen opens or closes, so the tab can show it alone.
export function WhatsAppPane({ onOpen }: { onOpen?: (open: boolean) => void }): ReactNode {
  const rev = useStore((s) => s.whatsappRev)
  const agents = useStore((s) => s.agents)
  const [state, setState] = useState<WhatsAppState | null>(null)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const seq = useRef(0)

  // The latest answer wins: two reads in a row can come back in the other order.
  const load = useCallback(async (): Promise<void> => {
    const mine = ++seq.current
    try {
      const next = await call('whatsappState')
      if (mine !== seq.current) return
      setState(next)
      setError('')
    } catch (e) {
      if (mine === seq.current) setError(errText(e))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [rev, load])

  // A number that went away while its screen was open (removed from another window): back to the list.
  useEffect(() => {
    if (openId && state && !state.numbers.some((n) => n.id === openId)) setOpenId(null)
  }, [state, openId])

  const replace = useCallback((n: WhatsAppNumber): void => {
    setState((s) => (s ? { ...s, numbers: s.numbers.map((x) => (x.id === n.id ? n : x)) } : s))
  }, [])

  const open = openId ? state?.numbers.find((n) => n.id === openId) : undefined
  const isOpen = !!open
  useEffect(() => {
    onOpen?.(isOpen)
    return () => onOpen?.(false)
  }, [isOpen, onOpen])
  if (!state)
    return error ? (
      <Card title={L('ui.whatsApp.whatsappNumbers')}>
        <p className="note note--error" role="alert">{error}</p>
        <button className="btn" onClick={() => void load()}>{L('ui.whatsApp.tryAgain')}</button>
      </Card>
    ) : (
      <Card title={L('ui.whatsApp.whatsappNumbers')} lead={L('ui.whatsApp.loadingYourNumbers')}>
        <div className="wa-skeleton" aria-hidden />
        <div className="wa-skeleton" aria-hidden />
      </Card>
    )

  if (open) return <NumberScreen n={open} agents={agents} cloud={state.cloud} replace={replace} reload={load} loadError={error} onBack={() => setOpenId(null)} />

  const add = (
    <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)}>
      <Icon name="plus" size={14} />
      {L('ui.whatsApp.addANumber')}
    </button>
  )
  return (
    <>
      {error && (
        <div className="note note--error" role="alert">
          <p>{error}</p>
          <button className="btn btn--sm" onClick={() => void load()}>{L('ui.whatsApp.tryAgain')}</button>
        </div>
      )}
      <Card title={L('ui.whatsApp.whatsappNumbers')} lead={L('ui.whatsApp.giveYourAgentsANumberEach')} action={state.numbers.length > 0 ? add : undefined}>
        {state.numbers.length === 0 ? (
          <div className="empty empty--card wa-empty">
            <span className="wa-mark"><WaIcon size={22} /></span>
            <p><strong>{L('ui.whatsApp.noNumberYet')}</strong></p>
            <p className="muted">{L('ui.whatsApp.yourAgentsCanReadAndAnswer')}</p>
            <div className="wa-empty__go">{add}</div>
          </div>
        ) : (
          <div className="table">
            {state.numbers.map((n) => (
              <NumberRow key={n.id} n={n} agents={agents} onOpen={() => setOpenId(n.id)} onChanged={() => void load()} />
            ))}
          </div>
        )}
        <p className="hint">
          <Icon name="shield" size={13} />
          {L('ui.whatsApp.messagesAreKeptInTucanoOnly')}
        </p>
      </Card>
      {adding && (
        <AddNumber
          cloud={state.cloud}
          onClose={() => setAdding(false)}
          onAdded={(n) => {
            setState((s) => (s ? { ...s, numbers: [...s.numbers.filter((x) => x.id !== n.id), n] } : s))
            setAdding(false)
            setOpenId(n.id)
            void load()
          }}
        />
      )}
    </>
  )
}

// ---------- the list ----------

function NumberRow({ n, agents, onOpen, onChanged }: { n: WhatsAppNumber; agents: Agent[]; onOpen: () => void; onChanged: () => void }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const off = n.status === 'disconnected'
  const everyone = n.access.some((a) => a.chat === ALL_CHATS)
  const chatCount = new Set(n.access.filter((a) => a.chat !== ALL_CHATS).map((a) => a.chat)).size
  const who = [...new Set(n.access.map((a) => a.agentId))].flatMap((id) => agents.filter((a) => a.id === id))
  const usage = everyone
    ? L('ui.whatsApp.whoeverWritesToTheNumber')
    : chatCount > 0
      ? L('ui.whatsApp.chatcountConversationsAllowed', { chatCount })
      : L('ui.whatsApp.noConversationAllowedYet')
  const reconnect = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await call('whatsappConnect', { id: n.id })
      onChanged()
      // A QR number shows its code only inside its own screen, so the person lands there.
      if (n.kind === 'qr') onOpen()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const key = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      onOpen()
    }
  }
  return (
    <div className="table__row table__row--btn wa-row" role="button" tabIndex={0} onClick={onOpen} onKeyDown={key}>
      <span className={`wa-mark ${off ? 'wa-mark--off' : ''}`}><WaIcon /></span>
      <div className="grow">
        <div className="row wa-wrap wa-row__title">
          <strong>{n.name}</strong>
          <StatusTag n={n} />
          <KindTag kind={n.kind} />
        </div>
        {n.description && <div className="muted small">{n.description}</div>}
        {off && n.error && <div className="small wa-row__error">{n.error}</div>}
        {error && <div className="small wa-row__error" role="alert">{error}</div>}
        <div className="muted small wa-row__meta">{[phoneText(n.phone), usage].filter(Boolean).join(' · ')}</div>
      </div>
      {who.length > 0 && (
        <span className="stack" aria-label={who.map((a) => a.name).join(', ')}>
          {who.slice(0, 4).map((a) => (
            <span className="stack__item" key={a.id} title={a.name}><AgentAvatar agent={a} size={22} still /></span>
          ))}
          {who.length > 4 && <span className="stack__count">+{who.length - 4}</span>}
        </span>
      )}
      {off && (
        <button className="btn btn--sm" disabled={busy} onClick={(e) => { e.stopPropagation(); void reconnect() }}>
          {busy ? L('ui.whatsApp.connecting') : L('ui.whatsApp.reconnect')}
        </button>
      )}
      <Icon name="chevron" size={16} />
    </div>
  )
}

// ---------- one number ----------

function NumberScreen({ n, agents, cloud, replace, reload, loadError, onBack }: {
  n: WhatsAppNumber
  agents: Agent[]
  cloud: WhatsAppState['cloud']
  replace: (n: WhatsAppNumber) => void
  reload: () => Promise<void>
  loadError: string
  onBack: () => void
}): ReactNode {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [saved, setSaved] = useState(false)
  const [pickFor, setPickFor] = useState<string | null>(null)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(savedTimer.current), [])

  // The newest copy of the number. Every change starts from it, never from a copy captured earlier.
  const latest = useRef(n)
  latest.current = n
  // Saves go one after another, so a second change is always built on what the first one left.
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pending = useRef(0)

  // Shows the change at once and sends it in line. If the core refuses, the number is read again from
  // the server and the reason is said.
  const save = (optimistic: WhatsAppNumber, run: () => Promise<WhatsAppNumber>): Promise<void> => {
    latest.current = optimistic
    replace(optimistic)
    pending.current++
    const step = async (): Promise<void> => {
      try {
        const kept = await run()
        // Only the last save in line shows the server's copy; an earlier one would hide the changes still waiting.
        if (pending.current === 1) {
          latest.current = kept
          replace(kept)
        }
        setSaved(true)
        clearTimeout(savedTimer.current)
        savedTimer.current = setTimeout(() => setSaved(false), 1800)
      } catch (e) {
        void reload()
        throw e
      } finally {
        pending.current--
      }
    }
    queue.current = queue.current.then(step, step)
    return queue.current
  }
  const go = (p: Promise<void>): void => {
    setError('')
    p.catch((e: unknown) => setError(errText(e)))
  }
  const act = async (key: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(key)
    setError('')
    try {
      await fn()
      await reload()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy('')
    }
  }

  const rename = (name: string): void => go(save({ ...latest.current, name }, () => call('whatsappUpdate', { id: n.id, name })))
  const describe = (description: string): void => go(save({ ...latest.current, description }, () => call('whatsappUpdate', { id: n.id, description })))
  // Merged and clamped from the newest copy. A change that leaves the settings as they were is not sent.
  const settings = (patch: Partial<WhatsAppSettings>): WhatsAppSettings => {
    const base = latest.current
    const next = clampSettings(base.kind, { ...base.settings, ...patch })
    // A list is compared by its content: clamping always builds a new one.
    const same = (Object.keys(next) as (keyof WhatsAppSettings)[]).every((k) => JSON.stringify(next[k]) === JSON.stringify(base.settings[k]))
    if (!same) go(save({ ...base, settings: next }, () => call('whatsappUpdate', { id: n.id, settings: next })))
    return next
  }
  // One agent in or out of the group managers; the others are kept because it starts from the newest list.
  const groupManager = (agentId: string, on: boolean): void => {
    const cur = latest.current.settings.groupManagers
    settings({ groupManagers: on ? [...cur.filter((id) => id !== agentId), agentId] : cur.filter((id) => id !== agentId) })
  }
  // The access list is one whole list on the core, so each change is applied to its newest copy.
  const setAccess = (edit: (rows: WhatsAppAccess[]) => WhatsAppAccess[], names: WhatsAppChat[] = []): Promise<void> => {
    const base = latest.current
    const next = edit(base.access)
    return save({ ...base, access: next, chats: [...base.chats.filter((c) => !names.some((x) => x.id === c.id)), ...names] }, () => call('whatsappSetAccess', { id: n.id, access: next }))
  }
  // Takes an agent off this number: all its conversations, or only the one row given. An agent left with no
  // access here also leaves the group managers, so it can't keep the right to change groups. Reads the newest copy.
  const revoke = (agentId: string, row?: WhatsAppAccess): void => {
    go(setAccess((rows) => rows.filter((r) => r.agentId !== agentId || (row !== undefined && r.chat !== row.chat))))
    if (!latest.current.access.some((r) => r.agentId === agentId) && latest.current.settings.groupManagers.includes(agentId)) groupManager(agentId, false)
  }

  const remove = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.whatsApp.removeName', { name: n.name }),
      body: L('ui.whatsApp.phoneIsDisconnectedAndTucano'),
      confirm: L('ui.whatsApp.removeNumber'),
      danger: true
    })
    if (ok) await act('remove', async () => { await call('whatsappRemove', { id: n.id }); onBack() })
  }

  const disconnect = async (ask: boolean): Promise<void> => {
    if (ask) {
      const ok = await confirmDialog({
        title: L('ui.whatsApp.disconnectThisNumber'),
        body: L('ui.whatsApp.agentsStopReadingAndSending'),
        confirm: L('ui.whatsApp.disconnect')
      })
      if (!ok) return
    }
    await act('disconnect', () => call('whatsappDisconnect', { id: n.id }))
  }

  const pickAgent = pickFor ? agents.find((a) => a.id === pickFor) : undefined
  return (
    <>
      <div className="wa-top">
        <button className="btn btn--ghost btn--sm" onClick={onBack}>
          <Icon name="back" size={14} />
          {L('ui.whatsApp.numbers')}
        </button>
        <span className="grow" />
        {saved && <span className="tag tag--ok wa-saved" role="status"><Icon name="check" size={11} />{L('ui.whatsApp.saved')}</span>}
      </div>
      {loadError && (
        <div className="note note--error" role="alert">
          <p>{loadError}</p>
          <button className="btn btn--sm" onClick={() => void reload()}>{L('ui.whatsApp.tryAgain')}</button>
        </div>
      )}
      {error && <p className="note note--error" role="alert">{error}</p>}

      <Card title={L('ui.whatsApp.aboutTheNumber')}>
        <label className="field">
          <span className="field__label">{L('ui.whatsApp.name')}</span>
          <DraftText label={L('ui.whatsApp.name')} value={n.name} maxLength={60} required onCommit={rename} />
        </label>
        <label className="field">
          <span className="field__label">{L('ui.whatsApp.whatItsForTheAgentsReadThis')}</span>
          <DraftText label={L('ui.whatsApp.whatItsFor')} multiline value={n.description} maxLength={300} placeholder={L('ui.whatsApp.eGSupportForStudentsAndClass')} onCommit={describe} />
        </label>
      </Card>

      <ConnectionCard n={n} busy={busy} onConnect={(phone) => void act('connect', () => call('whatsappConnect', { id: n.id, ...(phone ? { phone } : {}) }))} onDisconnect={(ask) => void disconnect(ask)} />

      <AccessCard n={n} agents={agents} onAccess={(edit) => go(setAccess(edit))} onPick={setPickFor} onGroupManager={groupManager} onRevoke={revoke} />
      <InboundCard n={n} onSettings={settings} />
      <LimitsCard n={n} onSettings={settings} />
      {n.kind === 'cloud' && <CloudCard n={n} webhookUrl={cloud.webhookUrl} verifyToken={cloud.verifyToken} />}

      <Card title={L('ui.whatsApp.removeNumber')} lead={L('ui.whatsApp.disconnectsThePhoneAndDeletes')}>
        <button className="btn btn--danger" disabled={busy === 'remove'} onClick={() => void remove()}>
          {busy === 'remove' ? L('ui.whatsApp.removing') : L('ui.whatsApp.removeNumber')}
        </button>
      </Card>

      {pickAgent && <ChatPicker n={n} agent={pickAgent} onClose={() => setPickFor(null)} onSubmit={(rows, names) => setAccess((cur) => [...cur, ...rows], names)} />}
    </>
  )
}

// ---------- link status ----------

function ConnectionCard({ n, busy, onConnect, onDisconnect }: { n: WhatsAppNumber; busy: string; onConnect: (phone?: string) => void; onDisconnect: (ask: boolean) => void }): ReactNode {
  const working = busy === 'connect' || busy === 'disconnect'
  const [byPhone, setByPhone] = useState(false)
  const [phone, setPhone] = useState('')
  const digits = phoneDigits(phone)
  const phoneForm = byPhone && (
    <div className="wa-phone">
      <label className="field">
        <span className="field__label">{L('ui.whatsApp.phoneNumberWithCountryAnd')}</span>
        <div className="row">
          <input className="grow" inputMode="tel" autoComplete="off" value={phone} placeholder="5511999990000" onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 15))} onKeyDown={(e) => e.key === 'Enter' && digits && onConnect(digits)} />
          <button className="btn" disabled={!digits || working} onClick={() => digits && onConnect(digits)}>
            {working ? L('ui.whatsApp.makingIt') : L('ui.whatsApp.getCode')}
          </button>
        </div>
        <span className="hint">{L('ui.whatsApp.digitsOnlyAn8CharacterCode')}</span>
      </label>
    </div>
  )
  const phoneLink = n.kind === 'qr' && (
    <button className="btn btn--sm btn--ghost wa-link" onClick={() => setByPhone((v) => !v)}>
      {byPhone ? L('ui.whatsApp.backToTheQrCode') : L('ui.whatsApp.connectWithAn8CharacterCode')}
    </button>
  )
  return (
    <Card title={L('ui.whatsApp.connection')}>
      <div className="row wa-wrap wa-conn">
        <StatusTag n={n} />
        {n.phone && <span className="num mono muted small">{phoneText(n.phone)}</span>}
        <span className="grow" />
        {n.status === 'connected' && n.kind === 'qr' && (
          <button className="btn btn--sm" disabled={working} onClick={() => onDisconnect(true)}>
            {busy === 'disconnect' ? L('ui.whatsApp.disconnecting') : L('ui.whatsApp.disconnect')}
          </button>
        )}
        {n.status === 'pairing' && (
          <button className="btn btn--sm btn--ghost" disabled={working} onClick={() => onDisconnect(false)}>{L('ui.whatsApp.cancel')}</button>
        )}
        {n.status === 'disconnected' && (
          <button className="btn btn--primary btn--sm" disabled={working} onClick={() => onConnect()}>
            {busy === 'connect' ? L('ui.whatsApp.connecting') : n.error || n.phone ? L('ui.whatsApp.reconnect') : L('ui.whatsApp.connect')}
          </button>
        )}
      </div>
      {n.status === 'connected' && <p className="muted small wa-conn__text">{L('ui.whatsApp.allGoodTheAllowedAgentsCan')}</p>}
      {n.status === 'connected' && n.kind === 'cloud' && (
        <p className="muted small wa-conn__text">{L('ui.whatsApp.thisNumberIsAlwaysOnThrough')}</p>
      )}
      {n.status === 'connecting' && <p className="muted small wa-conn__text"><span className="spinner wa-inline-spinner" />{L('ui.whatsApp.connectingToWhatsappItUsually')}</p>}
      {n.status === 'disconnected' && (
        <>
          {n.error ? <p className="note note--error">{n.error}</p> : <p className="muted small wa-conn__text">{n.kind === 'qr' ? L('ui.whatsApp.thisNumberIsntLinkedToAPhone') : L('ui.whatsApp.thisNumberIsDisconnected')}</p>}
          {phoneLink}
          {phoneForm}
        </>
      )}
      {n.status === 'pairing' && (
        <>
          {byPhone && !n.pairingCode ? (
            phoneForm
          ) : n.pairingCode ? (
            <div className="wa-pair">
              <code className="phone-code wa-code">{n.pairingCode}</code>
              <div className="grow">
                <ol className="small steps-list">
                  <li>{L('ui.whatsApp.onThePhoneOpen')} <strong>WhatsApp</strong>.</li>
                  <li>{L('ui.whatsApp.tap')} <strong>{L('ui.whatsApp.linkedDevices')}</strong> › <strong>{L('ui.whatsApp.linkADevice')}</strong>.</li>
                  <li>{L('ui.whatsApp.chooseLinkWithPhoneNumber')}</li>
                </ol>
                <p className="small muted"><span className="pulse wa-pulse" />{L('ui.whatsApp.waitingForYouToTypeTheCode')}</p>
              </div>
            </div>
          ) : n.qr ? (
            <div className="wa-pair">
              <Qr text={n.qr} />
              <div className="grow">
                <ol className="small steps-list">
                  <li>{L('ui.whatsApp.onThePhoneOpen')} <strong>WhatsApp</strong>.</li>
                  <li>{L('ui.whatsApp.tap')} <strong>{L('ui.whatsApp.linkedDevices')}</strong> › <strong>{L('ui.whatsApp.linkADevice')}</strong>.</li>
                  <li>{L('ui.whatsApp.pointTheCameraAtThisCode')}</li>
                </ol>
                <p className="small muted"><span className="pulse wa-pulse" />{L('ui.whatsApp.waitingForYouToScanTheCode')}</p>
              </div>
            </div>
          ) : (
            <p className="muted small wa-conn__text"><span className="spinner wa-inline-spinner" />{L('ui.whatsApp.gettingTheCodeReady')}</p>
          )}
          {!n.pairingCode && phoneLink}
        </>
      )}
      {n.status !== 'disconnected' && n.error && <p className="note note--error">{n.error}</p>}
    </Card>
  )
}
