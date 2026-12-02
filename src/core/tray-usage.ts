// What the panel under the toucan in the menu bar shows (src/shared/tray-usage.ts): each subscription's
// logins with their windows, and the last 30 days of receipts, by day and by harness.
import { loginsOf, QUOTA_ENGINES, USUAL_LOGIN } from '../shared/accounts'
import { TRAY_DAYS, type TrayDay, type TrayProvider, type TrayUsage } from '../shared/tray-usage'
import { countedTokens, type Settings } from '../shared/types'
import type { Db } from './db'

export function trayUsage(db: Db, settings: Settings, now = new Date()): TrayUsage {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days: TrayDay[] = Array.from({ length: TRAY_DAYS }, (_, i) => ({ start: new Date(today.getFullYear(), today.getMonth(), today.getDate() - (TRAY_DAYS - 1 - i)).getTime(), usd: 0, tokens: 0 }))
  const providers = new Map<string, TrayProvider>()
  for (const r of db.receiptsSince(days[0]!.start)) {
    if (r.at > now.getTime()) continue
    const p = providers.get(r.engine) ?? { engine: r.engine, tokens: 0, usd: 0, priced: false }
    p.tokens += countedTokens(r)
    p.usd += r.apiCostUsd ?? 0
    if (r.apiCostUsd !== undefined) p.priced = true
    providers.set(r.engine, p)
    let i = days.length - 1
    while (i > 0 && days[i]!.start > r.at) i--
    const day = days[i]!
    day.usd += r.apiCostUsd ?? 0
    day.tokens += countedTokens(r)
  }
  const route = settings.engines.claude?.route
  return {
    at: now.getTime(),
    language: settings.language,
    theme: settings.theme,
    costLabel: route === 'plan' ? 'worth' : route === 'apikey' ? 'billed' : 'list',
    engines: QUOTA_ENGINES.flatMap((engine) => {
      // The usual login on an API key or a gateway has no plan windows to report.
      const r = settings.engines[engine]?.route
      const logins = loginsOf(settings, engine).filter((l) => l.id !== USUAL_LOGIN || !r || r === 'plan')
      return logins.length ? [{ engine, balancing: settings.accountUse === 'balance', logins: logins.map((l) => ({ name: l.account?.name ?? '', windows: l.windows, at: l.at })) }] : []
    }),
    days,
    providers: [...providers.values()].filter((p) => p.tokens > 0).sort((a, b) => b.tokens - a.tokens)
  }
}
