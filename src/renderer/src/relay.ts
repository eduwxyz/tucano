// The "request relay": the hand-offs a person's message set off, read as strands of who passed what on to whom.
import type { Delegation } from '../../shared/types'

export interface Strand {
  id: string // the root hand-off's id
  subject: string
  state: 'open' | 'failed' | 'cancelled' | 'done'
  items: Delegation[] // the root and everything passed on from it, in time order
}

export interface Relay {
  strands: Strand[]
  open: Delegation[] // still going; the ones waiting on the person first
  counts: { done: number; open: number; failed: number; cancelled: number; total: number } // total: all but the cancelled
  faces: string[] // distinct agents asked, in the order they were first asked
}

const needsYou = (d: Delegation): boolean => d.state === 'open' && !!(d.asking || d.approval)

// First line of what was asked, without the "Nina, " that addresses the agent, cut at the first sentence.
export function subjectOf(text: string): string {
  const line = (text.split('\n')[0] ?? '').trim().replace(/^[\p{L}]+(?:\s+[\p{L}]+){0,2},\s+/u, '')
  const cap = line.charAt(0).toUpperCase() + line.slice(1)
  const end = cap.indexOf('. ')
  const sentence = end >= 0 ? cap.slice(0, end) : cap
  return sentence.length > 72 ? `${sentence.slice(0, 72).trimEnd()}…` : sentence.replace(/\.$/, '')
}

const stateOf = (items: Delegation[]): Strand['state'] =>
  items.some((d) => d.state === 'open') ? 'open' : items.some((d) => d.state === 'failed') ? 'failed' : items.every((d) => d.state === 'cancelled') ? 'cancelled' : 'done'

const RANK = { open: 0, failed: 1, done: 2, cancelled: 3 } as const

export function relayOf(asked: Delegation[]): Relay {
  const sorted = asked.map((d, i) => ({ d, i })).sort((a, b) => a.d.createdAt - b.d.createdAt || a.i - b.i).map((x) => x.d)
  // A hand-off continues the most recent earlier one that landed on whoever is now passing it on.
  const strandOf = new Map<string, Strand>()
  const strands: Strand[] = []
  sorted.forEach((d, i) => {
    const parent = sorted.slice(0, i).findLast((p) => p.to === d.from)
    const into = parent ? strandOf.get(parent.id) : undefined
    if (into) {
      into.items.push(d)
      strandOf.set(d.id, into)
    } else {
      const s: Strand = { id: d.id, subject: subjectOf(d.text), state: 'open', items: [d] }
      strands.push(s)
      strandOf.set(d.id, s)
    }
  })
  for (const s of strands) s.state = stateOf(s.items)
  const urgent = (s: Strand): number => (s.items.some(needsYou) ? 0 : 1)
  const ordered = strands
    .map((s, i) => ({ s, i }))
    .sort((a, b) => RANK[a.s.state] - RANK[b.s.state] || (a.s.state === 'open' ? urgent(a.s) - urgent(b.s) : 0) || a.i - b.i)
    .map((x) => x.s)
  const open = sorted.filter((d) => d.state === 'open')
  const count = (state: Delegation['state']): number => sorted.filter((d) => d.state === state).length
  return {
    strands: ordered,
    open: [...open.filter(needsYou), ...open.filter((d) => !needsYou(d))],
    counts: { done: count('done'), open: open.length, failed: count('failed'), cancelled: count('cancelled'), total: sorted.length - count('cancelled') },
    faces: [...new Set(sorted.map((d) => d.to))],
  }
}
