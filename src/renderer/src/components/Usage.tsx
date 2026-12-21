// Uso e limites: this month at a glance (by day, by agent, by model), the
// Claude and Codex subscriptions' windows, and where each agent will end the month.
import { L, locale } from '../../../shared/lang'
import { resetsIn, windowNow } from '../../../shared/quota-window'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { amAdmin, ENGINES, isTeam, loadUsage, modelInfo, navigate, receipts, useStore, workingOn, type Agent, type EngineId, type EngineStatus, type UsageReport } from '../store'
import { Executions, toExecutions } from './Executions'
import { Sheet } from './Pages'
import { AdminOnly } from './People'
import { AgentAvatar, duration, Icon, shortTime, tokens, usd } from './ui'
import { isSpectator } from '../spectator-mode'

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
  // Someone watching (spectator-mode.ts) sees it too: the proxy that let them in decides what's shown.
  const watching = isSpectator()
  const admin = useStore(amAdmin) || watching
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
          {!watching && (
            <button className="btn btn--ghost btn--sm usage-jump" onClick={toExecutions}>
              {L('ui.usage.seeExecutions')}
            </button>
          )}
          <Month u={u} claude={billing.find((b) => b.id === 'claude')?.status} />
          {billing.find((b) => b.id === 'claude')?.status.route === 'plan' && <Quota />}
          {billing.find((b) => b.id === 'codex')?.status.route === 'plan' && <CodexQuota />}
          <AccountQuotas />
          <OpencodeQuota />
          <Agents u={u} />
          <div className="usage-grid">
            <Models u={u} />
            <Backstage u={u} />
          </div>
          {/* The list of executions is read on its own (not one of a spectator's reads): left out there. */}
          {!watching && <Executions key={JSON.stringify(wanted ?? {})} filter={wanted} refresh={ended} />}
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

// ---------- the Claude subscription ----------

// Its own windows, as the last reply reported them.
function Quota(): ReactNode {
  const q = useStore((s) => s.settings.quota)
  if (!q || (!q.fiveHour && !q.sevenDay)) return null
  const at = new Date(q.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  return (
    <section className="read-group">
      <h2>
        {L('ui.usage.yourClaudeSubscription')}<span>{L('ui.usage.perClaudeCodeAtAt', { at })}</span>
      </h2>
      <div className="usage-quota">
        {q.fiveHour && <Ring label={L('ui.usage.n5HourWindow')} w={q.fiveHour} />}
        {q.sevenDay && <Ring label={L('ui.usage.week')} w={q.sevenDay} />}
      </div>
    </section>
  )
}

// ---------- the Codex subscription ----------

// Its windows, as Codex told when this page asked: how many and how long depends on the plan.
function CodexQuota(): ReactNode {
  const q = useStore((s) => s.settings.codexQuota)
  if (!q?.windows.length) return null
  const at = new Date(q.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const plan = q.plan ? ` ${cap(q.plan)}` : ''
  return (
    <section className="read-group">
      <h2>
        {L('ui.usage.yourCodexPlanSubscription', { plan })}<span>{L('ui.usage.perCodexAtAt', { at })}</span>
      </h2>
      <div className="usage-quota">
        {q.windows.map((w) => (
          <Ring key={w.name ?? w.minutes} label={windowLabel(w)} w={w} />
        ))}
      </div>
    </section>
  )
}

// ---------- the other logins ----------

// Each added account's windows (Settings › Models › Accounts): a Codex one's read when this page asks,
// a Claude one's from the last reply that ran on it. An account with none yet stays out.
function AccountQuotas(): ReactNode {
  const accounts = useStore((s) => s.settings.accounts) ?? []
  const quotas = useStore((s) => s.settings.accountQuotas) ?? {}
  const shown = accounts.filter((a) => quotas[a.id]?.windows.length)
  if (!shown.length) return null
  return (
    <>
      {shown.map((a) => {
        const q = quotas[a.id]!
        const at = new Date(q.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
        const label = ENGINES[a.engine].label
        const plan = q.plan ? ` ${cap(q.plan)}` : ''
        return (
          <section key={a.id} className="read-group">
            <h2>
              {L('ui.usage.labelPlanAccountName', { name: a.name, label, plan })}
              <span>{L('ui.usage.perLabelAtAt', { label, at })}</span>
            </h2>
            <div className="usage-quota">
              {q.windows.map((w) => (
                <Ring key={w.name ?? w.minutes} label={windowLabel(w)} w={w} />
              ))}
            </div>
          </section>
        )
      })}
    </>
  )
}

// ---------- the OpenCode Go subscription ----------

// Its windows, as OpenCode 2 told when this page asked: only signed in through the OpenCode Console.
function OpencodeQuota(): ReactNode {
  const q = useStore((s) => s.settings.opencodeQuota)
  if (!q?.windows.length) return null
  const at = new Date(q.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  return (
    <section className="read-group">
      <h2>
        {L('ui.usage.yourOpencodeGoSubscription')}<span>{L('ui.usage.perOpencodeAtAt', { at })}</span>
      </h2>
      <div className="usage-quota">
        {q.windows.map((w) => (
          <Ring key={w.name ?? w.minutes} label={windowLabel(w)} w={w} />
        ))}
      </div>
    </section>
  )
}

const windowLabel = ({ minutes, name }: { minutes: number; name?: 'rolling' | 'month' }): string =>
  name === 'rolling'
    ? L('ui.usage.rollingWindow')
    : name === 'month'
    ? L('ui.usage.month')
    : minutes === 10_080
    ? L('ui.usage.week')
    : minutes === 1440
      ? L('ui.usage.day')
      : minutes % 1440 === 0
      ? L('ui.usage.minutesDayWindow', { minutes: minutes / 1440 })
      : minutes % 60 === 0
        ? L('ui.usage.minutesHourWindow', { minutes: minutes / 60 })
        : L('ui.usage.minutesMinuteWindow', { minutes })

function Ring({ label, w }: { label: string; w: { utilization: number; resetsAt: number } }): ReactNode {
  // Draw again when the window resets, so a page left open doesn't keep the old window's share.
  const [, tick] = useState(0)
  useEffect(() => {
    const left = w.resetsAt - Date.now()
    if (left <= 0 || left > 2 ** 31 - 1) return
    const t = setTimeout(() => tick((n) => n + 1), left + 1000)
    return () => clearTimeout(t)
  }, [w.resetsAt])
  const { used: pct, reset } = windowNow(w)
  const r = 22
  const c = 2 * Math.PI * r
  const tone = pct >= 0.9 ? 'is-danger' : pct >= 0.7 ? 'is-warn' : ''
  return (
    <div className={`usage-ring ${tone}`}>
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden>
        <circle cx="28" cy="28" r={r} className="usage-ring__track" />
        <circle cx="28" cy="28" r={r} className="usage-ring__fill" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <div>
        <span className="muted small">{label}</span>
        <strong>{L('ui.usage.roundUsed', { round: Math.round(pct * 100) })}</strong>
        <span className="muted small">{reset ? resetAt(w.resetsAt) : `${L('ui.usage.resets')} ${resetsIn(w.resetsAt)}`}</span>
      </div>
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
    <button className={`usage-agent ${tone}`} disabled={isSpectator()} onClick={() => navigate({ kind: 'agent', id: a.id })}>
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
