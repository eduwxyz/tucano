// The computers people lent this server (docs/local-node.md) that an agent may use: each is a connector of
// its person's, and the agent has it when it holds a grant on it. Off means no Tucano app is calling from there (it's
// closed, or the computer is asleep or without a network).
import { L, locale } from '../../shared/lang'
import { nodeOf } from '../../shared/node-link'
import type { Agent, Connector } from '../../shared/types'
import { workplaceOf } from '../../shared/workplace'

export interface LentComputer {
  id: string
  name: string
  on: boolean // the Tucano app is open there and linked
  owner: string // who lent it (a person's id)
  mine: boolean // lent by whoever is looking
}

export function lentComputersOf(s: { connectors: Connector[]; people: { id: string; role: string }[]; you: string }, agent: Pick<Agent, 'grants'>): LentComputer[] {
  return allLent(s).filter((c) => (agent.grants[c.id] ?? 'none') !== 'none')
}

// Every computer lent to this server that the viewer knows of.
function allLent(s: Parameters<typeof lentComputersOf>[0]): LentComputer[] {
  const boss = s.people.find((p) => p.role === 'owner')?.id
  return s.connectors.flatMap((c) => {
    const node = nodeOf(c.url)
    if (!node) return []
    const owner = node.owner ?? boss ?? ''
    return [{ id: c.id, name: c.name, on: c.status === 'connected', owner, mine: owner === s.you }]
  })
}

// One computer's page in Settings › Computer, by its connector (Settings.tsx), and the one to open for "Pick the
// agents" in the app: the viewer's that is connected. With none or several, '': the list of them.
export const PC = 'pc:'
export function lentPage(s: Parameters<typeof lentComputersOf>[0]): string {
  const on = allLent(s).filter((c) => c.mine && c.on)
  return on.length === 1 ? `${PC}${on[0]!.id}` : ''
}

// What an agent is missing of the computers it may use: the ones not connected (`off`), and the viewer's own that are
// connected without it having access (`instead`): most likely the same computer, from a newer connection. One whose
// person has another of the same name on, that the agent already uses, isn't missed.
export function missingComputers(s: Parameters<typeof lentComputersOf>[0], agent: Pick<Agent, 'grants'>): { off: LentComputer[]; instead: LentComputer[] } {
  const has = lentComputersOf(s, agent)
  const off = has.filter((c) => !c.on && !has.some((o) => o.on && o.owner === c.owner && o.name === c.name))
  const instead = off.some((c) => c.mine) ? allLent(s).filter((c) => c.mine && c.on && !has.some((h) => h.id === c.id)) : []
  return { off, instead }
}

// How a lent computer is, in words that tell two of the same name apart: "connected now", "last seen 17/12".
export function lentWords(c: Pick<Connector, 'status' | 'seenAt'>, now = Date.now()): string {
  if (c.status === 'connected') return L('ui.lent.connectedNow')
  if (!c.seenAt) return L('ui.lent.notConnected')
  const at = new Date(c.seenAt)
  const today = new Date(now)
  if (at.toDateString() === today.toDateString()) return L('ui.lent.lastSeenToday', { when: at.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })
  return L('ui.lent.lastSeen', { when: at.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit', ...(at.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) }) })
}

// Whether what I ask this agent for is done on my computer and not on the server, as things are now (shared/workplace.ts).
export function worksOnMine(s: Parameters<typeof lentComputersOf>[0], agent: Pick<Agent, 'grants' | 'workplace'>): boolean {
  const mine = lentComputersOf(s, agent).filter((c) => c.mine)
  const where = workplaceOf(agent)
  return mine.length > 0 && (where === 'computer_only' || (where === 'computer_first' && mine.some((c) => c.on)))
}
