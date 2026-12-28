// Settings › Connections › Slack: Socket Mode Slack bots the team owns, their connection status,
// token rotation, per-agent channel/DM access, user allowlist, inbound behavior and daily limits.
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import {
  ALL_DMS,
  SLACK_DESCRIPTION_MAX,
  SLACK_LIMITS,
  SLACK_NAME_MAX,
  clampSlackSettings,
  cleanUserIds,
  isGroupChannel,
  type SlackAccess,
  type SlackBot,
  type SlackBotSettings,
  type SlackChannel,
  type SlackState,
  type SlackWake
} from '../../../shared/slack'
import { call } from '../rpc'
import { isTeam, toast, useStore, type Agent } from '../store'
import { AccessPill } from './AccessPill'
import { confirmDialog } from './Dialogs'
import { Card, Toggle } from './Pages'
import { Select } from './Select'
import { AddSlackBot, SlackChannelBadge, SlackChannelPicker, SlackIcon, slackHolderName } from './SlackBotAdd'
import { DraftText, LimitRow, errText } from './WhatsAppParts'
import { AgentAvatar, Icon } from './ui'

function SlackStatusTag({ b }: { b: SlackBot }): ReactNode {
  if (b.status === 'connected') return <span className="tag tag--ok">{L('ui.whatsAppParts.connected')}</span>
  if (b.status === 'connecting')
    return (
      <span className="tag wa-tag-live">
        <span className="pulse" />
        {L('ui.whatsAppParts.connecting')}
      </span>
    )
  return <span className="tag tag--warn">{L('ui.whatsAppParts.disconnected')}</span>
}

export function SlackBotPane(): ReactNode {
  const rev = useStore((s) => s.slackRev)
  const agents = useStore((s) => s.agents)
  const [state, setState] = useState<SlackState | null>(null)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const seq = useRef(0)

  const load = useCallback(async (): Promise<void> => {
    const mine = ++seq.current
    try {
      const next = await call('slackState')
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

  useEffect(() => {
    if (openId && state && !state.bots.some((b) => b.id === openId)) setOpenId(null)
  }, [state, openId])

  const replace = useCallback((b: SlackBot): void => {
    setState((s) => (s ? { ...s, bots: s.bots.map((x) => (x.id === b.id ? b : x)) } : s))
  }, [])

  const open = openId ? state?.bots.find((b) => b.id === openId) : undefined

  if (!state)
    return error ? (
      <Card title={L('ui.slackBot.title')}>
        <p className="note note--error" role="alert">{error}</p>
        <button className="btn" onClick={() => void load()}>{L('ui.whatsApp.tryAgain')}</button>
      </Card>
    ) : (
      <Card title={L('ui.slackBot.title')} lead={L('ui.slackBot.loading')}>
        <div className="wa-skeleton" aria-hidden />
      </Card>
    )

  if (open) return <BotScreen b={open} agents={agents} replace={replace} reload={load} loadError={error} onBack={() => setOpenId(null)} />

  const add = (
    <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)}>
      <Icon name="plus" size={14} />
      {L('ui.slackBotAdd.addBot')}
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
      <Card title={L('ui.slackBot.title')} lead={L('ui.slackBot.lead')} action={state.bots.length > 0 ? add : undefined}>
        {state.bots.length === 0 ? (
          <div className="empty empty--card wa-empty">
            <span className="wa-mark"><SlackIcon size={22} /></span>
            <p><strong>{L('ui.slackBot.emptyTitle')}</strong></p>
            <p className="muted">{L('ui.slackBot.emptyBody')}</p>
            <div className="wa-empty__go">{add}</div>
          </div>
        ) : (
          <div className="table">
            {state.bots.map((b) => (
              <BotRow key={b.id} b={b} agents={agents} onOpen={() => setOpenId(b.id)} onChanged={() => void load()} />
            ))}
          </div>
        )}
        <p className="hint">
          <Icon name="shield" size={13} />
          {L('ui.slackBot.localOnlyHint')}
        </p>
      </Card>
      {adding && (
        <AddSlackBot
          onClose={() => setAdding(false)}
          onAdded={(b) => {
            setState((s) => (s ? { ...s, bots: [...s.bots.filter((x) => x.id !== b.id), b] } : s))
            setAdding(false)
            setOpenId(b.id)
            void load()
          }}
        />
      )}
    </>
  )
}

function BotRow({ b, agents, onOpen, onChanged }: { b: SlackBot; agents: Agent[]; onOpen: () => void; onChanged: () => void }): ReactNode {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const off = b.status === 'disconnected'
  const chCount = new Set(b.access.map((a) => a.channel)).size
  const who = [...new Set(b.access.map((a) => a.agentId))].flatMap((id) => agents.filter((a) => a.id === id))
  const meta = [b.teamName, b.botName ? `@${b.botName}` : '', chCount > 0 ? L('ui.slackBot.channelsCount', { count: chCount }) : L('ui.slackBot.noChannelsAllowed')].filter(Boolean).join(' · ')

  const reconnect = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await call('slackConnect', { id: b.id })
      onChanged()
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
      <span className={`wa-mark ${off ? 'wa-mark--off' : ''}`}><SlackIcon /></span>
      <div className="grow">
        <div className="row wa-wrap wa-row__title">
          <strong>{b.name}</strong>
          <SlackStatusTag b={b} />
        </div>
        {b.description && <div className="muted small">{b.description}</div>}
        {off && b.error && <div className="small wa-row__error">{b.error}</div>}
        {error && <div className="small wa-row__error" role="alert">{error}</div>}
        {meta && <div className="muted small wa-row__meta">{meta}</div>}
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

function ReplaceTokens({ id, onDone, onCancel }: { id: string; onDone: () => void; onCancel: () => void }): ReactNode {
  const [botToken, setBotToken] = useState('')
  const [appToken, setAppToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = (botToken.trim() || appToken.trim()) && !busy

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError('')
    try {
      await call('slackReplaceTokens', { id, ...(botToken.trim() ? { botToken: botToken.trim() } : {}), ...(appToken.trim() ? { appToken: appToken.trim() } : {}) })
      toast(L('ui.slackBot.tokensReplaced'))
      onDone()
    } catch (err) {
      setError(errText(err))
      setBusy(false)
    }
  }

  return (
    <form className="wa-keys wa-replace" onSubmit={(e) => void submit(e)}>
      <p className="muted small">{L('ui.slackBot.replaceTokensHint')}</p>
      <label className="field">
        <span className="field__label">{L('ui.slackBotAdd.botTokenLabel')}</span>
        <input type="password" autoComplete="off" spellCheck={false} placeholder="xoxb-…" value={botToken} onChange={(e) => setBotToken(e.target.value)} />
      </label>
      <label className="field">
        <span className="field__label">{L('ui.slackBotAdd.appTokenLabel')}</span>
        <input type="password" autoComplete="off" spellCheck={false} placeholder="xapp-…" value={appToken} onChange={(e) => setAppToken(e.target.value)} />
      </label>
      {error && <p className="note note--error" role="alert">{error}</p>}
      <div className="row">
        <span className="grow" />
        <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={onCancel}>{L('ui.slackBotAdd.cancel')}</button>
        <button type="submit" className="btn btn--primary btn--sm" disabled={!ready}>{busy ? L('ui.slackBotAdd.checkingWithSlack') : L('ui.slackBot.replaceTokens')}</button>
      </div>
    </form>
  )
}

function BotScreen({ b, agents, replace, reload, loadError, onBack }: {
  b: SlackBot
  agents: Agent[]
  replace: (b: SlackBot) => void
  reload: () => Promise<void>
  loadError: string
  onBack: () => void
}): ReactNode {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [saved, setSaved] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [pickFor, setPickFor] = useState<string | null>(null)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(savedTimer.current), [])

  const latest = useRef(b)
  latest.current = b
  const queue = useRef<Promise<void>>(Promise.resolve())
  const pending = useRef(0)

  const save = (optimistic: SlackBot, run: () => Promise<SlackBot>): Promise<void> => {
    latest.current = optimistic
    replace(optimistic)
    pending.current++
    const step = async (): Promise<void> => {
      try {
        const kept = await run()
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

  const rename = (name: string): void => go(save({ ...latest.current, name }, () => call('slackUpdate', { id: b.id, name })))
  const describe = (description: string): void => go(save({ ...latest.current, description }, () => call('slackUpdate', { id: b.id, description })))
  const settings = (patch: Partial<SlackBotSettings>): SlackBotSettings => {
    const base = latest.current
    const next = clampSlackSettings({ ...base.settings, ...patch })
    go(save({ ...base, settings: next }, () => call('slackUpdate', { id: b.id, settings: next })))
    return next
  }
  const setAccess = (edit: (rows: SlackAccess[]) => SlackAccess[], names: SlackChannel[] = []): Promise<void> => {
    const base = latest.current
    const next = edit(base.access)
    return save({ ...base, access: next, channels: [...base.channels.filter((c) => !names.some((x) => x.id === c.id)), ...names] }, () => call('slackSetAccess', { id: b.id, access: next }))
  }
  const revoke = (agentId: string, row?: SlackAccess): void => {
    go(setAccess((rows) => rows.filter((r) => r.agentId !== agentId || (row !== undefined && r.channel !== row.channel))))
  }

  const remove = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.slackBot.removeTitle', { name: b.name }),
      body: L('ui.slackBot.removeBody'),
      confirm: L('ui.slackBot.removeBot'),
      danger: true
    })
    if (ok)
      await act('remove', async () => {
        await call('slackRemove', { id: b.id })
        onBack()
      })
  }

  const pickAgent = pickFor ? agents.find((a) => a.id === pickFor) : undefined
  const byAgent = new Map<string, SlackAccess[]>()
  for (const a of b.access) byAgent.set(a.agentId, [...(byAgent.get(a.agentId) ?? []), a])
  const free = agents.filter((a) => isTeam(a) && !byAgent.has(a.id))
  const same = (x: SlackAccess, y: SlackAccess): boolean => x.agentId === y.agentId && x.channel === y.channel
  const adder = (
    <div className="wa-select wa-select--add">
      <Select
        aria-label={L('ui.whatsAppParts.addAgent')}
        placeholder={free.length ? L('ui.whatsAppParts.addAgent') : L('ui.whatsAppParts.allOfThemAreHere')}
        value={null}
        disabled={free.length === 0}
        onChange={(v) => v && setPickFor(v)}
        options={free.map((a) => ({ value: a.id, label: a.role ? `${a.name} · ${a.role}` : a.name }))}
      />
    </div>
  )

  return (
    <>
      <div className="wa-top">
        <button className="btn btn--ghost btn--sm" onClick={onBack}>
          <Icon name="back" size={14} />
          {L('ui.slackBot.title')}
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

      <Card title={L('ui.slackBot.aboutBot')}>
        <label className="field">
          <span className="field__label">{L('ui.slackBotAdd.name')}</span>
          <DraftText label={L('ui.slackBotAdd.name')} value={b.name} maxLength={SLACK_NAME_MAX} required onCommit={rename} />
        </label>
        <label className="field">
          <span className="field__label">{L('ui.slackBotAdd.whatItsFor')}</span>
          <DraftText label={L('ui.slackBotAdd.whatItsFor')} multiline value={b.description} maxLength={SLACK_DESCRIPTION_MAX} placeholder={L('ui.slackBotAdd.whatItsForPlaceholder')} onCommit={describe} />
        </label>
      </Card>

      <Card title={L('ui.slackBot.connection')}>
        <div className="row wa-wrap wa-conn">
          <SlackStatusTag b={b} />
          <span className="tag">Socket Mode</span>
          {b.botName && <span className="mono muted small">@{b.botName}</span>}
          {b.teamName && <span className="muted small">{b.teamName}</span>}
          <span className="grow" />
          <button className="btn btn--sm btn--ghost" disabled={!!busy || replacing} onClick={() => setReplacing(true)}>
            {L('ui.slackBot.replaceTokens')}
          </button>
          {b.status === 'disconnected' ? (
            <button className="btn btn--primary btn--sm" disabled={!!busy} onClick={() => void act('connect', () => call('slackConnect', { id: b.id }))}>
              {busy === 'connect' ? L('ui.whatsApp.connecting') : L('ui.whatsApp.reconnect')}
            </button>
          ) : (
            <button className="btn btn--sm" disabled={!!busy} onClick={() => void act('disconnect', () => call('slackDisconnect', { id: b.id }))}>
              {L('ui.whatsApp.disconnect')}
            </button>
          )}
        </div>
        {b.error && <p className="note note--error">{b.error}</p>}
        {b.status === 'connected' && !b.error && <p className="muted small wa-conn__text">{L('ui.slackBot.connectedHint')}</p>}
        {replacing && <ReplaceTokens id={b.id} onCancel={() => setReplacing(false)} onDone={() => { setReplacing(false); void reload() }} />}
      </Card>

      <Card title={L('ui.whatsAppParts.whoCanUseIt')} lead={L('ui.slackBot.whoCanUseLead')} action={byAgent.size > 0 ? adder : undefined}>
        {byAgent.size === 0 ? (
          <div className="wa-empty">
            <p><strong>{L('ui.whatsAppParts.noAgentHasAccessYet')}</strong></p>
            <p className="muted small">{L('ui.slackBot.pickAgentHint')}</p>
            {adder}
          </div>
        ) : (
          [...byAgent.entries()].map(([agentId, rows]) => {
            const agent = agents.find((a) => a.id === agentId)
            const name = agent?.name ?? L('ui.whatsAppParts.removedAgent')
            const ordered = [...rows.filter((r) => r.channel === ALL_DMS), ...rows.filter((r) => r.channel !== ALL_DMS)]
            return (
              <div className="wa-agent" key={agentId}>
                <div className="wa-agent__head">
                  {agent ? <AgentAvatar agent={agent} size={28} still /> : <span className="wa-who"><Icon name="user" size={15} /></span>}
                  <div className="grow">
                    <strong>{name}</strong> {agent?.role && <span className="muted small">{agent.role}</span>}
                  </div>
                  {agent && isTeam(agent) && (
                    <button className="btn btn--sm btn--ghost" onClick={() => setPickFor(agentId)}>
                      <Icon name="plus" size={14} />
                      {L('ui.slackBot.allowChannel')}
                    </button>
                  )}
                  <button className="icon-btn icon-btn--sm" title={L('ui.whatsAppParts.removeThisAgent')} aria-label={L('ui.whatsAppParts.removeThisAgent')} onClick={() => revoke(agentId)}>
                    <Icon name="trash" size={14} />
                  </button>
                </div>
                {ordered.map((a) => {
                  const allDms = a.channel === ALL_DMS
                  const ch = allDms ? undefined : b.channels.find((c) => c.id === a.channel)
                  const chName = allDms ? L('ui.slackBotAdd.allDms') : ch ? (ch.kind === 'dm' ? ch.name : `#${ch.name}`) : a.channel
                  const holder = slackHolderName(b.access, agents, agentId, a.channel)
                  return (
                    <div className="wa-chat" key={a.channel}>
                      <div className="wa-chat__who">
                        <SlackChannelBadge ch={ch} allDms={allDms} />
                        <div className="grow">
                          <strong className="wa-chat__name">{chName}</strong>
                          {!allDms && <div className="muted small mono">{a.channel}</div>}
                          {holder && <div className="muted small">{L('ui.whatsAppParts.answeredByHolder', { holder })}</div>}
                        </div>
                      </div>
                      <div className="wa-chat__ctl">
                        <AccessPill
                          value={a.level}
                          label={L('ui.whatsAppParts.whatTheAgentMayDo')}
                          options={[
                            { value: 'read', label: L('ui.whatsAppParts.readOnly'), tone: 'read' },
                            { value: 'reply', label: L('ui.whatsAppParts.readAndReply'), tone: 'write', disabled: !!holder, title: holder ? L('ui.whatsAppParts.holderAlreadyAnswersHere', { holder }) : undefined }
                          ]}
                          onChange={(level) => go(setAccess((cur) => cur.map((r) => (same(r, a) ? { ...r, ...(level === 'read' ? { level: 'read', send: 'ask' } : { level: 'reply' }) } : r))))}
                        />
                        {isGroupChannel(a.channel) && a.level === 'reply' && (
                          <div className="wa-select wa-select--wake">
                            <Select
                              aria-label={L('ui.slackBot.whenItAnswersInChannel')}
                              value={a.wake ?? 'called'}
                              onChange={(v) => go(setAccess((cur) => cur.map((r) => (same(r, a) ? { ...r, wake: (v === 'every' ? 'every' : 'called') as SlackWake } : r))))}
                              options={[
                                { value: 'called', label: L('ui.whatsAppParts.onlyWhenCalled') },
                                { value: 'every', label: L('ui.whatsAppParts.atEveryMessage') }
                              ]}
                            />
                          </div>
                        )}
                        {a.level === 'reply' && (
                          <div className="wa-select">
                            <Select
                              aria-label={L('ui.whatsAppParts.howTheAnswerLeaves')}
                              value={a.send}
                              onChange={(v) => go(setAccess((cur) => cur.map((r) => (same(r, a) ? { ...r, send: v === 'auto' ? 'auto' : 'ask' } : r))))}
                              options={[
                                { value: 'ask', label: L('ui.whatsAppParts.asksForApproval') },
                                { value: 'auto', label: L('ui.whatsAppParts.sendsOnItsOwn') }
                              ]}
                            />
                          </div>
                        )}
                        <button className="icon-btn icon-btn--sm" title={L('ui.slackBot.removeChannel')} aria-label={L('ui.slackBot.removeChannel')} onClick={() => revoke(agentId, a)}>
                          <Icon name="x" size={14} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })
        )}
      </Card>

      <Card title={L('ui.whatsAppParts.whenAMessageArrives')} lead={L('ui.slackBot.inboundLead')}>
        <div className="wa-choices" role="radiogroup" aria-label={L('ui.whatsAppParts.whenAMessageArrives')}>
          <button type="button" role="radio" aria-checked={b.settings.inbound === 'store'} className={`wa-choice ${b.settings.inbound === 'store' ? 'is-on' : ''}`} onClick={() => b.settings.inbound !== 'store' && settings({ inbound: 'store' })}>
            <strong>{L('ui.whatsAppParts.onlyKeepsIt')}</strong>
            <span>{L('ui.whatsAppParts.messageIsKeptTheAgentReads')}</span>
          </button>
          <button type="button" role="radio" aria-checked={b.settings.inbound === 'wake'} className={`wa-choice ${b.settings.inbound === 'wake' ? 'is-on' : ''}`} onClick={() => b.settings.inbound !== 'wake' && settings({ inbound: 'wake' })}>
            <strong>{L('ui.whatsAppParts.tellsTheAgent')} <span className="tag tag--agent">{L('ui.whatsAppParts.recommended')}</span></strong>
            <span>{L('ui.whatsAppParts.agentIsToldRightAwayAndPrepares')}</span>
          </button>
        </div>
        <div className="wa-toggles">
          <div className="key-row" role="group" aria-labelledby="sl-thread-title">
            <div className="grow">
              <strong id="sl-thread-title">{L('ui.slackBot.replyInThread')}</strong>
              <p className="muted small">{L('ui.slackBot.replyInThreadHint')}</p>
            </div>
            <Toggle on={b.settings.replyInThread} onChange={(v) => settings({ replyInThread: v })} />
          </div>
          <div className="key-row" role="group" aria-labelledby="sl-eyes-title">
            <div className="grow">
              <strong id="sl-eyes-title">{L('ui.slackBot.reactOnWake')}</strong>
              <p className="muted small">{L('ui.slackBot.reactOnWakeHint')}</p>
            </div>
            <Toggle on={b.settings.reactOnWake} onChange={(v) => settings({ reactOnWake: v })} />
          </div>
        </div>
        <label className="field" style={{ marginTop: 12 }}>
          <span className="field__label">{L('ui.slackBot.allowedUsersLabel')}</span>
          <DraftText
            label={L('ui.slackBot.allowedUsersLabel')}
            value={b.settings.allowedUsers.join(', ')}
            maxLength={2000}
            placeholder="U01ABC2DEF3, U02XYZ9QWE4"
            onCommit={(raw) => { settings({ allowedUsers: cleanUserIds(raw) }) }}
          />
          <span className="hint">{L('ui.slackBot.allowedUsersHint')}</span>
        </label>
      </Card>

      <Card title={L('ui.whatsAppParts.limits')} lead={L('ui.slackBot.limitsLead')}>
        <div className="wa-quotas">
          <LimitRow
            label={L('ui.whatsAppParts.messagesPerDay')}
            value={b.settings.dailyLimit}
            onCommit={(v) => settings({ dailyLimit: v }).dailyLimit}
            used={b.sentToday}
            caption={L('ui.whatsAppParts.todayFmtOfFmt2AtMostFmt3', { fmt: b.sentToday.toLocaleString(), fmt2: b.settings.dailyLimit.toLocaleString(), fmt3: SLACK_LIMITS.dailyMax.toLocaleString() })}
          />
        </div>
      </Card>

      <Card title={L('ui.slackBot.removeBot')} lead={L('ui.slackBot.removeBody')}>
        <button className="btn btn--danger" disabled={busy === 'remove'} onClick={() => void remove()}>
          {busy === 'remove' ? L('ui.whatsApp.removing') : L('ui.slackBot.removeBot')}
        </button>
      </Card>

      {pickAgent && <SlackChannelPicker b={b} agent={pickAgent} onClose={() => setPickFor(null)} onSubmit={(rows, names) => setAccess((cur) => [...cur, ...rows], names)} />}
    </>
  )
}
