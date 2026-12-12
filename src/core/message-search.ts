// Searching the messages from ⌘K ("Go to…"). Only in the conversations this person reaches and, of those, only
// what they see: the same rule as the history (People.pageFor). A hit carries the words around what was
// found, who wrote it and where, to open the conversation on that message.
import { foldText } from '../shared/fold-text'
import { L } from '../shared/lang'
import type { Db } from './db'
import { pairLabelFor } from './access-policy'
import type { People } from './people'
import type { Message, MessageHit, Person } from '../shared/types'

const MIN = 2 // letters before searching
const MAX_QUERY = 200
const SCAN = 300 // hits read from the database before checking who sees them
const SHOW = 8 // hits handed back (what the screen shows)
// Recent messages only: the search doesn't read the whole history on every key (a LIKE has no index). With
// the database's cap on rows (SEARCH_SCAN_ROWS in core/db.ts), anything older doesn't show, and the screen
// doesn't say so.
const WINDOW_DAYS = 180

export function searchMessages(db: Db, people: People, person: Person, q: string, max = SHOW, conversationId?: string): MessageHit[] {
  const query = q.trim().slice(0, MAX_QUERY)
  if (query.length < MIN) return []
  const convs = db.conversations(person.id).filter((c) => (conversationId === undefined || conversationId === c.id) && people.canSeeConversation(person, c))
  const byId = new Map(convs.map((c) => [c.id, c]))
  const found = db.searchMessages(query, convs.map((c) => c.id), SCAN, Date.now() - WINDOW_DAYS * 86_400_000)
  // Each conversation goes through the history's rule; the "earlier history" line it adds isn't a hit.
  const groups = new Map<string, typeof found>()
  for (const m of found) groups.set(m.conversationId, [...(groups.get(m.conversationId) ?? []), m])
  const visible = [...groups.values()].flatMap((list) => people.pageFor(person, list).filter((m) => !m.id.startsWith('heritage:')))
  return visible
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
    .map((m) => {
      const c = byId.get(m.conversationId)
      // The name as this person sees it: a conversation between two people by the other one's name, a channel by its label.
      const shown = c ? pairLabelFor(db, person.id, c) : undefined
      const where = !shown ? '' : shown.pair ? (shown.label ?? '') : shown.kind === 'channel' ? `#${shown.label || shown.name}` : (db.agent(shown.members[0] ?? '')?.name ?? '')
      return { conversationId: m.conversationId, messageId: m.id, ...(m.threadId ? { threadId: m.threadId } : {}), at: m.at, author: authorName(db, people, person, m), where, snippet: snippetOf(m.text, query) }
    })
}

// Who wrote it, as this person may know: an agent hidden from them (restricted access) goes unnamed, and a
// routine's message is signed with the routine's name.
function authorName(db: Db, people: People, person: Person, m: Message): string {
  const a = m.author
  if (a.kind === 'agent') return people.agentHidden(person, a.id) ? '' : (db.agent(a.id)?.name ?? '')
  if (a.kind === 'person') return db.person(a.id)?.name ?? ''
  if (a.kind === 'routine') return m.routine?.name || db.routine(a.id)?.name || L('core.messageSearch.routine')
  return 'Tucano'
}

// The words around what was found, on one line: a little before and after, with "…".
export function snippetOf(text: string, q: string, before = 50, after = 90): string {
  const flat = text.normalize('NFC').replace(/\s+/g, ' ').trim()
  const at = foldText(flat).indexOf(foldText(q))
  if (at < 0) return flat.slice(0, before + after)
  const start = Math.max(0, at - before)
  const end = Math.min(flat.length, at + q.length + after)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

// One search at a time in the whole core, and not many in a row. Held back, it throws 'busy' (the screen tries
// again), never [], which the screen would show as "Nothing matching". The database is synchronous: the
// "running" flag only catches a search called from inside another; the real guard is the pause after each
// one, as long as it took (up to MAX_PAUSE_MS), when no other starts and everyone else's requests go on.
const MAX_PAUSE_MS = 1_000
export class SearchGate {
  private running = false
  private freeAt = 0
  private readonly last = new Map<string, number>()
  constructor(
    private readonly gapMs: number,
    private readonly now: () => number = Date.now
  ) {}

  run<T>(personId: string, search: () => T): T {
    const start = this.now()
    if (this.running || start < this.freeAt || start - (this.last.get(personId) ?? -Infinity) < this.gapMs) throw new Error('busy')
    this.running = true
    this.last.set(personId, start)
    try {
      return search()
    } finally {
      const end = this.now()
      this.running = false
      this.freeAt = end + Math.min(Math.max(0, end - start), MAX_PAUSE_MS)
    }
  }
}
