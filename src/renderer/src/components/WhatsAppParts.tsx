// WhatsApp for agents, the small pieces the number's screen is built from: its cards (who may use it,
// what happens when a message arrives, the limits) and the helpers they share.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ALL_CHATS, isGroupChat, limitsOf, MEDIA_OUT_MAX, replyHolder, type WhatsAppAccess, type WhatsAppChat, type WhatsAppNumber, type WhatsAppSettings, type WhatsAppWake } from '../../../shared/whatsapp'
import { call } from '../rpc'
import { isTeam, type Agent } from '../store'
import { confirmDialog } from './Dialogs'
import { Card, Toggle } from './Pages'
import { AccessPill } from './AccessPill'
import { Select } from './Select'
import { AgentAvatar, Icon, UsageBar } from './ui'

// What a person reads when a call failed: the core's sentence, without the transport's prefix.
export const errText = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))

export const phoneText = (digits?: string): string => (digits ? `+${digits}` : '')

const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? `${words[0]![0] ?? ''}${words[1]![0] ?? ''}` : (words[0] ?? '').slice(0, 2)
  return letters.toUpperCase() || '?'
}

// The chat bubble of WhatsApp, drawn like the app's other icons.
export function WaIcon({ size = 18 }: { size?: number }): ReactNode {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 20l1.3-4.1A8 8 0 1 1 8.4 19L4 20z" />
      <path d="M9.2 8.6c-.5 2.6 3 6 5.8 6l1-1.6-1.9-1-.9.8c-.9-.3-1.9-1.3-2.2-2.2l.8-.9-1-1.9-1.6.8z" />
    </svg>
  )
}

export function StatusTag({ n }: { n: WhatsAppNumber }): ReactNode {
  if (n.status === 'connected') return <span className="tag tag--ok">{L('ui.whatsAppParts.connected')}</span>
  if (n.status === 'connecting')
    return (
      <span className="tag wa-tag-live">
        <span className="pulse" />
        {L('ui.whatsAppParts.connecting')}
      </span>
    )
  if (n.status === 'pairing') return <span className="tag tag--warn">{L('ui.whatsAppParts.waitingForThePhone')}</span>
  return <span className="tag tag--warn">{L('ui.whatsAppParts.disconnected')}</span>
}

function Who({ chat, all }: { chat?: WhatsAppChat; all?: boolean }): ReactNode {
  if (all || (chat && isGroupChat(chat.id))) return <span className="wa-who"><Icon name="users" size={15} /></span>
  return <span className="wa-who">{initialsOf(chat?.name ?? '?')}</span>
}

export const ChatWho = Who

// A text that is typed locally and saved when you leave the field: a screen that reads again
// (a number's status changed) must not wipe what is being typed.
export function DraftText({ value, onCommit, label, multiline, maxLength, placeholder, required, className }: {
  value: string
  onCommit: (v: string) => void
  label: string
  multiline?: boolean
  maxLength: number
  placeholder?: string
  required?: boolean
  className?: string
}): ReactNode {
  const [text, setText] = useState(value)
  const [empty, setEmpty] = useState(false)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(value)
  }, [value])
  const finish = (): void => {
    focused.current = false
    const next = text.trim()
    // A required field left empty is not saved: it says so until the person types again.
    if (required && !next) return setEmpty(true)
    setEmpty(false)
    if (next === value.trim()) return setText(value)
    setText(next)
    onCommit(next)
  }
  const shared = {
    value: text,
    maxLength,
    placeholder,
    className,
    'aria-label': label,
    'aria-invalid': empty || undefined,
    onFocus: () => { focused.current = true },
    onBlur: finish,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setEmpty(false)
      setText(e.target.value)
    }
  }
  const field = multiline ? (
    <textarea {...shared} rows={2} />
  ) : (
    <input {...shared} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  )
  return empty ? (
    <>
      {field}
      <span className="field__error" role="alert">{L('ui.whatsAppParts.thisFieldCantBeEmpty')}</span>
    </>
  ) : (
    field
  )
}

// A number typed as digits only. `onCommit` brings it inside what is allowed and answers with the
// number kept, which is what the field then shows.
export function DigitsField({ value, onCommit, label }: { value: number; onCommit: (n: number) => number; label: string }): ReactNode {
  const [text, setText] = useState(String(value))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(String(value))
  }, [value])
  const finish = (): void => {
    focused.current = false
    const n = Number(text)
    if (!text || !Number.isFinite(n)) return setText(String(value))
    // The same number as before: nothing to save, so no call and no "Salvo".
    if (n === value) return setText(String(value))
    setText(String(onCommit(n)))
  }
  return (
    <input
      className="wa-digits"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={label}
      value={text}
      onFocus={() => { focused.current = true }}
      onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 7))}
      onBlur={finish}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

// ---------- how an agent takes part in a conversation ----------

// One choice for a conversation: the agent answers alone, asks first, or only reads.
export type AccessMode = 'auto' | 'ask' | 'read'

export const modeOf = (a: Pick<WhatsAppAccess, 'level' | 'send'>): AccessMode => (a.level !== 'reply' ? 'read' : a.send === 'auto' ? 'auto' : 'ask')

export const levelOf = (mode: AccessMode): Pick<WhatsAppAccess, 'level' | 'send'> => (mode === 'read' ? { level: 'read', send: 'ask' } : { level: 'reply', send: mode })

// The name of another agent that already answers this conversation (or every conversation): only one answers.
export const holderName = (access: readonly WhatsAppAccess[], agents: readonly Agent[], agentId: string, chat: string): string | undefined => {
  const id = replyHolder(access, agentId, chat)
  return id === undefined ? undefined : (agents.find((a) => a.id === id)?.name ?? L('ui.whatsAppParts.removedAgent'))
}

// The three ways side by side, so the choice is made in one look. `holder`: another agent already
// answers there, so this one can only read (the other two say why when hovered).
export function ModeChoice({ value, onChange, holder }: { value: AccessMode; onChange: (mode: AccessMode) => void; holder?: string }): ReactNode {
  const taken = holder ? L('ui.whatsAppParts.holderAlreadyAnswersHere', { holder }) : undefined
  const off = (mode: AccessMode): boolean => mode !== 'read' && !!holder
  return (
    <AccessPill
      value={value}
      label={L('ui.whatsAppParts.whatTheAgentMayDo')}
      options={(
        [
          ['auto', L('ui.whatsAppParts.sendsByItself'), 'write'],
          ['ask', L('ui.whatsAppParts.asksMeFirst'), 'ask'],
          ['read', L('ui.whatsAppParts.readOnly'), 'read']
        ] as const
      ).map(([mode, label, tone]) => ({ value: mode, label, tone, disabled: off(mode), title: off(mode) ? taken : undefined }))}
      onChange={onChange}
    />
  )
}

// In a group: only when someone calls the agent, or at every message. Shown where the agent answers.
export function WakeChoice({ a, onChange }: { a: WhatsAppAccess; onChange: (wake: WhatsAppWake) => void }): ReactNode {
  if (!isGroupChat(a.chat) || a.level !== 'reply') return null
  return (
    <div className="wa-select wa-select--wake">
      <Select
        aria-label={L('ui.whatsAppParts.whenItAnswersInTheGroup')}
        value={a.wake ?? 'called'}
        onChange={(v) => onChange(v === 'every' ? 'every' : 'called')}
        options={[
          { value: 'called', label: L('ui.whatsAppParts.onlyWhenCalled') },
          { value: 'every', label: L('ui.whatsAppParts.atEveryMessage') }
        ]}
      />
    </div>
  )
}

// What a row lets out with nobody looking, said under it: anyone who writes, or a whole group at every message.
export function AloneWarning({ n, a }: { n: WhatsAppNumber; a: WhatsAppAccess }): ReactNode {
  if (a.level !== 'reply' || a.send !== 'auto' || n.kind === 'cloud') return null
  const text = a.chat === ALL_CHATS ? L('ui.whatsAppParts.itAppliesToAnyoneTheFirst') : isGroupChat(a.chat) && a.wake === 'every' ? L('ui.whatsAppParts.everyGroupMessageAnsweredAlone') : ''
  return text ? (
    <p className="hint hint--warn wa-chat__warn">
      <Icon name="shield" size={13} />
      {text}
    </p>
  ) : null
}

// ---------- who may use the number ----------

type HistoryNote = { ok: boolean; text: string }

// Asks the phone for the conversation's earlier messages. Only a connected number can, and only
// for one specific conversation. The answer (or the reason it failed) goes up to the row, which shows it under itself.
function HistoryButton({ n, chat, onNote }: { n: WhatsAppNumber; chat: string; onNote: (note: HistoryNote | null) => void }): ReactNode {
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const run = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    onNote(null)
    try {
      await call('whatsappHistory', { id: n.id, chat })
      if (alive.current) onNote({ ok: true, text: L('ui.whatsAppParts.askedThePhoneIfItIsOnThe') })
    } catch (e) {
      if (alive.current) onNote({ ok: false, text: errText(e) })
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const label = L('ui.whatsAppParts.bringEarlierMessages')
  return (
    <button className="icon-btn icon-btn--sm" title={label} aria-label={label} disabled={busy} onClick={() => void run()}>
      {busy ? <span className="spinner wa-inline-spinner wa-spin" /> : <Icon name="clock" size={14} />}
    </button>
  )
}

function AccessRow({ n, a, holder, onChange, onRemove }: { n: WhatsAppNumber; a: WhatsAppAccess; holder?: string; onChange: (patch: Partial<WhatsAppAccess>) => void; onRemove: () => void }): ReactNode {
  const [note, setNote] = useState<HistoryNote | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  // The note stays under the row for a few seconds; a problem stays a little longer so it can be read.
  const onNote = (next: HistoryNote | null): void => {
    clearTimeout(timer.current)
    setNote(next)
    if (next) timer.current = setTimeout(() => setNote(null), next.ok ? 5000 : 8000)
  }
  const all = a.chat === ALL_CHATS
  const chat = all ? undefined : n.chats.find((c) => c.id === a.chat)
  const name = all ? L('ui.whatsAppParts.everyConversation') : (chat?.name ?? L('ui.whatsAppParts.unnamedConversation'))
  return (
    <div className="wa-chat">
      <div className="wa-chat__who">
        <Who chat={chat} all={all} />
        <div className="grow">
          <strong className="wa-chat__name">{name}</strong>
          {all ? <div className="muted small">{L('ui.whatsAppParts.whoeverWritesToThisNumber')}</div> : isGroupChat(a.chat) ? <div className="muted small">{L('ui.whatsAppParts.group')}</div> : chat?.phone && <div className="muted small">{phoneText(chat.phone)}</div>}
          {holder && <div className="muted small">{L('ui.whatsAppParts.answeredByHolder', { holder })}</div>}
        </div>
      </div>
      <div className="wa-chat__ctl">
        {!all && n.kind !== 'cloud' && n.status === 'connected' && <HistoryButton n={n} chat={a.chat} onNote={onNote} />}
        <AccessPill
          value={a.level}
          label={L('ui.whatsAppParts.whatTheAgentMayDo')}
          options={[
            { value: 'read', label: L('ui.whatsAppParts.readOnly'), tone: 'read' },
            // One agent answers a conversation: while another does, this one can only read.
            { value: 'reply', label: L('ui.whatsAppParts.readAndReply'), tone: 'write', disabled: !!holder, title: holder ? L('ui.whatsAppParts.holderAlreadyAnswersHere', { holder }) : undefined }
          ]}
          onChange={(level) => onChange(level === 'read' ? { level: 'read', send: 'ask' } : { level: 'reply' })}
        />
        <WakeChoice a={a} onChange={(wake) => onChange({ wake })} />
        {a.level === 'reply' && (
          <div className="wa-select">
            <Select
              aria-label={L('ui.whatsAppParts.howTheAnswerLeaves')}
              value={a.send}
              onChange={(v) => onChange({ send: v === 'auto' ? 'auto' : 'ask' })}
              options={[
                { value: 'ask', label: L('ui.whatsAppParts.asksForApproval') },
                { value: 'auto', label: L('ui.whatsAppParts.sendsOnItsOwn') }
              ]}
            />
          </div>
        )}
        <button className="icon-btn icon-btn--sm" title={L('ui.whatsAppParts.removeThisConversation')} aria-label={L('ui.whatsAppParts.removeThisConversation')} onClick={onRemove}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {note && (
        <p className={`hint wa-history ${note.ok ? 'wa-history--ok' : 'wa-history--err'}`} role={note.ok ? 'status' : 'alert'}>
          {note.text}
        </p>
      )}
      <AloneWarning n={n} a={a} />
    </div>
  )
}

export function AccessCard({ n, agents, onAccess, onPick, onRevoke }: {
  n: WhatsAppNumber
  agents: Agent[]
  // Changes the list by what it is now: the screen applies the change to the newest copy of it.
  onAccess: (edit: (rows: WhatsAppAccess[]) => WhatsAppAccess[]) => void
  onPick: (agentId: string) => void
  // Takes an agent off this number: all its conversations, or only the one row given.
  onRevoke: (agentId: string, row?: WhatsAppAccess) => void
}): ReactNode {
  const byAgent = new Map<string, WhatsAppAccess[]>()
  for (const a of n.access) byAgent.set(a.agentId, [...(byAgent.get(a.agentId) ?? []), a])
  // The "every conversation" row first, then the others in the order they were given.
  const ordered = (rows: WhatsAppAccess[]): WhatsAppAccess[] => [...rows.filter((r) => r.chat === ALL_CHATS), ...rows.filter((r) => r.chat !== ALL_CHATS)]
  const free = agents.filter((a) => isTeam(a) && !byAgent.has(a.id))
  const same = (x: WhatsAppAccess, y: WhatsAppAccess): boolean => x.agentId === y.agentId && x.chat === y.chat
  const adder = (
    <div className="wa-select wa-select--add">
      <Select
        aria-label={L('ui.whatsAppParts.addAgent')}
        placeholder={free.length ? L('ui.whatsAppParts.addAgent') : L('ui.whatsAppParts.allOfThemAreHere')}
        value={null}
        disabled={free.length === 0}
        onChange={(v) => v && onPick(v)}
        options={free.map((a) => ({ value: a.id, label: a.role ? `${a.name} · ${a.role}` : a.name }))}
      />
    </div>
  )
  const removeAgent = async (agentId: string, name: string): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.whatsAppParts.removeNameFromThisNumber', { name }),
      body: L('ui.whatsAppParts.itStopsReadingAndSending'),
      confirm: L('ui.whatsAppParts.remove'),
      danger: true
    })
    if (ok) onRevoke(agentId)
  }
  return (
    <Card title={L('ui.whatsAppParts.whoCanUseIt')} lead={L('ui.whatsAppParts.agentCantSeeAnyConversation')} action={byAgent.size > 0 ? adder : undefined}>
      {byAgent.size === 0 ? (
        <div className="wa-empty">
          <p>
            <strong>{L('ui.whatsAppParts.noAgentHasAccessYet')}</strong>
          </p>
          <p className="muted small">{agents.some(isTeam) ? L('ui.whatsAppParts.pickAnAgentThenTheConversations') : L('ui.whatsAppParts.createAnAgentFirstThenCome')}</p>
          {adder}
        </div>
      ) : (
        [...byAgent.entries()].map(([agentId, rows]) => {
          const agent = agents.find((a) => a.id === agentId)
          const name = agent?.name ?? L('ui.whatsAppParts.removedAgent')
          return (
            <div className="wa-agent" key={agentId}>
              <div className="wa-agent__head">
                {agent ? <AgentAvatar agent={agent} size={28} still /> : <span className="wa-who"><Icon name="user" size={15} /></span>}
                <div className="grow">
                  <strong>{name}</strong> {agent?.role && <span className="muted small">{agent.role}</span>}
                </div>
                {agent && isTeam(agent) && (
                  <button className="btn btn--sm btn--ghost" onClick={() => onPick(agentId)}>
                    <Icon name="plus" size={14} />
                    {L('ui.whatsAppParts.allowAConversation')}
                  </button>
                )}
                <button className="icon-btn icon-btn--sm" title={L('ui.whatsAppParts.removeThisAgent')} aria-label={L('ui.whatsAppParts.removeThisAgent')} onClick={() => void removeAgent(agentId, name)}>
                  <Icon name="trash" size={14} />
                </button>
              </div>
              {ordered(rows).map((a) => (
                <AccessRow
                  key={a.chat}
                  n={n}
                  a={a}
                  holder={holderName(n.access, agents, agentId, a.chat)}
                  onChange={(patch) => onAccess((rows) => rows.map((r) => (same(r, a) ? { ...r, ...patch } : r)))}
                  onRemove={() => onRevoke(agentId, a)}
                />
              ))}
            </div>
          )
        })
      )}
    </Card>
  )
}

// ---------- when a message arrives ----------

export function InboundCard({ n, onSettings }: { n: WhatsAppNumber; onSettings: (patch: Partial<WhatsAppSettings>) => void }): ReactNode {
  const s = n.settings
  const choice = (id: WhatsAppSettings['inbound'], title: ReactNode, text: string): ReactNode => (
    <button type="button" role="radio" aria-checked={s.inbound === id} className={`wa-choice ${s.inbound === id ? 'is-on' : ''}`} onClick={() => s.inbound !== id && onSettings({ inbound: id })}>
      <strong>{title}</strong>
      <span>{text}</span>
    </button>
  )
  return (
    <Card title={L('ui.whatsAppParts.whenAMessageArrives')} lead={L('ui.whatsAppParts.itAppliesToTheConversations')}>
      <div className="wa-choices" role="radiogroup" aria-label={L('ui.whatsAppParts.whenAMessageArrives')}>
        {choice('store', L('ui.whatsAppParts.onlyKeepsIt'), L('ui.whatsAppParts.messageIsKeptTheAgentReads'))}
        {choice(
          'wake',
          <>
            {L('ui.whatsAppParts.tellsTheAgent')} <span className="tag tag--agent">{L('ui.whatsAppParts.recommended')}</span>
          </>,
          L('ui.whatsAppParts.agentIsToldRightAwayAndPrepares')
        )}
      </div>
      <div className="wa-toggles">
        <div className="key-row" role="group" aria-labelledby="wa-read-title">
          <div className="grow">
            <strong id="wa-read-title">{L('ui.whatsAppParts.markAsReadWhenTheAgentReads')}</strong>
            <p className="muted small">{L('ui.whatsAppParts.inConversationsWithReadAnd')}</p>
          </div>
          <Toggle on={s.markRead} onChange={(v) => onSettings({ markRead: v })} />
        </div>
        <div className="key-row" role="group" aria-labelledby="wa-pause-title">
          <div className="grow">
            <strong id="wa-pause-title">{L('ui.whatsAppParts.pauseWhenIAnswerFromThePhone')}</strong>
            <p className="muted small">
              {s.pauseOnHumanMin > 0
                ? L('ui.whatsAppParts.ifYouStepIntoTheConversation', { pauseOnHumanMin: s.pauseOnHumanMin })
                : L('ui.whatsAppParts.offTheAgentsCarryOnEvenIf')}
            </p>
          </div>
          <Toggle on={s.pauseOnHumanMin > 0} onChange={(v) => onSettings({ pauseOnHumanMin: v ? 30 : 0 })} />
        </div>
      </div>
    </Card>
  )
}

// ---------- limits ----------

// One limit on one line: its name, the number, and how much of it today already used.
export function LimitRow({ label, value, onCommit, used, caption }: { label: string; value: number; onCommit: (n: number) => number; used?: number; caption: string }): ReactNode {
  return (
    <div className="wa-quota">
      <span className="wa-quota__label">{label}</span>
      <DigitsField label={label} value={value} onCommit={onCommit} />
      <div className="wa-quota__use">
        {used !== undefined && <UsageBar used={used} limit={value} />}
        <span className="muted small">{caption}</span>
      </div>
    </div>
  )
}

// A number linked by QR goes around Meta's rules: say plainly what that can cost, before and after linking it.
export function BanRisk(): ReactNode {
  return (
    <div className="wa-risk" role="note">
      <Icon name="shield" size={16} />
      <div>
        <strong>{L('ui.whatsAppParts.banRiskTitle')}</strong>
        <p>{L('ui.whatsAppParts.banRiskBody')}</p>
      </div>
    </div>
  )
}

export function LimitsCard({ n, onSettings }: { n: WhatsAppNumber; onSettings: (patch: Partial<WhatsAppSettings>) => WhatsAppSettings }): ReactNode {
  const s = n.settings
  // The screen clamps the change (the new-conversations ceiling follows the daily one) and answers with
  // what was kept, which is what the field shows.
  const commit = (field: 'dailyLimit' | 'newChatsLimit', v: number): number =>
    onSettings(field === 'dailyLimit' ? { dailyLimit: v } : { newChatsLimit: v })[field]
  const fmt = (v: number): string => v.toLocaleString()
  const mb = Math.round(MEDIA_OUT_MAX / 1024 / 1024)
  const max = limitsOf(n.kind)
  const newMax = Math.min(s.dailyLimit, max.newChatsMax) // new conversations never pass the day's messages
  return (
    <Card title={L('ui.whatsAppParts.limits')} lead={L('ui.whatsAppParts.howManyMessagesTheAgents')}>
      <div className="wa-quotas">
        <LimitRow
          label={L('ui.whatsAppParts.messagesPerDay')}
          value={s.dailyLimit}
          onCommit={(v) => commit('dailyLimit', v)}
          used={n.sentToday}
          caption={L('ui.whatsAppParts.todayFmtOfFmt2AtMostFmt3', { fmt: fmt(n.sentToday), fmt2: fmt(s.dailyLimit), fmt3: fmt(max.dailyMax) })}
        />
        <LimitRow
          label={L('ui.whatsAppParts.newConversationsPerDay')}
          value={s.newChatsLimit}
          onCommit={(v) => commit('newChatsLimit', v)}
          used={n.newToday}
          caption={L('ui.whatsAppParts.todayFmtOfFmt2AtMostFmt3', { fmt: fmt(n.newToday), fmt2: fmt(s.newChatsLimit), fmt3: fmt(newMax) })}
        />
      </div>
      <ul className="wa-notes">
        {n.kind === 'cloud' && (
          <li>
            <Icon name="lock" size={14} />
            <span>{L('ui.whatsAppParts.cloudFirstMessageAsks')}</span>
          </li>
        )}
        <li>
          <Icon name="clock" size={14} />
          <span>{n.kind === 'cloud' ? L('ui.whatsAppParts.freeTextOnlyUpTo24HAfter') : L('ui.whatsAppParts.fewSecondsBetweenMessages')}</span>
        </li>
        <li>
          <Icon name="clip" size={14} />
          <span>{L('ui.whatsAppParts.fileUpToMbMbOrAPollCounts', { mb })}</span>
        </li>
      </ul>
    </Card>
  )
}
