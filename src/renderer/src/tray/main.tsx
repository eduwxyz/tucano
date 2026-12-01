// The panel under the toucan in a Mac's menu bar (src/main/tray-panel.ts): first whether the
// subscriptions last until they reset, then each one's windows against an even pace, then what
// today and the last 30 days would cost on the API, by harness, and the way into the app. With no
// subscription that reports its limits (only OpenCode, Cursor…), it opens on the spend.
import { StrictMode, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/opsz.css'
import '../styles.css'
import './tray.css'
import { L, locale, setLang } from '../../../shared/lang'
import { trayBlocks, windowMeter, type TrayBlock, type TrayLogin, type TrayMeter, type TrayProvider, type TrayUsage } from '../../../shared/tray-usage'
import { ENGINES, type EngineId } from '../../../shared/types'
import type { Lang } from '../../../shared/lang'

interface PanelData {
  language: Lang
  usage?: TrayUsage
  refreshing?: boolean
  unavailable?: boolean
}
declare global {
  interface Window {
    trayPanel: { onData: (cb: (data: PanelData) => void) => void; refresh: () => void; open: () => void; size: (height: number) => void }
  }
}

const ENGINE_NAMES = { claude: 'Claude', codex: 'Codex' } as const
const STALE_MS = 3 * 60 * 60_000 // a reading this old is pointed out in the accounts list

const windowName = (minutes: number): string =>
  minutes === 300 ? L('Sessão de 5 horas', '5-hour session') : minutes === 10_080 ? L('Semana', 'Week') : minutes % 1440 === 0 ? L(`${minutes / 1440} dias`, `${minutes / 1440} days`) : L(`${Math.round(minutes / 60)} horas`, `${Math.round(minutes / 60)} hours`)
const windowWord = (minutes: number): string => (minutes === 300 ? L('a sessão', 'the session') : minutes === 10_080 ? L('a semana', 'the week') : windowName(minutes).toLowerCase())

function when(t: number, now: number): string {
  const d = new Date(t)
  const hm = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const day = new Date(now)
  if (d.toDateString() === day.toDateString()) return L(`hoje às ${hm}`, `today at ${hm}`)
  day.setDate(day.getDate() + 1)
  if (d.toDateString() === day.toDateString()) return L(`amanhã às ${hm}`, `tomorrow at ${hm}`)
  return L(`${d.toLocaleDateString(locale(), { weekday: 'long' })} às ${hm}`, `${d.toLocaleDateString(locale(), { weekday: 'long' })} at ${hm}`)
}
function ago(t: number, now: number): string {
  const min = Math.max(0, Math.round((now - t) / 60_000))
  if (min < 1) return L('agora', 'just now')
  return min < 60 ? L(`há ${min} min`, `${min} min ago`) : L(`há ${Math.floor(min / 60)} h`, `${Math.floor(min / 60)} h ago`)
}
const usd = (v: number): string => `US$ ${v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
function tokens(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toLocaleString(locale(), { maximumFractionDigits: 2 })} ${L('bi de tokens', 'B tokens')}`
  if (n >= 1e6) return `${(n / 1e6).toLocaleString(locale(), { maximumFractionDigits: 1 })} ${L('mi de tokens', 'M tokens')}`
  return `${n.toLocaleString(locale())} tokens`
}
const note = (m: TrayMeter): string => (m.spare > 0 ? L(`${m.spare}% de folga`, `${m.spare}% to spare`) : m.over ? L(`${-m.spare}% acima do ritmo`, `${-m.spare}% over the pace`) : L('no ritmo', 'on pace'))

function Bar({ used, pace, over }: { used: number; pace: number; over: boolean }): ReactNode {
  return (
    <span className={`usage-pace__bar${over ? ' is-warn' : ''}`}>
      <i style={{ width: `${(used * 100).toFixed(1)}%` }} />
      <em style={{ left: `${(pace * 100).toFixed(1)}%` }} />
    </span>
  )
}

function Verdict({ blocks, now }: { blocks: TrayBlock[]; now: number }): ReactNode {
  const over = blocks.flatMap((b) => b.meters.filter((m) => m.over).map((m) => ({ b, m })))
  const fine = blocks.flatMap((b) => b.meters.filter((m) => !m.over))
  const first = over[0]
  const several = blocks.length > 1
  const sentence = first
    ? [
        L(`${several ? `No ${ENGINE_NAMES[first.b.engine]}, ` : ''}${windowWord(first.m.minutes)} está gastando mais rápido que o tempo passa.`, `${several ? `On ${ENGINE_NAMES[first.b.engine]}, ` : ''}${windowWord(first.m.minutes)} is being spent faster than time goes by.`).replace(/^./, (c) => c.toUpperCase()),
        fine.length && !several ? L(`${windowWord(fine[0]!.minutes).replace(/^./, (c) => c.toUpperCase())} tem folga.`, `${windowWord(fine[0]!.minutes).replace(/^./, (c) => c.toUpperCase())} has room to spare.`) : '',
        first.m.next ? L(`Zera ${when(first.m.next, now)}.`, `It resets ${when(first.m.next, now)}.`) : ''
      ]
        .filter(Boolean)
        .join(' ')
    : L('Nesse ritmo, o uso dura até as janelas zerarem.', 'At this pace, the use lasts until the windows reset.')
  return (
    <div className={`tray-verdict${first ? ' is-warn' : ''}`}>
      <span className={`usage-pace__verdict${first ? ' is-warn' : ''}`}>{first ? L('Acima do ritmo', 'Over the pace') : L('Dá até zerar', 'Lasts until reset')}</span>
      <p>{sentence}</p>
    </div>
  )
}

function Accounts({ logins, now }: { logins: TrayLogin[]; now: number }): ReactNode {
  const [open, setOpen] = useState(false)
  const lengths = [...new Set(logins.flatMap((l) => l.windows?.filter((w) => w.resetsAt > 0).map((w) => w.minutes) ?? []))].sort((a, b) => a - b)
  const shown = lengths.filter((_, i) => i === 0 || i === lengths.length - 1)
  return (
    <>
      <button type="button" className="tray-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
        {L('Ver por conta', 'See each account')}
      </button>
      {open && (
        <div className="tray-accounts">
          <div className="tray-account tray-account--head">
            <span />
            {shown.map((m) => (
              <span key={m}>{m === 300 ? L('5 horas', '5 hours') : windowName(m)}</span>
            ))}
          </div>
          {logins.map((l, i) => {
            const stale = !!l.at && now - l.at > STALE_MS
            return (
              <div key={i} className="tray-account">
                <span className="tray-account__name">
                  {l.name || L('A de sempre', 'The usual one')}
                  {stale && <em> · {ago(l.at!, now)}</em>}
                </span>
                {shown.map((m) => {
                  const w = l.windows?.find((x) => x.minutes === m && x.resetsAt > 0)
                  if (!w) return <span key={m} className="tray-account__none">{L('sem dados', 'no data')}</span>
                  const meter = windowMeter(w, now)
                  return (
                    <span key={m} title={`${windowName(m)}: ${L(`${Math.round(meter.used * 100)}% usado`, `${Math.round(meter.used * 100)}% used`)}, ${note(meter)}`}>
                      <Bar used={meter.used} pace={meter.pace} over={meter.over} />
                    </span>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

function Block({ block, logins, now }: { block: TrayBlock; logins: TrayLogin[]; now: number }): ReactNode {
  const many = block.logins > 1
  return (
    <section className="tray-sub">
      <div className="tray-sub__head">
        <b>{ENGINE_NAMES[block.engine]}</b>
        <span>{block.summed ? L(`soma de ${block.logins} contas`, `${block.logins} accounts added up`) : many ? L('a conta mais usada', 'the most used account') : L('1 conta', '1 account')}</span>
      </div>
      {block.meters.map((m) => (
        <div key={m.minutes} className="tray-meter" title={L('A linha verde é o ritmo: onde o uso estaria se fosse gasto por igual até zerar.', 'The green line is the pace: where usage would be if it were spent evenly until the reset.')}>
          <div className="tray-meter__top">
            <b>{windowName(m.minutes)}</b>
            <span>{L(`${Math.round(m.used * 100)}% usado`, `${Math.round(m.used * 100)}% used`)}</span>
          </div>
          <Bar used={m.used} pace={m.pace} over={m.over} />
          <div className="tray-meter__bottom">
            <span className={m.over ? 'is-warn' : m.spare > 0 ? 'is-ok' : ''}>{note(m)}</span>
            {!!m.next && <span>{m.together || !block.summed ? L(`zera ${when(m.next, now)}`, `resets ${when(m.next, now)}`) : L(`1ª conta zera ${when(m.next, now)}`, `first account resets ${when(m.next, now)}`)}</span>}
          </div>
        </div>
      ))}
      {many && <Accounts logins={logins} now={now} />}
    </section>
  )
}

// `first`: nothing above it (no subscription reports its limits), so no line to set it apart.
function Spend({ usage, first }: { usage: TrayUsage; first: boolean }): ReactNode {
  const today = usage.days.at(-1)
  if (!today) return null
  const label = usage.costLabel === 'worth' ? L('valeria na API', 'worth on the API') : usage.costLabel === 'billed' ? L('custo na API', 'API cost') : L('preço de tabela', 'list price')
  const monthUsd = usage.days.reduce((a, d) => a + d.usd, 0)
  const monthTokens = usage.days.reduce((a, d) => a + d.tokens, 0)
  // Harnesses that don't tell a price (Codex, Cursor…) leave only the tokens to count.
  const priced = monthUsd >= 0.01
  const value = (d: { usd: number; tokens: number }): number => (priced ? d.usd : d.tokens)
  const peak = Math.max(...usage.days.map(value), priced ? 0.01 : 1)
  return (
    <>
      {!first && <hr className="tray-sep" />}
      <div className="tray-stats">
        <div>
          <small>{L('Hoje', 'Today')}{priced ? ` · ${label}` : ''}</small>
          <strong>{priced ? usd(today.usd) : tokens(today.tokens)}</strong>
          {priced && <span>{tokens(today.tokens)}</span>}
        </div>
        <div>
          <small>{L('30 dias', '30 days')}{priced ? ` · ${label}` : ''}</small>
          <strong>{priced ? usd(monthUsd) : tokens(monthTokens)}</strong>
          {priced && <span>{tokens(monthTokens)}</span>}
        </div>
      </div>
      <div className="tray-chart" role="img" aria-label={priced ? L('Valor por dia nos últimos 30 dias', 'Value per day over the last 30 days') : L('Tokens por dia nos últimos 30 dias', 'Tokens per day over the last 30 days')}>
        {usage.days.map((d, i) => (
          <i key={d.start} className={i === usage.days.length - 1 ? 'is-today' : ''} style={{ height: `${Math.max(4, (value(d) / peak) * 100)}%` }} title={`${new Date(d.start).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })}: ${priced ? usd(d.usd) : tokens(d.tokens)}`} />
        ))}
      </div>
      <div className="tray-chart__axis">
        <span>{new Date(usage.days[0]!.start).toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })}</span>
        <span>{L('hoje', 'today')}</span>
      </div>
    </>
  )
}

// The last 30 days by harness, most used first.
function Providers({ providers }: { providers: TrayProvider[] }): ReactNode {
  return (
    <section className="tray-providers" aria-label={L('Uso por ferramenta nos últimos 30 dias', 'Use by tool over the last 30 days')}>
      <small className="tray-providers__title">{L('Por ferramenta · 30 dias', 'By tool · 30 days')}</small>
      {providers.map((p) => (
        <div key={p.engine} className="tray-provider">
          <b>{ENGINES[p.engine as EngineId]?.label ?? p.engine}</b>
          <span>{tokens(p.tokens)}</span>
          <span className={p.priced ? '' : 'tray-provider__none'} title={p.priced ? undefined : L('Esta ferramenta não informa o preço das respostas.', "This tool doesn't tell what its replies cost.")}>
            {p.priced ? usd(p.usd) : L('sem preço', 'no price')}
          </span>
        </div>
      ))}
    </section>
  )
}

let subscribed = false
function Panel(): ReactNode {
  const [data, setData] = useState<PanelData | null>(null)
  const [now, setNow] = useState(Date.now())
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (subscribed) return // StrictMode runs this twice in development
    subscribed = true
    window.trayPanel.onData((d) => {
      setLang(d.language)
      if (d.usage) {
        const theme = d.usage.theme
        if (theme === 'system') delete document.documentElement.dataset.theme
        else document.documentElement.dataset.theme = theme
      }
      // Transitions start once the theme is the app's, so opening doesn't fade from the system's.
      requestAnimationFrame(() => (document.documentElement.dataset.ready = ''))
      setNow(Date.now())
      setData(d)
    })
  }, [])
  // The window is as tall as what it shows.
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const tell = (): void => window.trayPanel.size(Math.ceil(el.getBoundingClientRect().height) + 2)
    tell()
    const watch = new ResizeObserver(tell)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const usage = data?.usage
  const blocks = usage ? trayBlocks(usage, now) : []
  // A plan whose limits Claude Code or Codex report; without one the panel is about the spend alone.
  const plans = !!usage?.engines.length
  const read = usage ? (plans ? Math.max(0, ...usage.engines.flatMap((e) => e.logins.map((l) => l.at ?? 0))) : usage.at) : 0
  const used = usage ? usage.days.some((d) => d.tokens > 0) : false
  return (
    <div ref={root} className="tray-panel">
      <header className="tray-head">
        <img src="./favicon.png" alt="" />
        <strong>{!usage || plans ? L('Assinaturas', 'Subscriptions') : L('Uso', 'Usage')}</strong>
        <span className="tray-head__read">
          {data?.refreshing ? L('lendo…', 'reading…') : read ? L(`lido ${ago(read, now)}`, `read ${ago(read, now)}`) : ''}
          <button type="button" className={`tray-icon-btn${data?.refreshing ? ' is-spinning' : ''}`} title={L('Ler de novo', 'Read again')} aria-label={L('Ler de novo', 'Read again')} disabled={!usage || data?.refreshing} onClick={() => window.trayPanel.refresh()}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
          </button>
        </span>
      </header>
      {!data ? (
        <div className="tray-empty">
          <span className="tray-skeleton" />
          <span className="tray-skeleton" />
          <span className="tray-skeleton tray-skeleton--short" />
        </div>
      ) : !usage ? (
        <p className="tray-empty">{L('O Tucano ainda está abrindo. Tente de novo em instantes.', 'Tucano is still starting. Try again in a moment.')}</p>
      ) : (
        <>
          {blocks.length ? (
            <Verdict blocks={blocks} now={now} />
          ) : plans ? (
            <p className="tray-empty">{L('Nenhuma assinatura informou o uso ainda. Faça um pedido a um agente ou toque em ler de novo.', 'No subscription has reported its use yet. Ask an agent something, or tap read again.')}</p>
          ) : null}
          {blocks.map((b) => (
            <Block key={b.engine} block={b} logins={usage.engines.find((e) => e.engine === b.engine)?.logins ?? []} now={now} />
          ))}
          {used ? (
            <>
              <Spend usage={usage} first={!plans} />
              {(usage.providers.length >= 2 || !plans) && <Providers providers={usage.providers} />}
            </>
          ) : (
            !plans && <p className="tray-empty">{L('Nenhum uso nos últimos 30 dias. Peça algo a um agente e o gasto aparece aqui.', 'No use in the last 30 days. Ask an agent something and the spend shows up here.')}</p>
          )}
        </>
      )}
      <button type="button" className="tray-open" onClick={() => window.trayPanel.open()}>
        {L('Abrir o Tucano', 'Open Tucano')}
      </button>
      <p className="tray-hint">{L('Botão direito no tucano: o menu de sempre', 'Right-click the toucan for the usual menu')}</p>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Panel />
  </StrictMode>
)
