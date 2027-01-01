// What each person gets when the chat opens, on SQLite: the reference a new storage must reproduce.
// One install (test/helpers/chat-baseline.ts, docs/chat-baseline.md) read through the real core.
import { AsyncResource } from 'node:async_hooks'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Message } from '../src/shared/types'
import { bootInstall, FILLERS, idOf, open, viewOf, writeHistory, type Install, type Snap, type Who } from './helpers/chat-baseline'

const EVERYONE: Who[] = ['owner', 'admin', 'member', 'peer']
const ALL_FILLERS = Array.from({ length: FILLERS }, (_, i) => `general ${String(i + 1).padStart(3, '0')}`)
let install: Install
const texts = (ms: Message[]): string[] => ms.map((m) => m.text)
const snapOf = async (w: Who): Promise<Snap> => (await open(install.core, install.ids[w])).snap

beforeAll(async () => {
  install = await bootInstall()
  writeHistory(install)
  // Each person's own reads: the admin read #general, the member read the conversation with the peer.
  await install.clients.admin.call('markRead', { conversationId: 'general' })
  await install.clients.member.call('markRead', { conversationId: idOf(install, 'pair:member/peer') })
}, 30_000)

describe('the opening of each person', () => {
  it('excludes background queries even when they run during an opening', async () => {
    const db = new DatabaseSync(':memory:')
    // A scheduler started before the opening has its own async context. Trigger it deterministically.
    const tick = AsyncResource.bind(() => db.prepare('SELECT 1 AS background').get())
    try {
      const { queries } = await open({
        ...install.core,
        connect(person) {
          tick()
          db.prepare('SELECT 1 AS foreground').get()
          return install.core.connect(person)
        }
      }, install.ids.member)
      expect(queries.bySql.get('SELECT 1 AS foreground')).toBe(1)
      expect(queries.bySql.has('SELECT 1 AS background')).toBe(false)
    } finally {
      db.close()
    }
  })

  it('matches the recorded reference, and is the same when opened again', async () => {
    const views = Object.fromEntries(await Promise.all(EVERYONE.map(async (w) => [w, viewOf(install, await snapOf(w))])))
    await expect(`${JSON.stringify(views, null, 2)}\n`).toMatchFileSnapshot('./fixtures/chat-baseline/views.json')
    for (const w of EVERYONE) expect(viewOf(install, await snapOf(w))).toEqual(views[w])
  })

  it('lists the conversations each person may read, with their own unread counts', async () => {
    const lists = Object.fromEntries(await Promise.all(EVERYONE.map(async (w) => [w, viewOf(install, await snapOf(w)).conversations.map((c) => `${c.label}=${c.unread}`)])))
    expect(lists).toEqual({
      // What someone else writes counts for each reader but its writer, and a finished reply only when nothing
      // there was unread yet. The scribe's reply before the invite counted for the owner, alone then.
      owner: ['#general=89', 'dm:owner/scribe=1', '#ops (owner, member)=1'],
      admin: ['#general=0', '#project-x (member, admin)=1'],
      member: ['#general=86', '#ops (owner, member)=1', '#project-x (member, admin)=2', 'pair:member/peer=0', 'dm:member/scribe=1'],
      peer: ['#general=87', 'pair:member/peer=1', 'dm:peer/scribe=1']
    })
  })
})

// Content that must reach exactly these people, whatever their role: never anyone else's opening, page,
// thread or event.
const AUDIENCE: Record<string, Who[]> = {
  'dm:owner/scribe': ['owner'],
  '#ops (owner, member)': ['owner', 'member'],
  '#project-x (member, admin)': ['member', 'admin'],
  'pair:member/peer': ['member', 'peer'],
  'dm:member/scribe': ['member'],
  'dm:peer/scribe': ['peer']
}
const PRIVATE_TEXTS: Record<string, string[]> = {
  'dm:owner/scribe': ['owner dm: salary review', 'owner dm: salary notes', 'owner dm: after invite'],
  '#ops (owner, member)': ['ops: vendor shortlist', 'ops: shortlist checked'],
  '#project-x (member, admin)': ['project-x: confidential scope', 'project-x: planner estimate', 'project-x: admin approves'],
  'pair:member/peer': ['pair: private between member and peer', 'pair: peer answers privately', 'pair: same millisecond A', 'pair: same millisecond B'],
  'dm:member/scribe': ['member dm: draft my review', 'member dm: review drafted'],
  'dm:peer/scribe': ['peer dm: plan my week', 'peer dm: week planned']
}

describe('privacy', () => {
  it("keeps each closed channel, conversation between two people and DM out of everyone else's opening", async () => {
    for (const w of EVERYONE) {
      const snap = await snapOf(w)
      const seen = new Set(snap.conversations.map((c) => c.id))
      expect(snap.messages.filter((m) => !seen.has(m.conversationId))).toEqual([])
      const text = JSON.stringify(snap)
      for (const [where, audience] of Object.entries(AUDIENCE)) {
        const id = where === 'dm:owner/scribe' ? 'dm-owner' : idOf(install, where)
        const mine = audience.includes(w)
        expect(seen.has(id), `${w} and ${where}`).toBe(mine)
        for (const t of PRIVATE_TEXTS[where]!) expect(text.includes(t), `${w} and "${t}"`).toBe(mine)
      }
    }
  })

  it('refuses the pages, threads and reads of a conversation between two people to the owner and an admin', async () => {
    const pair = idOf(install, 'pair:member/peer')
    for (const w of ['owner', 'admin'] as const) {
      const c = install.clients[w]
      await expect(c.call('olderMessages', { conversationId: pair, before: Number.MAX_SAFE_INTEGER })).rejects.toThrow()
      await expect(c.call('threadMessages', { rootId: 'pair-1' })).rejects.toThrow()
      await expect(c.call('markRead', { conversationId: pair })).rejects.toThrow()
      await expect(c.call('sendMessage', { conversationId: pair, text: 'let me in' })).rejects.toThrow()
    }
    await expect(install.clients.owner.call('olderMessages', { conversationId: idOf(install, '#project-x (member, admin)'), before: Number.MAX_SAFE_INTEGER })).rejects.toThrow()
    await expect(install.clients.peer.call('olderMessages', { conversationId: idOf(install, '#ops (owner, member)'), before: Number.MAX_SAFE_INTEGER })).rejects.toThrow()
  })

  it('sends a new message between two people to those two only', async () => {
    const pair = idOf(install, 'pair:member/peer')
    const live = 'pair: live message after the opening'
    const got = (w: Who): boolean => install.clients[w].events.some((e) => JSON.stringify(e).includes(live))
    await install.clients.peer.call('sendMessage', { conversationId: pair, text: live })
    const end = Date.now() + 5000
    while (!got('member')) {
      if (Date.now() > end) throw new Error('the member never got the message')
      await new Promise((r) => setTimeout(r, 20))
    }
    expect(got('owner')).toBe(false)
    expect(got('admin')).toBe(false)
    for (const w of ['owner', 'admin'] as const) expect(install.clients[w].events.some((e) => JSON.stringify(e).includes(pair))).toBe(false)
    expect((await snapOf('owner')).messages.some((m) => m.text === live)).toBe(false)
    expect((await snapOf('member')).messages.some((m) => m.text === live)).toBe(true)
  })
})

describe('the history limit of the first invite', () => {

  it('leaves what #general held before it to the owner, with one line in its place for the others', async () => {
    const owner = (await snapOf('owner')).messages.filter((m) => m.conversationId === 'general')
    expect(texts(owner)).toEqual(expect.arrayContaining(['before invite: launch plan']))
    for (const w of ['admin', 'member', 'peer'] as const) {
      const theirs = (await snapOf(w)).messages.filter((m) => m.conversationId === 'general')
      expect(texts(theirs).filter((t) => t.startsWith('before invite'))).toEqual([])
      expect(theirs.filter((m) => m.author.kind === 'system')).toHaveLength(1)
      // A reply after the invite, in a thread that started before it, still reaches them.
      expect(texts(theirs)).toContain('reply after invite to a thread from before it')
    }
  })

  // Back a page at a time with olderMessages, from `before`, until the page says there is nothing older.
  const back = async (w: Who, before: number): Promise<{ texts: string[]; lines: number }> => {
    const all: Message[] = []
    for (let i = 0; i < 10; i++) {
      const page = await install.clients[w].call<{ messages: Message[]; since: number }>('olderMessages', { conversationId: 'general', before })
      all.unshift(...page.messages)
      if (!page.since) return { texts: texts(all), lines: all.filter((m) => m.author.kind === 'system').length }
      before = page.since
    }
    throw new Error('never reached the start')
  }

  it('lets the owner scroll from the opening back to the start', async () => {
    const snap = await snapOf('owner')
    const older = await back('owner', snap.since!['general']!)
    expect(older.texts.slice(0, 3)).toEqual(['before invite: budget draft', 'before invite: budget notes', 'before invite: launch plan'])
  })

  it('stops anyone else scrolling back at the invite', async () => {
    for (const w of ['admin', 'member', 'peer'] as const) {
      const older = await back(w, Number.MAX_SAFE_INTEGER)
      expect(older.texts.filter((t) => t.startsWith('before invite')), w).toEqual([])
      expect(older.texts, w).toContain('old thread: release checklist')
      expect(older.lines, w).toBe(1)
    }
  })

  // Known gap 1. A thread from before the invite has a recent reply. Everyone should get the owner's
  // older-page mark so they can reach general 001 to 009, which they may read.
  it('keeps the older page mark of #general only for the owner (known gap)', async () => {
    const owner = await snapOf('owner')
    const tie = owner.messages.find((m) => m.text === 'general 011')!.at
    expect(owner.since).toEqual({ general: tie })
    // The rest of the first page is the owner's, with the line in place of the thread's first message.
    const lines = (s: Snap): string[] => s.messages.filter((m) => m.conversationId === 'general').map((m) => (m.id === 'pre-root' || m.author.kind === 'system' ? 'limit' : m.text))
    for (const w of ['admin', 'member', 'peer'] as const) {
      const snap = await snapOf(w)
      expect(snap.since?.['general'], w).toBeUndefined()
      expect(lines(snap), w).toEqual(lines(owner))
      expect(lines(snap).filter((t) => t.startsWith('general ')), w).toEqual(ALL_FILLERS.slice(9))
      const older = await install.clients[w].call<{ messages: Message[] }>('olderMessages', { conversationId: 'general', before: tie })
      expect(texts(older.messages).filter((t) => t.startsWith('general ')), w).toEqual(ALL_FILLERS.slice(0, 9))
    }
  })

  it('shows a member a thread from before the invite without its first message', async () => {
    const thread = await install.clients.member.call<Message[]>('threadMessages', { rootId: 'pre-root' })
    expect(thread.map((m) => `${m.author.kind}: ${m.text}`)).toEqual([expect.stringMatching(/^system: /), 'person: reply after invite to a thread from before it'])
    const owner = await install.clients.owner.call<Message[]>('threadMessages', { rootId: 'pre-root' })
    expect(texts(owner)).toEqual(['before invite: launch plan', 'reply after invite to a thread from before it'])
  })
})

describe('what the first page of #general holds', () => {
  const general = async (w: Who): Promise<Message[]> => (await snapOf(w)).messages.filter((m) => m.conversationId === 'general')

  it('keeps two messages of the same millisecond together across the edge of the page, and pages on without repeats', async () => {
    const snap = await snapOf('owner')
    const first = snap.messages.filter((m) => m.conversationId === 'general' && m.text.startsWith('general '))
    // The newest 100 plus the one tied with the oldest of them.
    expect(first).toHaveLength(101)
    expect(first.slice(0, 2).map((m) => m.text)).toEqual(['general 010', 'general 011'])
    expect(first[0]!.at).toBe(first[1]!.at)
    const older = await install.clients.owner.call<{ messages: Message[]; since: number }>('olderMessages', { conversationId: 'general', before: snap.since!['general']! })
    const fillers = [...older.messages, ...first].filter((m) => m.text.startsWith('general ')).map((m) => m.text)
    expect(fillers).toEqual(ALL_FILLERS)
  })

  // Known gap 2 (docs/chat-baseline.md). Wanted: every message once, ties included. Today olderMessages ends a
  // page on its 100th message and the next page starts strictly before that millisecond, so a message tied
  // with the last one of a page is skipped. The opening keeps such a tie (above); scrolling from a later
  // point does not.
  it('skips a message tied with the last one of an older page (known gap)', async () => {
    const first = await install.clients.owner.call<{ messages: Message[]; since: number }>('olderMessages', { conversationId: 'general', before: Number.MAX_SAFE_INTEGER })
    const top = first.messages.filter((m) => !m.threadId)
    expect(top).toHaveLength(100)
    const tied = ['general 010', 'general 011']
    expect(tied).toContain(top[0]!.text)
    expect(first.since).toBe(top[0]!.at)
    const second = await install.clients.owner.call<{ messages: Message[]; since: number }>('olderMessages', { conversationId: 'general', before: first.since })
    expect(second.since).toBe(0)
    const fillers = [...second.messages, ...first.messages].filter((m) => m.text.startsWith('general '))
    // Check chronology separately from membership. The older-page query orders by time alone.
    const times = fillers.map((m) => m.at)
    expect(times).toEqual([...times].sort((a, b) => a - b))
    const missing = tied.find((text) => text !== top[0]!.text)
    expect(fillers.map((m) => m.text).sort()).toEqual(ALL_FILLERS.filter((t) => t !== missing))
    // Everything else back to the start still comes, the owner's history from before the invite included.
    expect(texts(second.messages)).toEqual(expect.arrayContaining(['before invite: budget draft', 'before invite: launch plan', 'old thread: release checklist', 'Summarize the day', 'routine reply: nothing urgent today']))
  })

  it('brings an old thread with a recent reply, and the routine with its reply, from beyond the first page', async () => {
    for (const w of EVERYONE) {
      const ms = (await general(w)).map((m) => `${m.threadId ?? ''}|${m.text}`)
      expect(ms, w).toEqual(expect.arrayContaining(['|old thread: release checklist', 'old-root|old thread: first reply', 'old-root|old thread: newest reply', '|Summarize the day', '|routine reply: nothing urgent today']))
    }
    for (const w of EVERYONE) expect((await snapOf(w)).routines.map((r) => r.name), w).toEqual(['Daily digest'])
  })
})

describe('where the install keeps its data', () => {
  // The folder the core was given, after the scenario: each database with its tables and how many rows each
  // holds, and each other file or folder. docs/chat-baseline.md says what each one is for.
  // A backup's name says when it was made and of what: kept only as its shape.
  const stable = (name: string): string => name.replace(/\d{4}(-\d+){6}-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/, '<time>-<id>')
  it('matches the recorded inventory', async () => {
    const dir = install.core.dataDir
    // The day's copy of the database is made a moment after the core starts.
    const made = (): boolean => existsSync(join(dir, 'backups')) && readdirSync(join(dir, 'backups')).some((f) => f.endsWith('.db'))
    for (const end = Date.now() + 5000; !made(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error('no backup')
    const entries: Record<string, unknown> = {}
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name)
      if (name.endsWith('.db')) {
        const db = new DatabaseSync(path, { readOnly: true })
        const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name)
        entries[name] = Object.fromEntries(tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n]).filter(([, n]) => n))
        db.close()
      } else if (!/-(wal|shm)$/.test(name)) entries[name] = statSync(path).isDirectory() ? readdirSync(path).map(stable).sort() : 'file'
    }
    await expect(`${JSON.stringify(entries, null, 2)}\n`).toMatchFileSnapshot('./fixtures/chat-baseline/inventory.json')
  })
})
