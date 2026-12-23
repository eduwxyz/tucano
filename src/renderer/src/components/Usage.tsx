// Uso e limites: this month at a glance (by day, by agent, by model), the
// Claude and Codex subscriptions' windows, and where each agent will end the month.
import { L, locale } from '../../../shared/lang'
import { resetsIn } from '../../../shared/quota-window'
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { amAdmin, ENGINES, isTeam, loadQuotas, refreshQuotas, loadUsage, modelInfo, navigate, receipts, useStore, workingOn, type Account, type Agent, type CodexQuota, type EngineId, type EngineStatus, type ProviderQuota, type Quota, type QuotasSnapshot, type QuotaWindow, type UsageReport } from '../store'
import { Executions, toExecutions } from './Executions'
import { Sheet } from './Pages'
import { AdminOnly } from './People'
import { AgentAvatar, duration, Icon, shortTime, tokens, usd } from './ui'

const DAY = 86_400_000
const APP = 'app' // the chart's one color for the app's own turns: router, memory, the Tuca
const MODEL_COLORS = ['var(--accent)', 'var(--c-violet)', 'var(--c-teal)', 'var(--c-sky)', 'var(--text-3)']

const cap = (s: string): string => s.charAt(0).toLocaleUpperCase(locale()) + s.slice(1)
// When a window that's over started over: the time today, the date before that.
const resetAt = (at: number): string => {
  const today = new Date(at).toDateString() === new Date().toDateString()
  return today ? L('ui.usage.resetAtShorttime', { shortTime: shortTime(at) }) : L('ui.usage.resetOnShorttime', { shortTime: shortTime(at) })
}

// The app's own turns go under one name; agents keep theirs.
function whoOf(id: string, agents: Agent[]): { key: string; name: string; color: string } {
  const a = agents.find((x) => x.id === id)
  if (a && isTeam(a)) return { key: a.id, name: a.name, color: a.customColor ?? `var(--c-${a.color})` }
  return { key: APP, name: L('ui.usage.behindTheScenes'), color: 'var(--text-3)' }
}

// How each harness in use pays: the person's plan, an API key, a gateway, or the providers' logins.
const PAYS = (): Record<NonNullable<EngineStatus['route']>, string> => ({
  plan: L('ui.usage.onTheSubscription'),
  apikey: L('ui.usage.billedPerTokenOnTheApiKey'),
  gateway: L('ui.usage.throughTheGateway'),
  providers: L('ui.usage.throughTheProvidersItsSigned'),
  endpoint: L('ui.usage.billedPerTokenOnYourEndpoint')
})

function useBilling(u: UsageReport | null): { id: EngineId; label: string; status: EngineStatus }[] {
  const engines = useStore((s) => s.settings.engines)
  const used = new Set(u?.models.map((m) => m.engine))
  const ids = (Object.keys(engines) as EngineId[]).filter((id) => (used.size ? used.has(id) : engines[id].loggedIn && !engines[id].off && !engines[id].soon))
  return ids.map((id) => ({ id, label: ENGINES[id].label, status: engines[id] }))
}

export function UsagePage(): ReactNode {
  const [u, setU] = useState<UsageReport | null>(null)
  // Recomputed whenever a reply lands with its receipt.
  const count = useStore((s) => receipts(s).length)
  // Execuções also catches up when a reply ends with no receipt (one that failed before any usage).
  const ended = useStore((s) => `${count}:${[...workingOn(s).values()].map((m) => m.id).join()}`)
  // What the team spends is the admins' (a member can still land here from the search).
  const admin = useStore(amAdmin)
  useEffect(() => void (admin && loadUsage().then(setU)), [count, admin])
  // Brought here for the executions (the Report's link): straight to them, already filtered.
  const wanted = useStore((s) => (s.view?.kind === 'usage' ? s.view.executions : undefined))
  const billing = useBilling(u)
  const allPlan = billing.length > 0 && billing.every((b) => b.status.route === 'plan')

  const subtitle = (
    <>
      {allPlan ? L('ui.usage.everythingRunsOnYourSubscriptions') : L('ui.usage.whatTheAgentsSpendAndWhere')}
      {!allPlan && billing.length > 0 && (
        <span className="usage-billing">
          {billing.map((b) => (
            <span key={b.id} className={`tag ${b.status.route === 'apikey' ? 'tag--warn' : ''}`} title={b.status.account}>
              {b.label}: {b.status.route ? PAYS()[b.status.route] : (b.status.account ?? L('ui.usage.notSignedIn'))}
              {b.status.route === 'gateway' && b.status.gateway ? ` ${b.status.gateway}` : ''}
            </span>
          ))}
        </span>
      )}
    </>
  )

  if (!admin)
    return (
      <Sheet wide title={L('ui.usage.usageAndLimits')}>
        <AdminOnly>{L('ui.usage.onlyAnAdminSeesTheTucanos')}</AdminOnly>
      </Sheet>
    )
  return (
    <Sheet wide title={L('ui.usage.usageAndLimits')} lede={subtitle}>
      {!u ? (
        <p className="read-empty">{L('ui.usage.doingTheMath')}</p>
      ) : (
        <>
          <button className="btn btn--ghost btn--sm usage-jump" onClick={toExecutions}>
            {L('ui.usage.seeExecutions')}
          </button>
          {/* The providers' own windows sit above the month's chart: what is left now, against what
              the month has spent. The panel also carries the per-account and OpenCode Go readings
              the subscriptions page used to show in separate cards. */}
          <Quotas />
          <Month u={u} claude={billing.find((b) => b.id === 'claude')?.status} />
          <Agents u={u} />
          <div className="usage-grid">
            <Models u={u} />
            <Backstage u={u} />
          </div>
          <Executions key={JSON.stringify(wanted ?? {})} filter={wanted} refresh={ended} />
        </>
      )}
    </Sheet>
  )
}

// ---------- the month ----------

function Month({ u, claude }: { u: UsageReport; claude?: EngineStatus }): ReactNode {
  const agents = useStore((s) => s.agents)
  const [hover, setHover] = useState<number | null>(null)
  const name = cap(new Date(u.monthStart).toLocaleDateString(locale(), { month: 'long', year: 'numeric' }))
  const lastName = new Date(new Date(u.monthStart).setMonth(new Date(u.monthStart).getMonth() - 1)).toLocaleDateString(locale(), { month: 'long' })

  // Each day, stacked by who (biggest spender at the bottom), in the order of the month's totals.
  const order = [...new Set(u.who.map((w) => whoOf(w.id, agents).key))]
  const days = u.days.map((d) => {
    const parts = new Map<string, number>()
    for (const [id, t] of Object.entries(d)) {
      const k = whoOf(id, agents).key
      parts.set(k, (parts.get(k) ?? 0) + t)
    }
    return { total: [...parts.values()].reduce((a, b) => a + b, 0), parts: order.flatMap((k) => (parts.get(k) ? [{ key: k, tokens: parts.get(k)! }] : [])) }
  })
  const peak = Math.max(1, ...days.map((d) => d.total))
  const legend = order.map((k) => (k === APP ? { key: k, name: L('ui.usage.behindTheScenes'), color: 'var(--text-3)' } : whoOf(k, agents)))
  const color = (k: string): string => legend.find((l) => l.key === k)?.color ?? 'var(--text-3)'

  // The big number counts every token, as the CLI does; limits weigh cache reads a tenth (countedTokens).
  const delta = u.lastMonthRaw ? Math.round(((u.raw - u.lastMonthRaw) / u.lastMonthRaw) * 100) : undefined
  const shown = hover !== null ? days[hover] : undefined

  return (
    <section className="usage-month">
      <div className="usage-month__head">
        <div>
          <span className="usage-eyebrow">{name}</span>
          <div className="usage-month__total">
            <strong>{tokens(u.raw)}</strong>
            <span>tokens</span>
          </div>
          {u.raw > 0 && <span className="usage-month__cache muted small">{L('ui.usage.percentReReadFromTheCache', { percent: percent(u.cacheRead / u.raw) })}</span>}
          <span className="muted small">
            {delta === undefined ? (
              L('ui.usage.firstMonthWithRecordedUsage')
            ) : (
              <>
                <span className={`usage-delta ${delta > 0 ? 'is-up' : 'is-down'}`}>
                  <Icon name={delta > 0 ? 'up' : 'down'} size={11} /> {Math.abs(delta)}%
                </span>{' '}
                {L('ui.usage.vsTheSamePointInLastname', { lastName })}
              </>
            )}
          </span>
        </div>
        <dl className="usage-facts">
          <div>
            <dt>{L('ui.usage.replies')}</dt>
            <dd>{u.replies.toLocaleString(locale())}</dd>
          </div>
          <div>
            <dt>{L('ui.usage.averageTime')}</dt>
            <dd>{u.replies ? duration(u.avgMs) : '—'}</dd>
          </div>
          {claude && <ApiCost usd={u.apiUsd} claude={claude} />}
        </dl>
      </div>

      <div className="usage-chart" onMouseLeave={() => setHover(null)}>
        <span className="usage-chart__peak">{tokens(peak)}</span>
        <div className="usage-chart__bars">
          {Array.from({ length: u.daysInMonth }, (_, i) => {
            const d = days[i]
            const today = i === days.length - 1
            return (
              <div
                key={i}
                className={`usage-chart__day ${d ? '' : 'is-future'} ${today ? 'is-today' : ''} ${hover === i ? 'is-hover' : ''}`}
                onMouseEnter={() => setHover(d ? i : null)}
              >
                <div className="usage-chart__stack" style={{ height: d ? `${Math.max(d.total ? 2 : 0, (d.total / peak) * 100)}%` : undefined, '--i': i } as CSSProperties}>
                  {d?.parts.map((p) => <i key={p.key} style={{ flexGrow: p.tokens, background: color(p.key) }} />)}
                </div>
              </div>
            )
          })}
        </div>
        <div className="usage-chart__axis">
          {Array.from({ length: u.daysInMonth }, (_, i) => (
            <span key={i}>{i === days.length - 1 ? L('ui.usage.today') : i === 0 || (i + 1) % 7 === 1 ? i + 1 : ''}</span>
          ))}
        </div>
        {shown && hover !== null && (
          <div className={`usage-tip ${hover / u.daysInMonth > 0.6 ? 'is-left' : ''}`} style={{ '--x': `${((hover + 0.5) / u.daysInMonth) * 100}%` } as CSSProperties}>
            <strong>{cap(new Date(u.monthStart + hover * DAY + DAY / 2).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</strong>
            <span className="usage-tip__total">{shown.total ? `${tokens(shown.total)} tokens` : L('ui.usage.noUsage')}</span>
            {[...shown.parts].reverse().map((p) => (
              <span key={p.key} className="usage-tip__row">
                <i style={{ background: color(p.key) }} />
                {legend.find((l) => l.key === p.key)?.name}
                <b>{tokens(p.tokens)}</b>
              </span>
            ))}
          </div>
        )}
      </div>

      {legend.length > 0 && (
        <div className="usage-legend">
          {legend.map((l) => (
            <span key={l.key}>
              <i style={{ background: l.color }} />
              {l.name}
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

// Only Claude Code reports a price; what it means depends on how it's logged in.
function ApiCost({ usd: v, claude }: { usd: number; claude: EngineStatus }): ReactNode {
  const [label, hint] =
    claude.route === 'plan'
      ? [L('ui.usage.worthOnTheApi'), L('ui.usage.whatTheSameClaudeCodeUsage')]
      : claude.route === 'apikey'
        ? [L('ui.usage.apiCost'), L('ui.usage.costClaudeCodeReportedSigned')]
        : [L('ui.usage.listPrice'), L('ui.usage.apiPriceForTheClaudeCode')]
  return (
    <div title={hint}>
      <dt>{label}</dt>
      <dd>{usd(v)}</dd>
      {claude.route === 'apikey' && <span className="usage-facts__note">{L('ui.usage.billedPerToken')}</span>}
    </div>
  )
}

// ---------- folding the other quota readings into the providers panel ----------

// Upstream's Usage page gives each added account and OpenCode Go its own card. Here they are
// columns in the same provider panel as the CLI logins: one place to read what is left, with no
// second card repeating Codex or Claude. The reader keeps the same windows, plan and reset times.
function fromWindows(windows: CodexQuota['windows']): Record<'session' | 'week' | 'month', QuotaWindow | undefined> {
  const out: Record<'session' | 'week' | 'month', QuotaWindow | undefined> = { session: undefined, week: undefined, month: undefined }
  for (const w of windows) {
    const span = w.name === 'month' || w.minutes >= 20_160 ? 'month' : w.minutes === 10_080 ? 'week' : 'session'
    const used = Math.min(1, Math.max(0, w.utilization))
    out[span] ??= { used, remaining: 1 - used, limit: 1, unit: '%', resetsAt: w.resetsAt }
  }
  return out
}

// An account's last reading from Settings › Models › Accounts. Its id keeps the account apart from
// the CLI login that may be signed in to the same provider.
function accountQuotas(accounts: Account[], quotas: Record<string, CodexQuota> | undefined): ProviderQuota[] {
  return accounts
    .filter((a) => quotas?.[a.id]?.windows.length)
    .map((a) => {
      const q = quotas![a.id]!
      return { id: `account:${a.id}`, label: a.name, via: ENGINES[a.engine]?.label ?? a.engine, plan: q.plan, at: q.at, ...fromWindows(q.windows) }
    })
}

// OpenCode Go's own reading, used only when the disk reader found no login to ask.
function fallback(id: string, label: string, via: string, q: CodexQuota | undefined): ProviderQuota[] {
  return q?.windows.length ? [{ id, label, via, at: q.at, ...fromWindows(q.windows) }] : []
}

// ---------- what each provider has left ----------

// The three rows of a provider's column, the short window first. Every column has all three, so
// they line up and a missing one reads as a dash instead of moving its neighbours.
const ROWS = [
  { key: 'session', label: () => L('ui.usage.quotaNow'), hint: () => L('ui.usage.quotaNowHint') },
  { key: 'week', label: () => L('ui.usage.week'), hint: () => L('ui.usage.quotaWeekHint') },
  { key: 'month', label: () => L('ui.usage.month'), hint: () => L('ui.usage.quotaMonthHint') }
] as const
type Row = (typeof ROWS)[number]['key']

// The number a window is left at, in its own unit: a fraction for a percentage, the count otherwise.
export function leftValue(w: QuotaWindow): number {
  if (w.unit !== '%') return w.remaining ?? 0
  return w.used !== undefined ? (w.limit ? 1 - w.used : (w.remaining ?? 0)) : (w.remaining ?? 0)
}

// …and that number as the panel writes it. Split out so a value on its way to the next read is drawn
// in the same words the settled one will be.
export function leftText(w: QuotaWindow, value: number): string {
  if (w.unit === '%') return value > 0 && value < 0.01 ? '<1%' : `${Math.round(value * 100)}%`
  if (w.unit === 'usd') return usd(value)
  return tokens(value)
}

// What the provider says is left, in its own unit.
export function left(w: QuotaWindow): string {
  return leftText(w, leftValue(w))
}

// A number on its way from the last read to the new one: the panel counts between them instead of
// swapping the figure, so a refresh is something the eye can follow rather than a jump it has to spot.
function useTween(value: number, ms = 520): number {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    if (value === from.current) return
    const a = from.current
    from.current = value
    if (typeof requestAnimationFrame !== 'function') return setShown(value)
    const started = performance.now()
    let raf = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - started) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      setShown(t < 1 ? a + (value - a) * eased : value)
      if (t < 1) raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return shown
}
export const share = (w: QuotaWindow): number | undefined => (w.limit && w.limit > 0 && w.remaining !== undefined ? Math.min(1, Math.max(0, w.remaining / w.limit)) : undefined)

// The CLI's own reading of the subscription, when its credentials aren't on disk (or are expired):
// the last reply already told Tucano where those windows stand.
function withReported(list: ProviderQuota[], reported: Quota | undefined): ProviderQuota[] {
  if (!reported || (!reported.fiveHour && !reported.sevenDay)) return list
  const win = (w: { utilization: number; resetsAt: number }): QuotaWindow => {
    const used = Math.min(1, Math.max(0, w.utilization))
    return { used, remaining: 1 - used, limit: 1, unit: '%', resetsAt: w.resetsAt }
  }
  const from: Pick<ProviderQuota, 'session' | 'week'> = { ...(reported.fiveHour ? { session: win(reported.fiveHour) } : {}), ...(reported.sevenDay ? { week: win(reported.sevenDay) } : {}) }
  const i = list.findIndex((p) => p.id === 'anthropic-claude-code')
  if (i < 0) return [...list, { id: 'anthropic-claude-code', label: 'Claude Code', via: L('ui.usage.quotaLastReply'), at: reported.at, ...from }]
  return list.map((p, n) => {
    if (n !== i) return p
    const merged = { ...p, session: p.session ?? from.session, week: p.week ?? from.week }
    return merged.session || merged.week ? { ...merged, error: undefined } : p
  })
}

// How often the open page asks for a new read: the core polls on its own every twenty minutes, so this
// only keeps what is on screen in step with it.
const QUOTA_POLL_MS = 20 * 60_000

export function Quotas(): ReactNode {
  const reported = useStore((s) => s.settings.quota)
  // The readings the other panels on this page used to draw: added accounts, Codex when its CLI
  // credentials aren't on disk, and OpenCode Go. They join the same grid instead of repeating it.
  const accounts = useStore((s) => s.settings.accounts ?? [])
  const perAccount = useStore((s) => s.settings.accountQuotas)
  const codex = useStore((s) => s.settings.codexQuota)
  const opencode = useStore((s) => s.settings.opencodeQuota)
  // Whose logins these are: an admin's, like the rest of the page. A member's app never asks.
  const admin = useStore(amAdmin)
  const [snap, setSnap] = useState<QuotasSnapshot | null>(null)
  const [busy, setBusy] = useState(false)
  // The panel draws from the last read the core holds, so it is there on the first paint; the read
  // behind it is what moves the numbers, and the tween makes that movement visible.
  const load = (force: boolean): void => {
    setBusy(true)
    const answer = force ? refreshQuotas() : loadQuotas()
    answer
      .then((s) => setSnap(s))
      .catch(() => setSnap((was) => was ?? { list: [], at: Date.now() }))
      .finally(() => setBusy(false))
  }
  useEffect(() => {
    if (!admin) return
    let alive = true
    loadQuotas()
      .then((s) => {
        if (!alive) return
        setSnap(s)
        // A snapshot from this second came from a read that just happened; an older one is followed
        // by a new read, which lands on the tween.
        if (Date.now() - s.at > 5_000) refreshQuotas().then((fresh) => alive && setSnap(fresh)).catch(() => {})
      })
      .catch(() => alive && setSnap({ list: [], at: Date.now() }))
    const timer = setInterval(() => {
      refreshQuotas()
        .then((fresh) => alive && setSnap(fresh))
        .catch(() => {})
    }, QUOTA_POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [admin])
  const list = snap ? withReported(snap.list, reported) : null
  // A provider already read from its login keeps its column; the other readings fill the gaps.
  const ids = new Set(list?.map((p) => p.id))
  const cols = list
    ? [
        ...list,
        ...(ids.has('openai-codex') ? [] : fallback('openai-codex', 'Codex', 'Codex', codex)),
        ...(ids.has('opencode-go') ? [] : fallback('opencode-go', 'OpenCode Go', 'OpenCode', opencode)),
        ...accountQuotas(accounts as Account[], perAccount)
      ]
    : []
  return (
    <section className="read-group usage-card">
      <h2>
        {L('ui.usage.quotaProvidersTitle')}
        <span>{L('ui.usage.quotaProvidersLede')}</span>
      </h2>
      <div className="usage-quotas__bar">
        {cols.length > 0 && (
          <span className="muted small">
            {L('ui.usage.quotaCount', { count: cols.length })}
            {snap && cols.length > 0 ? L('ui.usage.quotaReadAt', { at: shortTime(snap.at) }) : ''}
          </span>
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => load(true)} disabled={busy}>
          {busy ? L('ui.usage.quotaReading') : L('ui.usage.quotaReadAgain')}
        </button>
      </div>
      {cols.length === 0 ? (
        <p className="muted small">
          {L('ui.usage.quotaNoLogins')}
        </p>
      ) : (
        <div className="usage-quotas">
          <div className="usage-quotas__grid" style={{ gridTemplateColumns: `84px repeat(${cols.length}, minmax(148px, 1fr))` }}>
            <span />
            {cols.map((p) => (
              <div key={p.id} className={`usage-quota__head ${p.error ? 'is-off' : ''}`} title={p.error ?? `${p.label} · ${p.via}`}>
                <strong className="truncate">{p.label}</strong>
                <span className="muted small truncate">{p.error ?? p.plan ?? p.via}</span>
              </div>
            ))}
            {ROWS.map((row) => (
              <Fragment key={row.key}>
                <div className="usage-quotas__row" title={row.hint()}>
                  {row.label()}
                </div>
                {cols.map((p) => (
                  <Cell key={`${p.id}:${row.key}`} id={p.id} row={row.key} w={p[row.key as Row]} error={p.error} />
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function Cell({ id, row, w, error }: { id: string; row: Row; w?: QuotaWindow; error?: string }): ReactNode {
  if (!w) return <div className="usage-quota__cell is-empty" data-provider={id} data-row={row}>—</div>
  return <CellBody id={id} row={row} w={w} error={error} />
}

function CellBody({ id, row, w, error }: { id: string; row: Row; w: QuotaWindow; error?: string }): ReactNode {
  const s = share(w)
  // The figure counted from the last read to this one; the bar follows it through its own transition.
  const shown = useTween(leftValue(w))
  const tone = s === undefined ? '' : s <= 0.1 ? 'is-danger' : s <= 0.3 ? 'is-warn' : ''
  return (
    <div className={`usage-quota__cell ${tone}`} data-provider={id} data-row={row} title={w.resetsAt ? L('ui.usage.quotaResets', { when: resetsIn(w.resetsAt) }) : undefined}>
      <strong>{leftText(w, shown)}</strong>
      {s !== undefined && (
        <span className="usage-quota__track">
          <i style={{ width: `${Math.round(s * 100)}%` }} />
        </span>
      )}
      <span className="muted small truncate">{w.resetsAt ? L('ui.usage.quotaResets', { when: resetsIn(w.resetsAt) }) : w.unit === 'usd' ? L('ui.usage.quotaBalance') : ''}</span>
    </div>
  )
}
// ---------- agents and their limits ----------

function Agents({ u }: { u: UsageReport }): ReactNode {
  const agents = useStore((s) => s.agents.filter((a) => isTeam(a)))
  if (agents.length === 0) return null
  const elapsed = Math.max(0, (Date.now() - u.monthStart) / DAY)
  const sorted = [...agents].sort((a, b) => b.used - a.used)
  return (
    <section className="read-group">
      <h2>
        {L('ui.usage.byAgent')}<span>{L('ui.usage.monthlyLimitCheckedBefore')}</span>
      </h2>
      <div className="usage-agents">
        {sorted.map((a) => (
          <AgentRow key={a.id} agent={a} stats={u.who.find((w) => w.id === a.id)} elapsed={elapsed} daysInMonth={u.daysInMonth} monthStart={u.monthStart} />
        ))}
      </div>
    </section>
  )
}

function AgentRow({ agent: a, stats, elapsed, daysInMonth, monthStart }: { agent: Agent; stats?: UsageReport['who'][number]; elapsed: number; daysInMonth: number; monthStart: number }): ReactNode {
  const model = modelInfo(a.modelId)
  const unlimited = !(a.limit > 0)
  const pct = unlimited ? 0 : a.used / a.limit
  // The pace only means something after a couple of days.
  const pace = elapsed >= 2 ? a.used / elapsed : undefined
  const projected = pace !== undefined ? pace * daysInMonth : undefined
  const projPct = projected !== undefined && a.limit > 0 ? projected / a.limit : undefined
  const hitsOn = !unlimited && pace && a.limit > a.used ? new Date(monthStart + (a.limit / pace) * DAY) : undefined

  let status: ReactNode
  let tone = ''
  if (!unlimited && a.used >= a.limit) {
    status = L('ui.usage.hitTheLimitStoppedUntilThe')
    tone = 'is-danger'
  } else if (projPct !== undefined && projPct >= 1 && hitsOn) {
    status = L('ui.usage.atThisPaceHitsTheLimitOn', { getDate: hitsOn.getDate(), ordinal: ordinal(hitsOn.getDate()) })
    tone = 'is-warn'
  } else if (projPct !== undefined && a.used > 0) {
    status = L('ui.usage.atThisPaceEndsTheMonthAt', { percent: percent(projPct) })
  } else {
    status = a.used > 0 ? L('ui.usage.justStartedUsingIt') : L('ui.usage.noUsageThisMonth')
  }

  return (
    <button className={`usage-agent ${tone}`} onClick={() => navigate({ kind: 'agent', id: a.id })}>
      <AgentAvatar agent={a} size={30} />
      <span className="usage-agent__who">
        <strong>{a.name}</strong>
        <span className="muted small truncate">
          {model ? `${ENGINES[model.engine].label} · ${model.label}` : a.modelId}
          {stats?.replies ? ` · ${stats.replies} ${stats.replies === 1 ? L('ui.usage.reply') : L('ui.usage.replies2')}` : ''}
        </span>
      </span>
      <span className="usage-agent__meter">
        <span className="usage-meter">
          {projPct !== undefined && projPct > pct && <span className="usage-meter__proj" style={{ width: `${Math.min(100, projPct * 100)}%` }} />}
          <span className="usage-meter__fill" style={{ width: `${Math.min(100, pct * 100)}%` }} />
        </span>
        <span className={`usage-agent__status small ${tone}`}>{status}</span>
      </span>
      <span className="usage-agent__nums">
        <strong>{tokens(a.used)}</strong>
        <span className="muted small">
          {unlimited ? L('ui.usage.noLimit') : `${L('ui.usage.of')} ${tokens(a.limit)} · ${percent(pct)}`}
        </span>
      </span>
      <Icon name="chevron" size={14} />
    </button>
  )
}

const percent = (p: number): string => (p > 0 && p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`)
const ordinal = (n: number): string => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

// ---------- models and the app's own turns ----------

function Models({ u }: { u: UsageReport }): ReactNode {
  const total = u.models.reduce((a, m) => a + m.tokens, 0)
  const top = u.models.slice(0, 4)
  const rest = u.models.slice(4).reduce((a, m) => a + m.tokens, 0)
  const rows = [
    ...top.map((m) => {
      const info = modelInfo(m.model)
      return { key: `${m.engine}:${m.model}`, name: info?.label ?? m.model, engine: ENGINES[m.engine]?.label ?? m.engine, tokens: m.tokens }
    }),
    ...(rest ? [{ key: 'rest', name: L('ui.usage.others'), engine: '', tokens: rest }] : [])
  ]
  return (
    <section className="read-group usage-card">
      <h2>{L('ui.usage.byModel')}</h2>
      {total === 0 ? (
        <p className="muted small">{L('ui.usage.noUsageThisMonth2')}</p>
      ) : (
        <>
          <div className="usage-split">
            {rows.map((r, i) => (
              <i key={r.key} style={{ flexGrow: r.tokens, background: MODEL_COLORS[i] }} />
            ))}
          </div>
          <div className="usage-list">
            {rows.map((r, i) => (
              <div key={r.key} className="usage-list__row">
                <i style={{ background: MODEL_COLORS[i] }} />
                <span className="grow truncate">
                  {r.name} {r.engine && <span className="muted small">{r.engine}</span>}
                </span>
                <span className="mono small">{tokens(r.tokens)}</span>
                <span className="muted small usage-list__pct">{percent(r.tokens / total)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function Backstage({ u }: { u: UsageReport }): ReactNode {
  const tuca = useStore((s) => s.agents.find((a) => a.kind === 'tuca'))
  const of = (id?: string): number => (id ? (u.who.find((w) => w.id === id)?.tokens ?? 0) : 0)
  const rows = [
    { key: 'router', name: L('ui.usage.router'), what: L('ui.usage.picksWhoRepliesInChannels'), tokens: of('router') },
    { key: 'memory', name: L('ui.usage.memory'), what: L('ui.usage.summarizesConversationsAnd'), tokens: of('memory') },
    ...(tuca ? [{ key: 'tuca', name: 'Tuca', what: L('ui.usage.helpsYouWithTucanoAndBuilds'), tokens: of(tuca.id) }] : [])
  ]
  const total = rows.reduce((a, r) => a + r.tokens, 0)
  return (
    <section className="read-group usage-card">
      <h2>{L('ui.usage.behindTheScenes')}</h2>
      <p className="muted small usage-card__lead">
        {L('ui.usage.whatTheAppItselfSpendsOutside')}{u.total ? L('ui.usage.percentOfTheMonth', { percent: percent(total / u.total) }) : ''}.
      </p>
      <div className="usage-list">
        {rows.map((r) => (
          <div key={r.key} className="usage-list__row">
            <span className="grow">
              {r.name} <span className="muted small">{r.what}</span>
            </span>
            <span className="mono small">{tokens(r.tokens)}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
