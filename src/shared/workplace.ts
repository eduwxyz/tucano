// On a server, where an agent works when it has two places to: the server's computer, and the one of whoever it
// is working for, lent to the server (shared/node-link.ts). Kept on the agent; whose computer it is depends on
// who asked, so on a team it is never someone else's. On a person's own computer there is nothing to choose.
import { nodeOf } from './node-link'
import type { Agent, Connector } from './types'

export const WORKPLACES = [
  'computer_first', // their computer; while it isn't connected, the server's, saying what is left out
  'computer_only', // their computer and nowhere else: not connected, it says so and stops
  'server', // the server's; their computer only when they ask for it
  'agent' // it picks, request by request
] as const
export type Workplace = (typeof WORKPLACES)[number]
export const isWorkplace = (v: unknown): v is Workplace => WORKPLACES.includes(v as Workplace)

// Unset is how it was before there was a choice: the agent picks.
export const workplaceOf = (a: Pick<Agent, 'workplace'>): Workplace => (isWorkplace(a.workplace) ? a.workplace : 'agent')

// The system of a lent computer (macOS, Windows, Linux): its own words for the tool that runs its commands name it,
// in every language and from before this existed, and the server keeps them while it is off.
export const lentSystem = (tools: { name: string; description: string }[]): string | undefined => /\b(macOS|Windows|Linux)\b/.exec(tools.find((t) => t.name === 'node_bash')?.description ?? '')?.[1]

// What giving an agent its first lent computer makes of that choice: that computer first. Whoever gives it one
// means it to be used, and sees the choice right there. One that already had a computer lent, or a choice
// made, stays as it is: work that has been running on the server doesn't move by itself.
export function workplaceOnGrant(a: Pick<Agent, 'workplace' | 'grants'>, connectors: Pick<Connector, 'id' | 'url'>[]): Workplace | undefined {
  if (a.workplace) return a.workplace
  return connectors.some((c) => nodeOf(c.url) && (a.grants[c.id] ?? 'none') !== 'none') ? undefined : 'computer_first'
}
