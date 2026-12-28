// What an agent is told of its own work still under way in the place it answers now (live context): a reply of its
// own running beside this one, started by an earlier message, and commands it left running (background.ts). A
// second message in a direct message starts its own reply right away (nobody waits for the first to end): without
// this, that reply knew nothing of the first, and answered "is it done?" or "make it blue too" as if out of nowhere.
import { L } from '../shared/lang'
import type { ToolDef } from './gateway'

export interface Beside {
  asked?: string // the message it answers
  doing?: string // its last step, in words
  startedAt: number
}

export const TELL_REPLY: ToolDef = {
  name: 'tell_running_reply',
  get description() {
    return L('core.underWay.tellDescription')
  },
  get inputSchema() {
    return { type: 'object' as const, properties: { text: { type: 'string', description: L('core.underWay.tellText') }, reply: { type: 'number', description: L('core.underWay.tellReply') } }, required: ['text'] }
  }
}

const minutes = (from: number, now: number): string => L('core.underWay.minutes', { n: Math.max(0, Math.round((now - from) / 60_000)) })
const short = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

export function underWaySection(o: { files?: boolean; beside: Beside[]; left: { what: string; startedAt: number }[]; over?: { asked: string; endedAt: number }[]; me: string }, now = Date.now()): string {
  const over = o.over ?? []
  if (!o.beside.length && !o.left.length && !over.length) return ''
  return [
    L('core.underWay.title'),
    ...(o.beside.length
      ? [
          [L('core.underWay.besides', { me: o.me, tell: TELL_REPLY.name }), o.files && L('core.underWay.ownFolder')].filter(Boolean).join(' '),
          ...o.beside.map((b, i) => `${o.beside.length > 1 ? `${i + 1}.` : '-'} ${[b.asked && `"${short(b.asked, 200)}"`, b.doing && L('core.underWay.now', { doing: short(b.doing, 100) }), minutes(b.startedAt, now)].filter(Boolean).join(' · ')}`)
        ]
      : []),
    ...(o.left.length ? [L('core.underWay.leftRunning'), ...o.left.map((b) => `- ${short(b.what, 120)} · ${minutes(b.startedAt, now)}`)] : []),
    ...(over.length ? [L('core.underWay.over'), ...over.map((b) => `- "${short(b.asked, 120)}" · ${minutes(b.endedAt, now)}`)] : [])
  ].join('\n')
}
