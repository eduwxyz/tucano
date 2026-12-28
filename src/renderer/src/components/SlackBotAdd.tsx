// Slack bots for agents: modal to add a Socket Mode bot (with one-click Slack manifest link) and
// picker to choose which channels or DMs an agent may read or reply to.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import {
  ALL_DMS,
  SLACK_DESCRIPTION_MAX,
  SLACK_NAME_MAX,
  isDmChannel,
  isSlackChannelId,
  replyHolder,
  slackBotAppLink,
  type SlackAccess,
  type SlackBot,
  type SlackChannel
} from '../../../shared/slack'
import { call } from '../rpc'
import { openExternal, useStore, type Agent } from '../store'
import { Modal } from './Modal'
import { errText, ModeChoice, type AccessMode } from './WhatsAppParts'
import { AgentAvatar, Icon, ago } from './ui'

export const slackModeOf = (a: Pick<SlackAccess, 'level' | 'send'>): AccessMode => (a.level !== 'reply' ? 'read' : a.send === 'auto' ? 'auto' : 'ask')
export const slackLevelOf = (mode: AccessMode): Pick<SlackAccess, 'level' | 'send'> => (mode === 'read' ? { level: 'read', send: 'ask' } : { level: 'reply', send: mode })

export const slackHolderName = (access: readonly SlackAccess[], agents: readonly Agent[], agentId: string, channel: string): string | undefined => {
  const id = replyHolder(access, agentId, channel)
  return id === undefined ? undefined : (agents.find((a) => a.id === id)?.name ?? L('ui.whatsAppParts.removedAgent'))
}

export function SlackChannelBadge({ ch, allDms }: { ch?: SlackChannel; allDms?: boolean }): ReactNode {
  if (allDms || ch?.kind === 'dm') return <span className="wa-who"><Icon name="user" size={14} /></span>
  if (ch?.kind === 'private') return <span className="wa-who"><Icon name="lock" size={14} /></span>
  if (ch?.kind === 'mpim') return <span className="wa-who"><Icon name="users" size={14} /></span>
  return <span className="wa-who">#</span>
}

export function SlackIcon({ size = 18 }: { size?: number }): ReactNode {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 15a2 2 0 1 1-2-2h2v2zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5z" />
      <path d="M9 6a2 2 0 1 1 2-2v2H9zm0 1a2 2 0 1 1 0 4H4a2 2 0 1 1 0-4h5z" />
      <path d="M18 9a2 2 0 1 1 2 2h-2V9zm-1 0a2 2 0 1 1-4 0V4a2 2 0 1 1 4 0v5z" />
      <path d="M15 18a2 2 0 1 1-2 2v-2h2zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5z" />
    </svg>
  )
}

// ---------- adding a bot ----------

export function AddSlackBot({ onClose, onAdded }: { onClose: () => void; onAdded: (b: SlackBot) => void }): ReactNode {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [botToken, setBotToken] = useState('')
  const [appToken, setAppToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = name.trim().length > 0 && botToken.trim().length > 0 && appToken.trim().length > 0

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      const added = await call('slackAdd', {
        bot: {
          name: name.trim(),
          description: description.trim(),
          botToken: botToken.trim(),
          appToken: appToken.trim()
        }
      })
      onAdded(added)
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }

  return (
    <Modal usage="slack" title={L('ui.slackBotAdd.addBot')} onClose={busy ? () => undefined : onClose} className="wa-modal">
      <form className="wa-modal__body" onSubmit={(e) => void submit(e)}>
        <label className="field">
          <span className="field__label">{L('ui.slackBotAdd.name')}</span>
          <input autoFocus value={name} maxLength={SLACK_NAME_MAX} placeholder={L('ui.slackBotAdd.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="field__label">{L('ui.slackBotAdd.whatItsFor')}</span>
          <textarea rows={2} value={description} maxLength={SLACK_DESCRIPTION_MAX} placeholder={L('ui.slackBotAdd.whatItsForPlaceholder')} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <ol className="small steps-list wa-steps">
          <li>
            <button type="button" className="link" onClick={() => openExternal(slackBotAppLink(name.trim() || 'Tucano Bot'))}>
              {L('ui.slackBotAdd.createSlackAppLink')}
            </button>{' '}
            — {L('ui.slackBotAdd.stepManifest')}
          </li>
          <li>{L('ui.slackBotAdd.stepAppToken')}</li>
          <li>{L('ui.slackBotAdd.stepInstallBotToken')}</li>
          <li>{L('ui.slackBotAdd.stepInviteBot')}</li>
        </ol>

        <div className="wa-keys">
          <label className="field">
            <span className="field__label">{L('ui.slackBotAdd.botTokenLabel')}</span>
            <input type="password" autoComplete="off" spellCheck={false} placeholder="xoxb-…" value={botToken} onChange={(e) => setBotToken(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">{L('ui.slackBotAdd.appTokenLabel')}</span>
            <input type="password" autoComplete="off" spellCheck={false} placeholder="xapp-…" value={appToken} onChange={(e) => setAppToken(e.target.value)} />
          </label>
        </div>

        <p className="hint">
          <Icon name="shield" size={13} />
          {L('ui.slackBotAdd.socketModeHint')}
        </p>

        {error && <p className="note note--error" role="alert">{error}</p>}
        <div className="row wa-modal__foot">
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClose}>{L('ui.slackBotAdd.cancel')}</button>
          <button type="submit" className="btn btn--primary" disabled={!ready || busy}>
            {busy ? L('ui.slackBotAdd.checkingWithSlack') : L('ui.slackBotAdd.addBotButton')}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------- choosing channels / DMs ----------

export function SlackChannelPicker({ b, agent, mode: initial = 'read', onClose, onSubmit }: {
  b: SlackBot
  agent: Agent
  mode?: AccessMode
  onClose: () => void
  onSubmit: (rows: SlackAccess[], channels: SlackChannel[]) => Promise<void>
}): ReactNode {
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [channels, setChannels] = useState<SlackChannel[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<AccessMode>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [manualId, setManualId] = useState('')
  const [manualList, setManualList] = useState<SlackChannel[]>([])
  const rev = useStore((s) => s.slackRev)
  const known = useRef(new Map<string, SlackChannel>())
  const seq = useRef(0)
  const agents = useStore((s) => s.agents)
  const have = new Set(b.access.filter((a) => a.agentId === agent.id).map((a) => a.channel))
  const holderOf = (ch: string): string | undefined => slackHolderName(b.access, agents, agent.id, ch)
  const closed = (ch: string): boolean => mode !== 'read' && holderOf(ch) !== undefined

  const pickMode = (next: AccessMode): void => {
    setMode(next)
    if (next !== 'read') setPicked((cur) => new Set([...cur].filter((id) => slackHolderName(b.access, agents, agent.id, id) === undefined)))
  }

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    const mine = ++seq.current
    setLoadError('')
    call('slackChannels', { id: b.id, ...(query ? { q: query } : {}) })
      .then((list) => {
        if (mine !== seq.current) return
        for (const c of list) known.current.set(c.id, c)
        setChannels(list)
      })
      .catch((e: unknown) => {
        if (mine === seq.current) setLoadError(errText(e))
      })
  }, [b.id, b.status, query, attempt, rev])

  const manualClean = manualId.trim().toUpperCase()
  const manualOk = isSlackChannelId(manualClean)
  const addManual = (): void => {
    if (!manualOk) return
    const c: SlackChannel = known.current.get(manualClean) ?? { id: manualClean, name: manualClean, kind: manualClean.startsWith('D') ? 'dm' : manualClean.startsWith('G') ? 'private' : 'channel' }
    known.current.set(c.id, c)
    setManualList((cur) => [c, ...cur.filter((x) => x.id !== c.id)])
    if (!closed(c.id) && !have.has(c.id)) setPicked((cur) => new Set([...cur, c.id]))
    setManualId('')
  }

  const shown = [...manualList, ...(channels ?? []).filter((c) => !manualList.some((x) => x.id === c.id))].filter((c) => !have.has(c.id))
  const showAllDms = !query && !have.has(ALL_DMS)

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
    const rows: SlackAccess[] = [...picked].map((channel) => ({ agentId: agent.id, channel, ...slackLevelOf(mode), ...(!isDmChannel(channel) ? { wake: 'called' as const } : {}) }))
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
  return (
    <Modal usage="slack" title={L('ui.slackBotAdd.allowChannelsFor', { name: agent.name })} onClose={busy ? () => undefined : onClose} className="wa-modal">
      <div className="wa-modal__body wa-picker">
        <div className="wa-picker__agent">
          <AgentAvatar agent={agent} size={24} still />
          <span className="muted small">{L('ui.slackBotAdd.onlySeeWhatYouTick', { name: agent.name })}</span>
        </div>

        <input autoFocus type="search" value={q} placeholder={L('ui.slackBotAdd.searchChannelOrDm')} aria-label={L('ui.slackBotAdd.searchChannelOrDm')} onChange={(e) => setQ(e.target.value)} />

        <div className="row wa-byphone">
          <input
            className="grow mono"
            autoComplete="off"
            value={manualId}
            placeholder={L('ui.slackBotAdd.channelIdPlaceholder')}
            aria-label={L('ui.slackBotAdd.addByChannelId')}
            onChange={(e) => setManualId(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 24))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addManual()
              }
            }}
          />
          <button type="button" className="btn" disabled={!manualOk} onClick={addManual}>{L('ui.slackBotAdd.addByChannelId')}</button>
        </div>

        <div className="member-list wa-picker__list">
          {showAllDms && (
            <button type="button" className={`member ${picked.has(ALL_DMS) ? 'is-on' : ''}`} aria-pressed={picked.has(ALL_DMS)} disabled={closed(ALL_DMS)} onClick={() => toggle(ALL_DMS)}>
              <span className="member__check">{picked.has(ALL_DMS) && <Icon name="check" size={12} />}</span>
              <SlackChannelBadge allDms />
              <span className="member__text grow">
                <strong>{L('ui.slackBotAdd.allDms')}</strong>
                <span className="muted small">{L('ui.slackBotAdd.allDmsHint')}</span>
              </span>
              {holderOf(ALL_DMS) && <span className="tag">{L('ui.whatsAppParts.answeredByHolder', { holder: holderOf(ALL_DMS)! })}</span>}
            </button>
          )}
          {shown.map((c) => {
            const h = holderOf(c.id)
            const kindLabel = c.kind === 'dm' ? 'DM' : c.kind === 'mpim' ? 'Group DM' : c.kind === 'private' ? L('ui.slackBotAdd.privateChannel') : L('ui.slackBotAdd.publicChannel')
            return (
              <button type="button" key={c.id} className={`member ${picked.has(c.id) ? 'is-on' : ''}`} aria-pressed={picked.has(c.id)} disabled={closed(c.id)} onClick={() => toggle(c.id)}>
                <span className="member__check">{picked.has(c.id) && <Icon name="check" size={12} />}</span>
                <SlackChannelBadge ch={c} />
                <span className="member__text grow">
                  <strong className="wa-chat__name">{c.kind === 'dm' ? c.name : `#${c.name}`}</strong>
                  <span className="muted small">{[kindLabel, c.id, c.lastAt ? ago(c.lastAt) : ''].filter(Boolean).join(' · ')}</span>
                </span>
                {h && <span className="tag">{L('ui.whatsAppParts.answeredByHolder', { holder: h })}</span>}
              </button>
            )
          })}
          {channels === null && !loadError && (
            <p className="wa-picker__note muted small"><span className="spinner wa-inline-spinner" />{L('ui.slackBotAdd.loadingChannels')}</p>
          )}
          {loadError && (
            <div className="wa-picker__note note note--error">
              <p>{loadError}</p>
              <button className="btn btn--sm" onClick={() => setAttempt((a) => a + 1)}>{L('ui.whatsApp.tryAgain')}</button>
            </div>
          )}
          {channels !== null && !loadError && shown.length === 0 && !showAllDms && (
            <p className="wa-picker__note muted small">{query ? L('ui.slackBotAdd.noMatch') : L('ui.slackBotAdd.noChannelsYet')}</p>
          )}
        </div>

        <div className="wa-picker__mode">
          <span className="field__label">{L('ui.whatsAppParts.whatTheAgentMayDo')}</span>
          <ModeChoice value={mode} onChange={pickMode} />
        </div>

        {error && <p className="note note--error" role="alert">{error}</p>}
        <div className="row wa-modal__foot">
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClose}>{L('ui.slackBotAdd.cancel')}</button>
          <button type="button" className="btn btn--primary" disabled={!count || busy} onClick={() => void submit()}>
            {busy ? L('ui.slackBotAdd.saving') : L('ui.slackBotAdd.allowCount', { count })}
          </button>
        </div>
      </div>
    </Modal>
  )
}
