// The Loja's wire format (site/loja.js, cleanItem). A submission is a copy in one language.
// Only these fields travel, even when an agent, routine or channel has more in this Tucano.
import type { SocialLinks } from './social'
import { STORE_SERVICES, type StoreItem, type StoreService, type StoreTint } from './store'
import { servedBy, type StoreConnector } from './store-plan'
import { isoDay, MAX_TIMES, nextRun, validDate, validTime, type Agent, type AgentColor, type Conversation, type Routine, type Schedule } from './types'

export const STORE_CATEGORIES = ['geral', 'contabilidade', 'advocacia', 'loja', 'imobiliaria', 'marketing', 'vendas', 'atendimento', 'financas', 'operacao', 'dev', 'pessoal'] as const
export const STORE_TINTS: readonly StoreTint[] = ['green', 'indigo', 'rose', 'teal', 'violet', 'amber', 'sky', 'graphite']
export type StoreCategory = typeof STORE_CATEGORIES[number]
export type StoreLang = 'pt' | 'en'

export interface StoreAgentData {
  handle: string
  name: string
  role: string
  color: AgentColor | 'orange' | 'lime'
  does: string
  keeps: string
  asks?: boolean
  instructions: string
  web?: boolean
  needs: { service: StoreService; level: 'read' | 'read_write'; why: string }[]
  routines: { name: string; prompt: string; schedule: Schedule }[]
  tasks: string[]
  computer?: boolean
}

export interface StoreItemData {
  kind: StoreItem['kind']
  tint: StoreTint
  title: string
  headline: string
  pitch: string
  about: string
  agents: StoreAgentData[]
  steps: { when?: string; agent: string; title: string; text: string }[]
  rhythm?: 'week' | 'month'
  channel?: { name: string; topic: string }
}

export interface StoreSubmission {
  slug?: string
  kind: StoreItem['kind']
  lang: StoreLang
  category: StoreCategory
  data: StoreItemData
  official?: boolean // asked by a reviewer of the Loja only (site/loja.js ignores it from anyone else)
}

export interface StoreEntry extends StoreSubmission {
  slug: string
  official: boolean
  featured: boolean
  verified: boolean
  installs: number
  author: string | null
  authorLinks?: SocialLinks // a community author's handles (src/shared/social.ts)
  version: number
}

export interface StoreAccount {
  email: string
  name: string | null
  admin: boolean
  links?: SocialLinks // shown by their name on what they publish
}

export interface StorePublication {
  slug: string
  kind: StoreItem['kind']
  official?: boolean
  installs: number
  removed_at: string | null
  approved_version: string | null
  versions: { id: string; title: string; version: number; status: 'pending' | 'approved' | 'rejected' | 'withdrawn'; note: string | null }[]
  previous?: StoreSubmission
}

const text = (s: string) => () => s

export function fromData(entry: StoreEntry): StoreItem {
  const { slug, data: d, author, authorLinks, official, verified, featured, installs, lang, version } = entry
  return {
    id: slug, official, verified, featured, installs, lang, version, author: author ?? undefined,
    ...(authorLinks && Object.keys(authorLinks).length ? { authorLinks } : {}),
    kind: d.kind, tint: d.tint, title: text(d.title), headline: text(d.headline), pitch: text(d.pitch), about: text(d.about),
    agents: d.agents.map((a) => ({
      ...a,
      color: a.color === 'orange' ? 'amber' : a.color === 'lime' ? 'green' : a.color,
      role: text(a.role), does: text(a.does), keeps: text(a.keeps), instructions: text(a.instructions),
      needs: a.needs.map((n) => ({ ...n, why: text(n.why) })),
      routines: a.routines.map((r) => ({ ...r, name: text(r.name), prompt: text(r.prompt) })),
      tasks: a.tasks.map(text)
    })),
    steps: d.steps.map((s) => ({ agent: s.agent, title: text(s.title), text: text(s.text), ...(s.when ? { when: text(s.when) } : {}) })),
    ...(d.rhythm ? { rhythm: d.rhythm } : {}),
    ...(d.channel ? { channel: { name: d.channel.name, topic: text(d.channel.topic) } } : {})
  }
}

// The worker accepts an arbitrary object as a schedule. Keep only the clock fields understood
// here. In particular, a trigger's arguments, webhook and connector never travel with a routine.
function clock(s: Schedule): Schedule {
  const { time, times, date, monthDay } = s
  const days = (s as Schedule & { kind?: string }).kind === 'daily' && !s.days ? [0, 1, 2, 3, 4, 5, 6] : s.days
  if (!Array.isArray(days) || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6) || typeof time !== 'string' || !validTime(time)
    || (times !== undefined && (!Array.isArray(times) || times.length > MAX_TIMES || times.some((t) => typeof t !== 'string' || !validTime(t))))
    || (date !== undefined && (typeof date !== 'string' || !validDate(date)))
    || (monthDay !== undefined && (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31))
    || (!days.length && !date && !monthDay)) throw new Error('schedule')
  // The worker keeps dates but drops "once". Never turn a one-off request into recurring work.
  if (s.once && !date) {
    const at = nextRun(s, Date.now())
    if (at === undefined) throw new Error('schedule')
    return { days: [new Date(at).getDay()], time, date: isoDay(at), once: true }
  }
  return { days: [...days], time, ...(times ? { times: [...times] } : {}), ...(s.once || date ? { once: true } : {}), ...(date ? { date } : {}), ...(monthDay ? { monthDay } : {}) }
}

export function toData(agents: readonly Agent[], routines: readonly Routine[], connectors: readonly StoreConnector[], channel?: Pick<Conversation, 'name' | 'topic'>): StoreItemData {
  const kind = agents.length > 1 ? 'team' : 'agent'
  return {
    kind, tint: agents[0]?.color ?? 'teal', title: kind === 'agent' ? agents[0]?.name ?? '' : channel?.name ?? '',
    headline: '', pitch: '', about: '', steps: [],
    ...(kind === 'team' && channel ? { channel: { name: channel.name, topic: channel.topic ?? '' } } : {}),
    agents: agents.map((a) => {
      const needs: StoreAgentData['needs'] = []
      for (const service of Object.keys(STORE_SERVICES) as StoreService[]) {
        const grants = servedBy(service, connectors).map((c) => a.grants[c.id])
        const level = grants.includes('read_write') ? 'read_write' : grants.includes('read') ? 'read' : undefined
        if (level) needs.push({ service, level, why: '' })
      }
      return {
        handle: a.handle, name: a.name, role: a.role, color: a.color, instructions: a.instructions, does: '', keeps: '', tasks: [], needs,
        ...(a.web === false ? { web: false } : {}), ...(a.computer ? { computer: true } : {}),
        routines: routines.filter((r) => r.agentId === a.id && !r.trigger).map((r) => ({ name: r.name, prompt: r.prompt, schedule: clock(r.schedule) }))
      }
    })
  }
}

// Rebuild both incoming catalog data and outgoing RPC data at the core boundary. Reject malformed
// items before they can replace the offline copy or reach an install.
export function publicData(d: StoreItemData): StoreItemData {
  const str = (s: string, max: number, optional = false): string => {
    if (typeof s !== 'string' || (!optional && !s.trim()) || s.trim().length > max) throw new Error('text')
    return s.trim()
  }
  if (!['agent', 'team'].includes(d.kind) || !STORE_TINTS.includes(d.tint) || !Array.isArray(d.agents) || !d.agents.length || d.agents.length > (d.kind === 'agent' ? 1 : 8)) throw new Error('item')
  const handles = new Set<string>()
  const agents = d.agents.map((a): StoreAgentData => {
    if (typeof a.handle !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(a.handle) || handles.has(a.handle) || ![...STORE_TINTS, 'orange', 'lime'].includes(a.color)) throw new Error('agent')
    handles.add(a.handle)
    if (a.needs.length > 6 || a.tasks.length > 6 || a.routines.length > 10) throw new Error('size')
    return {
      handle: a.handle, name: str(a.name, 40), color: a.color, role: str(a.role, 60), does: str(a.does, 300), keeps: str(a.keeps, 80, true),
      instructions: str(a.instructions, 20000), ...(a.asks ? { asks: true } : {}), ...(a.web === false ? { web: false } : {}), ...(a.computer ? { computer: true } : {}),
      needs: a.needs.map(({ service, level, why }) => {
        if (typeof service !== 'string' || !Object.hasOwn(STORE_SERVICES, service) || (level !== 'read' && level !== 'read_write')) throw new Error('service')
        return { service, level, why: str(why, 120, true) }
      }),
      routines: a.routines.map((r) => ({ name: str(r.name, 80), prompt: str(r.prompt, 4000), schedule: clock(r.schedule) })),
      tasks: a.tasks.map((t) => str(t, 300, true)).filter(Boolean)
    }
  })
  return {
    kind: d.kind, tint: d.tint, title: str(d.title, 60), headline: str(d.headline, 90), pitch: str(d.pitch, 240), about: str(d.about, 1200), agents,
    steps: d.steps.slice(0, 12).filter((s) => handles.has(s.agent)).map((s) => ({ agent: s.agent, title: str(s.title, 80, true), text: str(s.text, 400, true), ...(s.when ? { when: str(s.when, 30) } : {}) })),
    ...(d.rhythm === 'week' || d.rhythm === 'month' ? { rhythm: d.rhythm } : {}),
    ...(d.kind === 'team' && d.channel ? { channel: { name: str(d.channel.name, 40), topic: str(d.channel.topic, 200, true) } } : {})
  }
}

// What the agents are now (their instructions, routines, needs) over what the last version said on its page:
// its cover and texts, each agent's own lines when it is still there, and the steps of the agents that stay.
export function updatedFrom(was: StoreItemData, now: StoreItemData): StoreItemData {
  const before = new Map(was.agents.map((a) => [a.handle, a]))
  return {
    ...now,
    tint: was.tint, title: was.title, headline: was.headline, pitch: was.pitch, about: was.about,
    ...(was.rhythm ? { rhythm: was.rhythm } : {}),
    ...(now.channel && was.channel ? { channel: { name: now.channel.name, topic: was.channel.topic } } : {}),
    agents: now.agents.map((a) => {
      const old = before.get(a.handle)
      return old ? { ...a, does: old.does, keeps: old.keeps, tasks: old.tasks } : a
    }),
    steps: was.steps.filter((st) => now.agents.some((a) => a.handle === st.agent))
  }
}
