// How many SQLite queries a full opening (connect, then snapshot) runs, and how long it takes, for the
// owner and a member of an install with many conversations. No time limit is asserted: the numbers are
// written for scripts/chat-baseline.mjs, which runs this file at 100 and 1,000 conversations.
//   CHAT_BASELINE_CONVERSATIONS  conversations in the install (default 100)
//   CHAT_BASELINE_WARMUP         openings per person before measuring (default 2)
//   CHAT_BASELINE_SAMPLES        measured openings per person (default 5)
//   CHAT_BASELINE_OUT            a file for the results as JSON (left out: none)
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { bootInstall, open, write, writeHistory, type Install, type Who } from './helpers/chat-baseline'

const count = (name: string, fallback: number): number => {
  const n = Number(process.env[name] ?? fallback)
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive whole number`)
  return n
}
const CONVERSATIONS = count('CHAT_BASELINE_CONVERSATIONS', 100)
const WARMUP = count('CHAT_BASELINE_WARMUP', 2)
const SAMPLES = count('CHAT_BASELINE_SAMPLES', 5)
const MEASURED: Who[] = ['owner', 'member']

// The scenario's conversations, then channels up to CONVERSATIONS, each with three messages and a reply in
// a thread. Of every four: two open, one closed with the owner and the member, one closed with the admin
// and the peer (neither the owner nor the member reads it).
function fill(install: Install): void {
  const db = install.db()
  const { ids, heritageAt } = install
  const people: Who[] = ['owner', 'admin', 'member', 'peer']
  try {
    const base = db.conversations().length
    for (let i = 0; base + i < CONVERSATIONS; i++) {
      const id = `filler-channel-${i}`
      const kind = i % 4
      const closed: Who[] | undefined = kind === 2 ? ['owner', 'member'] : kind === 3 ? ['admin', 'peer'] : undefined
      db.createConversation({ id, kind: 'channel', name: id, members: ['scribe'], createdBy: ids[closed?.[0] ?? 'owner'], ...(closed ? { people: closed.map((w) => ({ id: ids[w], since: 0 })) } : {}) })
      const at = heritageAt + 1_000_000 + i * 10_000
      const by = (n: number): Who => (closed ? closed[n % 2]! : people[(i + n) % 4]!)
      for (let n = 0; n < 3; n++) write(db, { id: `${id}-m${n}`, conversationId: id, author: { kind: 'person', id: ids[by(n)] }, text: `${id} message ${n}`, at: at + n * 1000 })
      write(db, { id: `${id}-r`, conversationId: id, author: { kind: 'person', id: ids[by(1)] }, text: `${id} reply`, at: at + 5000, threadId: `${id}-m0` })
    }
  } finally {
    db.close()
  }
}

const stats = (ms: number[]): { median: number; p95: number; min: number; max: number } => {
  const s = [...ms].sort((a, b) => a - b)
  const n = s.length
  const round = (x: number): number => +x.toFixed(2)
  return { median: round((s[Math.floor((n - 1) / 2)]! + s[Math.floor(n / 2)]!) / 2), p95: round(s[Math.ceil(n * 0.95) - 1]!), min: round(s[0]!), max: round(s[n - 1]!) }
}

it(`measures a full opening with ${CONVERSATIONS} conversations`, async () => {
  const install = await bootInstall()
  writeHistory(install)
  fill(install)
  const probe = new DatabaseSync(join(install.core.dataDir, 'tucano.db'), { readOnly: true })
  const rows = (table: string): number => (probe.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
  const total = { conversations: rows('conversations'), messages: rows('messages') }
  probe.close()
  expect(total.conversations).toBe(Math.max(CONVERSATIONS, 7))

  const times: Record<string, number[]> = { owner: [], member: [] }
  const queries: Record<string, Set<number>> = { owner: new Set(), member: new Set() }
  const shape: Record<string, { conversations: number; messages: number; bySql: [string, number][] }> = {}
  for (let round = 0; round < WARMUP + SAMPLES; round++) {
    // Alternate who goes first, so neither always opens right after the other.
    for (const w of round % 2 ? [...MEASURED].reverse() : MEASURED) {
      const { snap, queries: q, ms } = await open(install.core, install.ids[w])
      if (round < WARMUP) continue
      times[w]!.push(ms)
      queries[w]!.add(q.total)
      shape[w] ??= { conversations: snap.conversations.length, messages: snap.messages.length, bySql: [...q.bySql].sort((a, b) => b[1] - a[1]).slice(0, 10) }
    }
  }
  const results = Object.fromEntries(MEASURED.map((w) => [w, { ...shape[w]!, queries: [...queries[w]!], samples: times[w]!.length, ms: stats(times[w]!) }]))
  // The same opening runs the same queries every time.
  for (const w of MEASURED) expect(queries[w]!.size, w).toBe(1)
  const sqlite = (new DatabaseSync(':memory:').prepare('SELECT sqlite_version() AS v').get() as { v: string }).v
  const out = { conversations: total.conversations, messages: total.messages, warmup: WARMUP, samples: SAMPLES, node: process.version, sqlite, results }
  console.log(JSON.stringify(out, null, 2))
  if (process.env['CHAT_BASELINE_OUT']) writeFileSync(process.env['CHAT_BASELINE_OUT'], JSON.stringify(out, null, 2))
}, 600_000)
