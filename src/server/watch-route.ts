// Who a sentence spoken to the watch is for: the agent named at its start ("Nina, …", "pra Nina …",
// "para a Nina …", "@nina …"), by name or by @handle, ignoring case and accents. No name: no one
// (the watch then talks to the Tuca). Pure: no core, no server.

export interface Callable {
  id: string
  name: string
  handle: string
}

// Letters without accents, lower case: "Ângela" and "angela" read the same.
const plain = (c: string): string => c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// Where the target ends in `text` when it starts at `from` (accents and case aside), or -1.
function consume(text: string, from: number, target: string): number {
  let at = from
  for (const t of target) {
    if (at >= text.length) return -1
    const cp = text.codePointAt(at)!
    const ch = String.fromCodePoint(cp)
    if (plain(ch) !== t) return -1
    at += ch.length
  }
  return at
}

const isWordChar = (c: string | undefined): boolean => !!c && /[\p{L}\p{N}_]/u.test(c)
const PUNCT = /^[\s,:;.!?…–—-]+/
// "pra", "para" or "pro", then maybe an article: how one says who it is for.
const PREFIX = /^(?:pra|para|pro|to|for)\s+(?:(?:a|o|the)\s+)?/i

export function addressee(text: string, agents: Callable[]): { agentId: string | null; rest: string } {
  const none = { agentId: null, rest: text }
  const trimmed = text.trimStart()
  const lead = text.length - trimmed.length
  const marked = trimmed.startsWith('@')
  const prefixed = !marked ? PREFIX.exec(trimmed) : null
  // After "@" or "pra Nina", the name may be followed by a space alone; a bare name needs its comma or colon.
  const start = lead + (marked ? 1 : (prefixed?.[0].length ?? 0))
  const loose = marked || !!prefixed
  let best: { id: string; end: number; len: number } | undefined
  let tie = false
  for (const a of agents) {
    const names = new Set<string>()
    for (const n of [a.name, a.handle.replace(/^@/, ''), a.name.split(/\s+/)[0] ?? '']) {
      const key = [...n.trim()].map(plain).join('')
      if (key.length >= 2) names.add(key)
    }
    for (const key of names) {
      const end = consume(text, start, key)
      if (end < 0 || isWordChar(text[end])) continue
      const rest = text.slice(end)
      // A bare name must be set apart by a comma or colon ("Nina, …"), or "Nina" opening any sentence would route it.
      if (!loose && !/^\s*[,:;–—-]/.test(rest)) continue
      if (!best || key.length > best.len) {
        best = { id: a.id, end, len: key.length }
        tie = false
      } else if (key.length === best.len && best.id !== a.id) tie = true
    }
  }
  if (!best || tie) return none
  const rest = text.slice(best.end).replace(PUNCT, '').trim()
  // Only the name was said: there is nothing to tell them yet.
  return rest ? { agentId: best.id, rest } : none
}

export type VoiceTarget = { kind: 'tuca' } | { kind: 'auto' } | { kind: 'agent'; id: string }

// The watch's "Sua voz vai para" setting, from the `to` query parameter: anything unknown is the Tuca.
export function parseTarget(raw: string | null): VoiceTarget {
  if (raw === 'auto') return { kind: 'auto' }
  const id = raw?.startsWith('agent:') ? raw.slice(6) : ''
  return /^[\w-]{1,100}$/.test(id) ? { kind: 'agent', id } : { kind: 'tuca' }
}
