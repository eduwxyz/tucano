import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, EngineId, Message, Settings, Step } from '../src/shared/types'
import { Db } from '../src/core/db'
import { claudeArgs, claudeEngine, claudeInput, claudeParser, claudeProjectDir, MAX_IDLE } from '../src/core/engines/claude'
import { LiveCli } from '../src/core/engines/cli'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, EngineEvent, Turn } from '../src/core/engines/types'
import { Gateway, textResult, type ToolDef } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { SESSION_COMPACT_AT, SESSION_KEEP_MS, SESSION_MAX_CONTEXT, SESSION_TTL_MS, sessionConfig, Sessions, type SessionStore, type Shown, type StoredSession } from '../src/core/sessions'

const ready = { installed: true, loggedIn: true }
const isWin = process.platform === 'win32'

// ---------- the store ----------

describe('Sessions', () => {
  let now = 1_000
  let forgot: string[] = []
  let gone = new Set<string>()
  const store = (): Sessions => new Sessions({ exists: (id) => !gone.has(id), forget: (s) => void forgot.push(s.id), now: () => now })
  const msgs = (...ids: string[]): Shown[] => ids.map((id) => ({ id, block: `[Edu]\n${id}` }))
  const cfg = sessionConfig({ system: 'a', tools: [] })

  beforeEach(() => {
    now = 1_000
    forgot = []
    gone = new Set()
  })

  // A first reply over m1, m2; the agent answers r1.
  const started = (s: Sessions) => {
    const p = s.begin('k', { config: cfg, shown: msgs('m1', 'm2') })!
    s.end('k', p, { ok: true, config: cfg, shown: msgs('m1', 'm2'), reply: 'r1', context: 1_000 })
    return p
  }

  it('starts with everything, then goes on with only what came after its last reply', () => {
    const s = store()
    const first = started(s)
    expect(first).toMatchObject({ resume: false, send: ['m1', 'm2'] })
    const next = s.begin('k', { config: cfg, shown: [...msgs('m1', 'm2'), { id: 'r1', block: '[Lia]\nresposta' }, ...msgs('m3', 'm4')] })
    expect(next).toEqual({ id: first.id, token: first.token, resume: true, send: ['m3', 'm4'], live: false })
  })

  it('goes on when a reply of its own agent that started before the end of this one turns up in between, and sends it', () => {
    const s = store()
    const p = started(s)
    const with_ = (late?: true): Shown[] => [...msgs('m1'), { id: 'r0', block: 'x', ...(late ? { late } : {}) }, ...msgs('m2'), { id: 'r1', block: 'x' }]
    expect(s.begin('k', { config: cfg, shown: with_(true) })).toMatchObject({ id: p.id, resume: true, send: ['r0'] })
    s.end('k', p, { ok: true, config: cfg, shown: msgs('m1', 'm2'), reply: 'r1', context: 1_000 })
    expect(s.begin('k', { config: cfg, shown: with_() })).toMatchObject({ resume: false })
  })

  it('goes on when only the live context changed, and sends it again only then', () => {
    const s = store()
    const p = s.begin('k', { config: cfg, shown: msgs('m1'), live: 'memórias: A' })!
    s.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), live: 'memórias: A', reply: 'r1', context: 1_000 })
    expect(s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')], live: 'memórias: A' })).toMatchObject({ id: p.id, resume: true, live: false })
    s.end('k', p, { ok: true, config: cfg, shown: msgs('m1', 'm2'), live: 'memórias: A', reply: 'r2', context: 1_000 })
    expect(s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2'), { id: 'r2', block: 'x' }, ...msgs('m3')], live: 'memórias: A, B' })).toMatchObject({ id: p.id, resume: true, send: ['m3'], live: true })
    expect(forgot).toEqual([])
  })

  it('goes on after older messages leave the window', () => {
    const s = store()
    started(s)
    expect(s.begin('k', { config: cfg, shown: [{ id: 'r1', block: 'x' }, ...msgs('m3')] })).toMatchObject({ resume: true, send: ['m3'] })
  })

  it('starts over, letting the old one go, when anything it saw changed', () => {
    const cases: [string, (s: Sessions) => ReturnType<Sessions['begin']>][] = [
      ['another system prompt or tools', (s) => s.begin('k', { config: sessionConfig({ system: 'b', tools: [] }), shown: msgs('m1', 'm2', 'm3') })],
      ['a message edited', (s) => s.begin('k', { config: cfg, shown: [{ id: 'm1', block: '[Edu]\nmudou' }, ...msgs('m2', 'm3')] })],
      ['a message turning up in between', (s) => s.begin('k', { config: cfg, shown: msgs('m1', 'mx', 'm2', 'm3') })],
      ['a message deleted', (s) => ((gone = new Set(['m1'])), s.begin('k', { config: cfg, shown: msgs('m2', 'm3') }))],
      ['too long ago', (s) => ((now += SESSION_KEEP_MS + 1), s.begin('k', { config: cfg, shown: msgs('m1', 'm2', 'm3') }))],
      ['"try again"', (s) => s.begin('k', { config: cfg, shown: msgs('m1', 'm2', 'm3'), restart: true })],
      ['nothing new to send', (s) => s.begin('k', { config: cfg, shown: msgs('m1', 'm2') })]
    ]
    for (const [why, next] of cases) {
      forgot = []
      gone = new Set()
      now = 1_000
      const s = store()
      const first = started(s)
      const p = next(s)
      expect(p?.resume, why).toBe(false)
      expect(p?.id, why).not.toBe(first.id)
      expect(forgot, why).toEqual([first.id])
    }
  })

  it('goes on past the cache while it is small, and starts over when resuming it would cost more than that', () => {
    const after = (context: number | undefined, idle: number): boolean | undefined => {
      const s = store()
      now = 1_000
      const p = s.begin('k', { config: cfg, shown: msgs('m1'), compacts: true })!
      s.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1', context })
      now += idle
      return s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')], compacts: true })?.resume
    }
    expect(after(SESSION_MAX_CONTEXT, SESSION_TTL_MS + 1)).toBe(true)
    expect(after(SESSION_MAX_CONTEXT, SESSION_KEEP_MS)).toBe(true)
    expect(after(SESSION_MAX_CONTEXT, SESSION_KEEP_MS + 1)).toBe(false)
    expect(after(SESSION_MAX_CONTEXT + 1, SESSION_TTL_MS)).toBe(true) // the cache still holds it
    expect(after(SESSION_MAX_CONTEXT + 1, SESSION_TTL_MS + 1)).toBe(false)
    expect(after(undefined, SESSION_TTL_MS + 1)).toBe(false) // its size isn't known
  })

  it('goes on with nothing new when the reply has a task (an approval, a routine)', () => {
    const s = store()
    started(s)
    expect(s.begin('k', { config: cfg, shown: msgs('m1', 'm2'), task: true })).toMatchObject({ resume: true, send: [] })
  })

  it('starts over once it has grown past what a fresh start costs', () => {
    const s = store()
    const p = s.begin('k', { config: cfg, shown: msgs('m1') })!
    s.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1', context: SESSION_MAX_CONTEXT + 1 })
    expect(s.begin('k', { config: cfg, shown: msgs('m1', 'm2') })?.resume).toBe(false)
  })

  it('goes on past that size where its engine compacts, and asks for the compaction only past its own mark', () => {
    const s = store()
    const p = s.begin('k', { config: cfg, shown: msgs('m1') })!
    s.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1', context: SESSION_MAX_CONTEXT + 1 })
    expect(s.needsCompact('k', p.id)).toBe(false)
    const mid = s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')], compacts: true })!
    expect(mid).toEqual({ id: p.id, token: p.token, resume: true, send: ['m2'], live: false })
    s.end('k', mid, { ok: true, config: cfg, shown: msgs('m1', 'm2'), reply: 'r1b', context: SESSION_COMPACT_AT + 1 })
    expect(s.needsCompact('k', p.id)).toBe(true)
    const next = s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2'), { id: 'r1b', block: 'x' }], task: true, compacts: true })!
    expect(next).toEqual({ id: p.id, token: p.token, resume: true, send: [], live: false, compact: true })
    s.end('k', next, { ok: true, config: cfg, shown: msgs('m1', 'm2'), reply: 'r2', context: 9_000 }) // its size after the compaction
    const after = s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2'), { id: 'r2', block: 'x' }, ...msgs('m3')], compacts: true })!
    expect(after).toMatchObject({ id: p.id, resume: true, send: ['m3'] })
    expect(after.compact).toBeUndefined()
    expect(forgot).toEqual([])
  })

  it('takes the size a compaction between replies left, so the next reply goes on as it is', () => {
    const s = store()
    const p = s.begin('k', { config: cfg, shown: msgs('m1') })!
    s.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1', context: SESSION_COMPACT_AT + 1 })
    s.compacted('k', 'another-session', 1_000) // not this one: nothing changes
    expect(s.needsCompact('k', p.id)).toBe(true)
    s.compacted('k', p.id, 12_000)
    expect(s.needsCompact('k', p.id)).toBe(false)
    const next = s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')], compacts: true })!
    expect(next).toMatchObject({ id: p.id, resume: true, send: ['m2'] })
    expect(next.compact).toBeUndefined()
  })

  describe('kept in the database', () => {
    let saved: Map<string, StoredSession>
    const kept = (): SessionStore => ({ load: () => [...saved.values()], put: (x) => void saved.set(x.key, structuredClone(x)), remove: (key) => void saved.delete(key) })
    const make = (): Sessions => new Sessions({ exists: (id) => !gone.has(id), forget: (x) => void forgot.push(x.id), now: () => now, store: kept() })
    beforeEach(() => {
      saved = new Map()
    })

    it('writes a session down with its engine and what that engine needs, and goes on with it after a restart', () => {
      const a = make()
      const p = a.begin('k', { config: cfg, shown: msgs('m1') })!
      a.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1', context: 1_000, engine: 'claude', state: { file: 'f.jsonl' } })
      expect(saved.get('k')).toMatchObject({ id: p.id, token: p.token, engine: 'claude', state: { file: 'f.jsonl' }, context: 1_000 })

      now += 60_000 // the app starts again
      const b = make()
      const asked: StoredSession[] = []
      b.restore((x) => (asked.push(x), true))
      expect(asked.map((x) => x.key)).toEqual(['k'])
      expect(b.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')] })).toEqual({ id: p.id, token: p.token, resume: true, send: ['m2'], live: false })
      expect(forgot).toEqual([])
    })

    it('takes back a small one past the cache, and lets go of the old ones and those their engine lost', () => {
      const a = make()
      const p = a.begin('k', { config: cfg, shown: msgs('m1') })!
      a.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1', context: 1_000, engine: 'claude' })
      const q = a.begin('j', { config: cfg, shown: msgs('m1') })!
      a.end('j', q, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r2', context: 1_000, engine: 'claude' })

      const lost = make()
      lost.restore((x) => x.key === 'j')
      expect([...saved.keys()]).toEqual(['j'])
      expect(lost.begin('k', { config: cfg, shown: msgs('m1', 'm2') })?.resume).toBe(false)

      now += SESSION_TTL_MS + 1
      const asked: string[] = []
      make().restore((x) => (asked.push(x.key), true))
      expect(asked).toEqual(['j'])

      now += SESSION_KEEP_MS
      make().restore((x) => (asked.push(x.key), true))
      expect(asked).toEqual(['j'])
      expect(saved.size).toBe(0)
    })

    it('takes a session out when it goes', () => {
      const a = make()
      const p = a.begin('k', { config: cfg, shown: msgs('m1') })!
      a.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1', context: 1_000 })
      const q = a.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')] })!
      a.end('k', q, { ok: false, config: cfg, shown: msgs('m1', 'm2') })
      expect(saved.size).toBe(0)
    })

    it('goes on with the reply when the database fails it', () => {
      const s = new Sessions({ exists: () => true, forget: () => {}, now: () => now, store: { load: () => { throw new Error('locked') }, put: () => { throw new Error('locked') }, remove: () => { throw new Error('locked') } } })
      s.restore(() => true)
      const p = s.begin('k', { config: cfg, shown: msgs('m1') })!
      expect(() => s.end('k', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1' })).not.toThrow()
      expect(s.begin('k', { config: cfg, shown: [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')] })?.resume).toBe(true)
    })
  })

  it('lets a session go when its reply didn’t end well', () => {
    const s = store()
    const first = started(s)
    const p = s.begin('k', { config: cfg, shown: msgs('m1', 'm2', 'm3') })!
    s.end('k', p, { ok: false, config: cfg, shown: msgs('m1', 'm2', 'm3') })
    expect(forgot).toEqual([first.id])
    expect(s.has('k')).toBe(false)
    // and a new one that never got a good reply is let go too
    const q = s.begin('k', { config: cfg, shown: msgs('m1') })!
    s.end('k', q, { ok: false, config: cfg, shown: msgs('m1') })
    expect(forgot).toEqual([first.id, q.id])
  })

  it('stays as it was when the reply was stopped before the session got it, and lets go of one that never got anything', () => {
    const s = store()
    const first = started(s)
    const seen = [...msgs('m1', 'm2'), { id: 'r1', block: 'x' }]
    const p = s.begin('k', { config: cfg, shown: [...seen, ...msgs('m3')] })!
    s.end('k', p, { ok: false, unread: true, config: cfg, shown: [...seen, ...msgs('m3')], reply: 'r2' })
    expect(s.begin('k', { config: cfg, shown: [...seen, ...msgs('m3', 'm4')] })).toMatchObject({ id: first.id, resume: true, send: ['m3', 'm4'] })
    const q = s.begin('new', { config: cfg, shown: msgs('m1') })!
    s.end('new', q, { ok: false, unread: true, config: cfg, shown: msgs('m1') })
    expect(forgot).toEqual([q.id])
  })

  it('remembers what was under way at a stop until the next reply has read it, also after a restart', () => {
    let saved: StoredSession[] = []
    const make = (): Sessions => new Sessions({ exists: () => true, forget: () => {}, now: () => now, store: { load: () => saved, put: (x) => void (saved = [structuredClone(x)]), remove: () => {} } })
    const a = make()
    const p = a.begin('k', { config: cfg, shown: msgs('m1') })!
    a.end('k', p, { ok: true, cut: ['Enviar o e-mail'], config: cfg, shown: msgs('m1'), reply: 'r1', context: 1_000 })
    const b = make()
    b.restore(() => true)
    const next = [...msgs('m1'), { id: 'r1', block: 'x' }, ...msgs('m2')]
    const q = b.begin('k', { config: cfg, shown: next })!
    expect(q.cut).toEqual(['Enviar o e-mail'])
    b.end('k', q, { ok: true, config: cfg, shown: next, reply: 'r2', context: 1_000 })
    expect(b.begin('k', { config: cfg, shown: [...next, { id: 'r2', block: 'x' }, ...msgs('m3')] })?.cut).toBeUndefined()
  })

  it('gives no session to a second reply while the first one runs', () => {
    const s = store()
    expect(s.begin('k', { config: cfg, shown: msgs('m1') })).toBeDefined()
    expect(s.begin('k', { config: cfg, shown: msgs('m1') })).toBeUndefined()
    expect(s.begin('other', { config: cfg, shown: msgs('m1') })).toBeDefined()
  })

  it('lets an archived agent’s or a deleted conversation’s sessions go, a running one when it ends', () => {
    const s = store()
    const idle = started(s)
    const p = s.begin('a1:c2:', { config: cfg, shown: msgs('m1') })!
    s.dropWhere((key) => key === 'k' || key.startsWith('a1:'))
    expect(forgot).toEqual([idle.id])
    s.end('a1:c2:', p, { ok: true, config: cfg, shown: msgs('m1'), reply: 'r1' })
    expect(forgot).toEqual([idle.id, p.id])
    expect(s.has('a1:c2:')).toBe(false)
  })

  it('sweeps the ones that can no longer go on', () => {
    const s = store()
    const first = started(s)
    now += SESSION_TTL_MS + 1
    s.sweep()
    expect(forgot).toEqual([]) // small: it goes on
    now += SESSION_KEEP_MS
    s.sweep()
    expect(forgot).toEqual([first.id])
  })
})

// ---------- the runner, with a fake engine that takes sessions ----------

function agent(id: string, handle: string, extra: Partial<Agent> = {}): Agent {
  return { id, name: handle, handle, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }
}

describe('a reply with a kept session', () => {
  let db: Db
  let settings: Settings
  let turns: Turn[]
  let released: string[]

  const recorded = (e: Engine): Engine => ({ ...e, run: (t) => (turns.push(t), e.run(t)) })
  function runner(opts: { delayMs?: number; reply?: (t: Turn) => string; sessions?: boolean } = {}): Runner {
    const claude = recorded(fakeEngine('claude', { delayMs: opts.delayMs ?? 1, reply: opts.reply, sessions: opts.sessions ?? true, released }))
    const engines: Record<EngineId, Engine> = { claude, codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    return new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ks-work-')) })
  }
  const agentMessages = (): Message[] => db.messages().filter((m) => m.author.kind === 'agent')

  beforeEach(() => {
    db = new Db(join(mkdtempSync(join(tmpdir(), 'ks-db-')), 'test.db'))
    turns = []
    released = []
    settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
    db.saveAgent(agent('a1', 'lia'))
    db.saveAgent(agent('a2', 'theo'))
    db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
    db.createConversation({ id: 'c1', kind: 'channel', name: 'engenharia', members: ['a1', 'a2'] })
    db.setProactive('c1', false) // the turns here are the agents' own: no one called in on their own
  })

  // An engine like Claude Code: it keeps sessions, compacts one when asked to, and takes back after
  // a restart the sessions it still knows. Every reply ends at `context` tokens.
  // `between`: how a compaction right after a reply goes (by default it works and leaves 9k).
  const compacted: string[] = []
  const compacting = (opts: { context: number; known?: Set<string>; between?: () => Promise<{ before?: number; after?: number } | undefined> }): Engine => {
    const base = fakeEngine('claude', { delayMs: 1, sessions: true, released })
    return {
      ...base,
      compacts: true,
      compact: async (id) => {
        compacted.push(id)
        return opts.between ? opts.between() : { before: 160_000, after: 9_000 }
      },
      saved: (id) => ({ file: `${id}.jsonl` }),
      restore: (id, state) => !!opts.known?.has(id) && (state as { file?: string } | undefined)?.file === `${id}.jsonl`,
      async *run(t) {
        turns.push(t)
        if (t.session?.compact) yield { type: 'compacted', before: 70_000, after: 9_000 }
        for await (const ev of base.run(t)) yield ev.type === 'done' ? { ...ev, context: opts.context } : ev
      }
    }
  }
  const runnerWith = (claude: Engine): Runner => {
    const engines: Record<EngineId, Engine> = { claude, codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    return new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ks-work-')) })
  }

  it('has a session grown too big compacted right after its reply, and the next one goes on from it', async () => {
    compacted.length = 0
    const r = runnerWith(compacting({ context: SESSION_COMPACT_AT + 1 }))
    await r.send('d1', 'oi')
    await r.idle() // the compaction too
    expect(compacted).toEqual([turns[0]!.session!.id])
    await r.send('d1', 'e agora?')
    await r.idle()
    expect(turns[1]!.session).toEqual({ id: turns[0]!.session!.id, resume: true, keep: true })
    expect(turns[1]!.blocks).toHaveLength(1)
  })

  it('does not compact a session under the mark, and starts over past the old one only where its engine cannot compact', async () => {
    compacted.length = 0
    const r = runnerWith(compacting({ context: SESSION_MAX_CONTEXT + 1 }))
    await r.send('d1', 'oi')
    await r.idle()
    await r.send('d1', 'e agora?')
    await r.idle()
    expect(compacted).toEqual([])
    expect(turns[1]!.session).toEqual({ id: turns[0]!.session!.id, resume: true, keep: true })
  })

  it('compacts at the start of the next reply when it could not right after, and the reply says so', async () => {
    compacted.length = 0
    const r = runnerWith(compacting({ context: SESSION_COMPACT_AT + 1, between: async () => undefined }))
    await r.send('d1', 'oi')
    await r.idle()
    await r.send('d1', 'e agora?')
    await r.idle()
    expect(compacted).toHaveLength(2) // after each reply; the first one failed
    expect(turns[1]!.session).toEqual({ id: turns[0]!.session!.id, resume: true, keep: true, compact: true })
    expect(turns[1]!.blocks).toHaveLength(1) // only the new message: the session holds the rest
    expect(agentMessages()[1]!.run!.steps.find((s) => s.label === 'Resumiu a conversa pra caber')).toMatchObject({ detail: '70 mil → 9 mil tokens', status: 'done' })
    expect(agentMessages()[0]!.run!.steps.some((s) => s.label === 'Resumiu a conversa pra caber')).toBe(false)
  })

  it('goes on with its sessions after the app starts again, and starts over with one its engine lost', async () => {
    const known = new Set<string>()
    const before = runnerWith(compacting({ context: 1_000, known }))
    await before.send('d1', 'oi')
    await before.idle()
    const id = turns[0]!.session!.id
    known.add(id)

    const after = runnerWith(compacting({ context: 1_000, known })) // the same database: the app started again
    await after.send('d1', 'voltei')
    await after.idle()
    expect(turns[1]!.session).toEqual({ id, resume: true, keep: true })
    expect(turns[1]!.blocks).toHaveLength(1)
    expect(turns[1]!.blocks![0]).toMatch(/voltei$/)

    known.clear() // its file went
    const again = runnerWith(compacting({ context: 1_000, known }))
    await again.send('d1', 'de novo')
    await again.idle()
    expect(turns[2]!.session).toMatchObject({ resume: false })
    expect(turns[2]!.session!.id).not.toBe(id)
    expect(turns[2]!.blocks!.some((b) => b.includes('voltei'))).toBe(true) // the whole conversation again
  })

  it('sends the whole conversation once, then only the new message', async () => {
    const r = runner()
    await r.send('d1', 'oi')
    await r.idle()
    await r.send('d1', 'e o job de ontem?')
    await r.idle()

    const [first, second] = turns
    expect(first!.session).toMatchObject({ resume: false, keep: true })
    expect(first!.blocks!.some((b) => b.includes('oi'))).toBe(true)
    expect(second!.session).toEqual({ id: first!.session!.id, resume: true, keep: true })
    expect(second!.blocks).toHaveLength(1)
    expect(second!.blocks![0]).toMatch(/^\[Edu · .*\]\ne o job de ontem\?$/)
    expect(second!.prompt).not.toContain('Resposta de teste') // its own reply is in the session already
    expect(agentMessages().map((m) => m.run?.status)).toEqual(['done', 'done'])
  })

  it('an isolated event neither resumes nor displaces the person’s kept session', async () => {
    const r = runner()
    await r.send('d1', 'PRIVATE-HISTORY')
    await r.idle()
    const routine = { id: 'hook', name: 'Builds', agentId: 'a1', conversationId: 'd1', prompt: 'Confira o build.', schedule: { days: [], time: '' }, enabled: true, createdAt: 1, trigger: { kind: 'webhook' as const, token: 'token', includeHistory: false } }
    db.saveRoutine(routine)
    await r.runRoutine(routine, { scheduledAt: Date.now(), late: false, event: { source: 'GitHub', title: 'Build', body: 'EVENT-BODY' } })
    expect(turns[1]!.session).toBeUndefined()
    expect(turns[1]!.prompt).toContain('EVENT-BODY')
    expect(turns[1]!.prompt).not.toContain('PRIVATE-HISTORY')
    await r.send('d1', 'Voltei')
    await r.idle()
    expect(turns[2]!.session).toMatchObject({ id: turns[0]!.session!.id, resume: true })
    expect(released).toEqual([])
  })

  it('keeps one session per thread', async () => {
    db.createConversation({ id: 'c2', kind: 'channel', name: 'dados', members: ['a1'], threads: true })
    const r = runner()
    await r.send('c2', 'primeira')
    await r.idle()
    await r.send('c2', 'segunda')
    await r.idle()
    expect(turns[1]!.session!.resume).toBe(false)
    expect(turns[1]!.session!.id).not.toBe(turns[0]!.session!.id)
    const thread = agentMessages()[0]!.threadId!
    await r.send('c2', 'na thread', [], thread)
    await r.idle()
    expect(turns[2]!.session).toMatchObject({ id: turns[0]!.session!.id, resume: true })
  })

  it('starts over, letting the old one go, when the agent’s instructions change', async () => {
    const r = runner()
    await r.send('d1', 'oi')
    await r.idle()
    db.saveAgent(agent('a1', 'lia', { instructions: 'Responda em tópicos.' }))
    await r.send('d1', 'de novo')
    await r.idle()
    expect(turns[1]!.session!.resume).toBe(false)
    expect(released).toEqual([turns[0]!.session!.id])
    expect(turns[1]!.blocks!.some((b) => b.includes('oi'))).toBe(true)
  })

  it('starts over after a message it saw was edited', async () => {
    const r = runner()
    await r.send('d1', 'oi')
    await r.idle()
    const mine = db.messages().find((m) => m.author.kind === 'person')!
    db.saveMessage({ ...mine, text: 'olá' })
    await r.send('d1', 'de novo')
    await r.idle()
    expect(turns[1]!.session!.resume).toBe(false)
    expect(released).toEqual([turns[0]!.session!.id])
  })

  // An engine that stops the turn itself when asked, as Claude Code and Codex do.
  // `late`: what it still does while it takes the stop.
  const holding = (opts: { delayMs: number; reply: () => string; late?: (t: Turn) => Promise<unknown> }): Engine => {
    const base = fakeEngine('claude', { ...opts, sessions: true, released })
    return {
      ...base,
      async *run(t) {
        turns.push(t)
        yield* base.run(t)
        if (!t.signal.aborted) return
        await opts.late?.(t)
        yield { type: 'stopped', context: 2_000 }
      }
    }
  }
  const slow = { delayMs: 30, reply: () => 'uma resposta bem longa que demora pra chegar inteira' }
  // The reply at work, with these calls on it.
  const withSteps = (r: Runner, steps: Step[]): Message => {
    const live = [...(r as unknown as { controllers: Map<string, { msg: Message }> }).controllers.values()].at(-1)!.msg
    live.run = { ...live.run!, steps }
    return live
  }

  it('goes on from a stopped reply where its engine kept the session, with only the new message', async () => {
    const r = runnerWith(holding(slow))
    await r.send('d1', 'oi')
    await new Promise((res) => setTimeout(res, 80))
    r.stop(agentMessages()[0]!.id)
    await r.idle()
    expect(agentMessages()[0]!.run?.status).toBe('stopped')
    expect(released).toEqual([])
    await r.send('d1', 'na verdade, faz de outro jeito')
    await r.idle()
    expect(turns[1]!.session).toMatchObject({ id: turns[0]!.session!.id, resume: true })
    expect(turns[1]!.prompt).toContain('faz de outro jeito')
    expect(turns[1]!.prompt).not.toContain('oi\n')
    expect(turns[1]!.prompt).not.toContain('Quando pararam você') // nothing was under way
  })

  it('tells the agent what was under way when it was stopped, since it may have happened', async () => {
    const r = runnerWith(holding(slow))
    await r.send('d1', 'manda o e-mail pro Marcos')
    await new Promise((res) => setTimeout(res, 80))
    // The last call as WhatsApp's: a step with no tool name.
    r.stop(withSteps(r, [{ id: 's0', label: 'Gmail', tool: 'search', status: 'done', ms: 5, detail: 'Marcos' }, { id: 's1', label: 'Gmail', tool: 'send_email', what: 'Enviar o e-mail', detail: 'marcos@exemplo.com', status: 'running' }, { id: 's2', label: 'WhatsApp', detail: '', status: 'running' }, { id: 's3', label: 'Pensando', status: 'running', work: 'think' }]).id)
    await r.idle()
    await r.send('d1', 'e aí?')
    await r.idle()
    expect(turns[1]!.prompt).toContain('Quando pararam você, isto estava no meio')
    expect(turns[1]!.prompt).toContain('- Enviar o e-mail: marcos@exemplo.com\n- WhatsApp\n')
    expect(turns[1]!.prompt).not.toContain('- Marcos')
    expect(turns[1]!.prompt).not.toContain('- Pensando')
    await r.send('d1', 'ok')
    await r.idle()
    expect(turns[2]!.prompt).not.toContain('Quando pararam você') // said once
  })

  it('tells it so on Continue too, and past a reply that ran beside the stopped one', async () => {
    const r = runnerWith(holding(slow))
    await r.send('d1', 'manda o e-mail pro Marcos')
    await new Promise((res) => setTimeout(res, 60))
    const first = withSteps(r, [{ id: 's0', label: 'Leu', tool: 'read_file', status: 'done', ms: 5 }, { id: 's1', label: 'Gmail', what: 'Enviar o e-mail', tool: 'send_email', status: 'running' }])
    await r.send('d1', 'e que horas são?') // beside it, with no session
    await new Promise((res) => setTimeout(res, 30))
    r.stop(first.id)
    await r.idle()
    await r.continue(first.id)
    await r.idle()
    const last = turns.at(-1)!
    expect(last.session).toMatchObject({ id: turns[0]!.session!.id, resume: true })
    expect(last.prompt).toContain('Quando pararam você, isto estava no meio')
    expect(last.prompt).toContain('- Enviar o e-mail')
  })

  it('runs nothing the harness still asks for after the stop, and leaves what the person wrote for the next reply', async () => {
    const gateway = new Gateway()
    await gateway.start()
    try {
      const late: { isError?: boolean; content: { text?: string }[] }[] = []
      const claude = holding({ ...slow, late: async (t) => late.push((await callTool(t.mcpUrl!, 'next_steps', { steps: [{ label: 'x' }] })) as (typeof late)[number]) })
      const engines = Object.fromEntries(['codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint', 'copilot', 'dsh'].map((id) => [id, fakeEngine(id as EngineId)])) as Record<EngineId, Engine>
      const r = new Runner({ db, engines: { ...engines, claude }, gateway, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ks-work-')) })
      await r.send('d1', 'oi')
      await new Promise((res) => setTimeout(res, 80))
      const id = agentMessages()[0]!.id
      await r.send('d1', 'usa o outro banco', [], undefined, undefined, { mode: 'steer', steerTo: id })
      r.stop(id)
      await r.idle()
      expect(late[0]?.isError).toBe(true)
      expect(late[0]?.content.map((c) => c.text).join('\n')).toBe('Esta resposta foi parada: nada mais roda nela.')
      expect(db.message(id)!.run!.steps.find((s) => s.kind === 'steer')).toMatchObject({ status: 'error' }) // not read, and it says so
    } finally {
      await gateway.stop()
    }
  })

  it('lets a stopped reply’s session go where the engine did not keep it, and the next one starts over', async () => {
    const r = runner({ delayMs: 30, reply: () => 'uma resposta bem longa que demora pra chegar inteira' })
    await r.send('d1', 'oi')
    await new Promise((res) => setTimeout(res, 80))
    r.stop(agentMessages()[0]!.id)
    await r.idle()
    expect(released).toEqual([turns[0]!.session!.id])
    await r.send('d1', 'de novo')
    await r.idle()
    expect(turns[1]!.session!.resume).toBe(false)
    expect(turns[1]!.session!.id).not.toBe(turns[0]!.session!.id)
  })

  it('goes without a session while another agent is still writing what it would see', async () => {
    const r = runner()
    const half: Message = { id: 'm-theo', conversationId: 'c1', author: { kind: 'agent', id: 'a2' }, text: 'Estou olhando a tab', at: Date.now() - 1000, run: { status: 'working', depth: 1, steps: [] } }
    db.saveMessage(half)
    await r.send('c1', '@lia oi')
    await r.idle()
    expect(turns[0]!.session).toBeUndefined()
    // Once it's done, the next reply starts a session with all of it.
    db.saveMessage({ ...half, text: 'Estou olhando a tabela de vendas.', run: { status: 'done', depth: 1, steps: [] } })
    await r.send('c1', '@lia e agora?')
    await r.idle()
    expect(turns[1]!.session?.resume).toBe(false)
    expect(turns[1]!.blocks!.some((b) => b.includes('tabela de vendas'))).toBe(true)
  })

  it('lets the session go when its conversation is deleted or its agent archived', async () => {
    const r = runner()
    await r.send('d1', 'oi')
    await r.idle()
    r.forgetSessions({ conversationId: 'c1' })
    expect(released).toEqual([])
    r.forgetSessions({ agentId: 'a1' })
    expect(released).toEqual([turns[0]!.session!.id])
    await r.send('d1', 'de novo')
    await r.idle()
    expect(turns[1]!.session).toMatchObject({ resume: false })
  })

  it('finishes the reply when letting a session go fails', async () => {
    const claude = recorded(fakeEngine('claude', { delayMs: 1, sessions: true, released }))
    const failing: Engine = { ...claude, release: () => { throw new Error('EBUSY: resource busy or locked') } }
    const engines: Record<EngineId, Engine> = { claude: failing, codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    const r = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ks-work-')) })
    await r.send('d1', 'oi')
    await r.idle()
    db.saveAgent({ ...db.agent('a1')!, instructions: 'outra coisa' }) // the next reply starts over, letting the first go
    await r.send('d1', 'de novo')
    await r.idle()
    expect(agentMessages().map((m) => m.run?.status)).toEqual(['done', 'done'])
    await r.send('d1', 'e agora?')
    await r.idle()
    expect(turns[2]!.session).toMatchObject({ resume: true }) // the key isn't stuck busy
  })

  it('gives an engine that takes no sessions the whole conversation every time', async () => {
    const r = runner({ sessions: false })
    await r.send('d1', 'oi')
    await r.idle()
    await r.send('d1', 'de novo')
    await r.idle()
    expect(turns.map((t) => t.session)).toEqual([undefined, undefined])
    expect(turns[1]!.blocks!.some((b) => b.includes('oi'))).toBe(true)
  })
})

// ---------- the gateway's URL for a kept session ----------

describe('a kept session’s gateway URL', () => {
  let gateway: Gateway
  beforeEach(async () => {
    gateway = new Gateway()
    await gateway.start()
  })
  afterEach(() => gateway.stop())

  const tool: ToolDef = { name: 'ask_user', description: 'x', inputSchema: { type: 'object', properties: {} } }
  async function connect(url: string): Promise<Client> {
    const client = new Client({ name: 'test', version: '0.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(url)))
    return client
  }

  it('stays the same across turns, refuses calls between them, and goes on release', async () => {
    const token = 'ab'.repeat(24)
    const a = gateway.open({ tools: [tool], call: async () => textResult('turn 1') }, token)
    a.close()
    const b = gateway.open({ tools: [tool], call: async () => textResult('turn 2') }, token)
    expect(b.url).toBe(a.url)
    const client = await connect(b.url)
    expect(await client.callTool({ name: 'ask_user', arguments: {} })).toMatchObject({ content: [{ text: 'turn 2' }] })
    b.close()
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['ask_user'])
    expect(await client.callTool({ name: 'ask_user', arguments: {} })).toMatchObject({ isError: true })
    await client.close()
    gateway.release(token)
    expect((await fetch(b.url, { method: 'POST' })).status).toBe(404)
  })

  it('rejects non-POST requests on /mcp/:token with 405 Allow: POST while keeping plain GET routes working', async () => {
    gateway.route('/oauth/callback', async () => 'ok')
    const plain = await fetch(gateway.url('/oauth/callback'))
    expect(plain.status).toBe(200)
    expect(await plain.text()).toContain('ok')

    const opened = gateway.open({ tools: [tool], call: async () => textResult('hi') })
    const getRes = await fetch(opened.url, { method: 'GET', headers: { accept: 'text/event-stream' } })
    expect(getRes.status).toBe(405)
    expect(getRes.headers.get('allow')).toBe('POST')
    const delRes = await fetch(opened.url, { method: 'DELETE' })
    expect(delRes.status).toBe(405)
    expect(delRes.headers.get('allow')).toBe('POST')

    const client = await connect(opened.url)
    expect(await client.callTool({ name: 'ask_user', arguments: {} })).toMatchObject({ content: [{ text: 'hi' }] })
    await client.close()
    opened.close()
  })
})

// ---------- Claude Code's flags, input and output for a session ----------

describe('Claude Code with a session', () => {
  const base = { model: 'haiku', effort: 'low' as const, system: 'x' }

  it('starts it with its id, or resumes it, and saves it', () => {
    const start = claudeArgs({ ...base, session: { id: 's1', resume: false } })
    expect(start).toEqual(expect.arrayContaining(['--session-id', 's1', '--input-format', 'stream-json']))
    expect(start).not.toContain('--no-session-persistence')
    expect(claudeArgs({ ...base, session: { id: 's1', resume: true } })).toEqual(expect.arrayContaining(['--resume', 's1']))
    expect(claudeArgs(base)).toContain('--no-session-persistence')
  })

  it('always writes a JSON message, one line per turn', () => {
    const line = claudeInput({ prompt: 'oi', session: { id: 's1', resume: true } })
    expect(line.endsWith('\n')).toBe(true)
    expect(JSON.parse(line)).toEqual({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'oi' }] } })
  })

  it('reports how big the context was at the end of the turn', () => {
    const p = claudeParser()
    p.line(JSON.stringify({ type: 'stream_event', event: { type: 'message_start', message: { usage: { input_tokens: 3, cache_read_input_tokens: 20_000, cache_creation_input_tokens: 500 } } } }))
    p.line(JSON.stringify({ type: 'stream_event', event: { type: 'message_delta', usage: { output_tokens: 40 } } }))
    const [done] = p.line(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: {} }))
    expect(done).toMatchObject({ type: 'done', context: 20_543 })
  })

  it("takes a reply's cost past its process's earlier total, and a total it can't trust as it came", () => {
    const process = { spent: 0 }
    const cost = (total?: number): number | undefined => {
      const [done] = claudeParser(process).line(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: {}, ...(total === undefined ? {} : { total_cost_usd: total }) }))
      return done?.type === 'done' ? done.usage?.apiCostUsd : undefined
    }
    expect(cost(0.25)).toBe(0.25)
    expect(cost(0.75)).toBe(0.5)
    expect(cost()).toBeUndefined() // no total: no cost, and the earlier total stays
    expect(cost(1)).toBe(0.25)
    expect(cost(0.125)).toBe(0.125) // lower than before: as Claude Code reported it
    expect(cost(0.5)).toBe(0.375)
  })

  it('keeps its file under the config folder, by working folder', () => {
    expect(claudeProjectDir('/cfg', 'E:\\tucano-tmp\\probe-agent')).toBe(join('/cfg', 'projects', 'E--tucano-tmp-probe-agent'))
  })

  it('names a long working folder as Claude Code does: cut at 200, then a hash of the whole path', () => {
    // A real folder Claude Code made, for an agent of a second workspace under a long data folder.
    const cwd = '/private/tmp/claude-501/-Users-eduardo-dev-agent-desk/a8f0d917-0489-4ee3-b90e-3ab79f9c8560/scratchpad/ws-leak-ySAaAW/workspaces/01a1ade8-40cc-79b7-bd30-8b0854d380d3/agents/9f3ef99c-7f51-4ea2-a06d-8cfbc28ee75c'
    expect(claudeProjectDir('/cfg', cwd)).toBe(join('/cfg', 'projects', '-private-tmp-claude-501--Users-eduardo-dev-agent-desk-a8f0d917-0489-4ee3-b90e-3ab79f9c8560-scratchpad-ws-leak-ySAaAW-workspaces-01a1ade8-40cc-79b7-bd30-8b0854d380d3-agents-9f3ef99c-7f51-4ea2-a06d-8cfb-nrss68'))
  })
})

// ---------- a process kept open between turns (a stand-in for Claude Code) ----------

describe('a Claude Code process kept open', () => {
  let dir: string
  let bin: string
  let cfg: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ks-cli-'))
    cfg = join(dir, 'config')
    mkdirSync(cfg)
    const script = join(dir, 'fake-claude.mjs')
    copyFileSync(join(__dirname, 'fixtures', 'fake-claude.mjs'), script)
    if (isWin) {
      bin = join(dir, 'claude.cmd')
      writeFileSync(bin, '@"%~dp0\\fake-claude.mjs" %*\r\n')
    } else {
      bin = join(dir, 'claude')
      writeFileSync(bin, `#!/usr/bin/env node\n${readFileSync(script, 'utf8')}`)
      chmodSync(bin, 0o755)
    }
  })

  const collect = async (events: AsyncIterable<EngineEvent>): Promise<EngineEvent[]> => {
    const out: EngineEvent[] = []
    for await (const e of events) out.push(e)
    return out
  }
  const textOf = (events: EngineEvent[]): string => events.flatMap((e) => (e.type === 'done' ? [e.text] : [])).join('')
  // Claude Code's result reports total_cost_usd for the whole process so far, while its usage is the
  // turn's own: a reply in a kept process costs that total less what the process had cost before.
  const costs = (events: EngineEvent[]): (number | undefined)[] => events.flatMap((e) => (e.type === 'done' ? [e.usage?.apiCostUsd] : []))

  it('answers one turn after another in the same process, until a stop kills it', async () => {
    const cli = new LiveCli({ bin: isWin ? process.execPath : bin, args: isWin ? [join(dir, 'fake-claude.mjs')] : [], cwd: dir })
    const line = (t: string) => claudeInput({ prompt: t, session: { id: 's', resume: false } })
    const one = textOf(await collect(cli.turn(line('oi'), claudeParser(), new AbortController().signal)))
    const two = textOf(await collect(cli.turn(line('de novo'), claudeParser(), new AbortController().signal)))
    expect(one).toMatch(/turn=1/)
    expect(two).toMatch(/turn=2/)
    expect(one.split(' ')[0]).toBe(two.split(' ')[0]) // the same pid
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 200)
    const cut = await collect(cli.turn(line('demore'), claudeParser(), stop.signal))
    expect(cut.some((e) => e.type === 'done')).toBe(false)
    // taskkill on Windows takes its time, more so with the whole suite running
    for (let i = 0; i < 100 && cli.alive; i++) await new Promise((r) => setTimeout(r, 100))
    expect(cli.alive).toBe(false)
  }, 30_000)

  it('stops a turn that takes an interrupt without ending the process, and kills one that does not answer it', async () => {
    const cli = new LiveCli({ bin: isWin ? process.execPath : bin, args: isWin ? [join(dir, 'fake-claude.mjs')] : [], cwd: dir })
    const line = (t: string) => claudeInput({ prompt: t, session: { id: 's', resume: false } })
    const first = textOf(await collect(cli.turn(line('oi'), claudeParser(), new AbortController().signal)))
    const cut = async (t: string): Promise<EngineEvent[]> => {
      const stop = new AbortController()
      setTimeout(() => stop.abort(), 200)
      return collect(cli.turn(line(t), claudeParser(), stop.signal, { interrupt: true }))
    }
    const t0 = Date.now()
    expect((await cut('demore')).at(-1)).toEqual({ type: 'stopped', context: 10 })
    expect(Date.now() - t0).toBeLessThan(2_500)
    const next = textOf(await collect(cli.turn(line('de novo'), claudeParser(), new AbortController().signal)))
    expect(next.split(' ')[0]).toBe(first.split(' ')[0]) // the same process
    expect(next).toMatch(/turn=3/)
    expect((await cut('trave')).some((e) => e.type === 'stopped' || e.type === 'done' || e.type === 'error')).toBe(false)
    for (let i = 0; i < 100 && cli.alive; i++) await new Promise((r) => setTimeout(r, 100))
    expect(cli.alive).toBe(false)
  }, 30_000)

  it('goes on in the same process after a stop, and counts what the stopped turn cost apart', async () => {
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const turn = (prompt: string, resume: boolean, signal = new AbortController().signal): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt, cwd: dir, account: cfg, signal, session: { id: 's1', resume, keep: true } })
    const first = textOf(await collect(engine.run(turn('oi', false))))
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 200)
    expect((await collect(engine.run(turn('demore', true, stop.signal)))).at(-1)).toMatchObject({ type: 'stopped' })
    const next = await collect(engine.run(turn('segue', true)))
    expect(textOf(next).split(' ')[0]).toBe(first.split(' ')[0])
    expect(textOf(next)).toMatch(/turn=3/)
    expect(costs(next)[0]).toBeCloseTo(0.03, 10) // the process reported 0.06: the stopped turn's 0.02 isn't this one's
    engine.dispose!()
  }, 30_000)

  it('writes the next turn of a session to the process still open, and keeps only a few waiting', async () => {
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const turn = (id: string, resume: boolean, prompt = 'oi'): Turn => ({ ...{ model: 'haiku', effort: 'low', system: 'x', prompt, cwd: dir, account: cfg }, signal: new AbortController().signal, session: { id, resume, keep: true } })
    const first = textOf(await collect(engine.run(turn('s1', false))))
    const second = textOf(await collect(engine.run(turn('s1', true))))
    expect(second.split(' ')[0]).toBe(first.split(' ')[0])
    expect(second).toMatch(/turn=2 resume=false/)

    // Past the cap, the one waiting longest closes: its next turn resumes it in a new process.
    for (let i = 2; i <= MAX_IDLE + 1; i++) await collect(engine.run(turn(`s${i}`, false)))
    const again = textOf(await collect(engine.run(turn('s1', true))))
    expect(again.split(' ')[0]).not.toBe(first.split(' ')[0])
    expect(again).toMatch(/turn=1 resume=true/)

    // Let go: its process and its file.
    const file = join(claudeProjectDir(cfg, dir), 's1.jsonl')
    mkdirSync(claudeProjectDir(cfg, dir), { recursive: true })
    writeFileSync(file, '{}\n')
    mkdirSync(join(claudeProjectDir(cfg, dir), 's1', 'tool-results'), { recursive: true })
    engine.release!('s1')
    await engine.settle!() // once its process is gone
    expect(existsSync(file)).toBe(false)
    expect(existsSync(join(claudeProjectDir(cfg, dir), 's1'))).toBe(false)
    engine.dispose!()
  }, 30_000)

  it('compacts a session that grew too big with /compact before the turn, in the same process', async () => {
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const turn = (resume: boolean, compact = false): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt: 'oi', cwd: dir, account: cfg, signal: new AbortController().signal, session: { id: 's1', resume, keep: true, ...(compact ? { compact: true } : {}) } })
    const first = textOf(await collect(engine.run(turn(false))))
    const events = await collect(engine.run(turn(true, true)))
    expect(events.filter((e) => e.type === 'compacted')).toEqual([{ type: 'compacted', before: 70000, after: 9000 }])
    expect(events.filter((e) => e.type === 'done')).toHaveLength(1) // the compaction's own empty result stays inside
    const second = textOf(events)
    expect(second.split(' ')[0]).toBe(first.split(' ')[0]) // the same process
    expect(second).toMatch(/turn=2/)
    engine.dispose!()
  }, 30_000)

  it('compacts a kept session between turns in the process left open, which takes the next turn', async () => {
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const turn = (resume: boolean): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt: 'oi', cwd: dir, account: cfg, signal: new AbortController().signal, session: { id: 's1', resume, keep: true } })
    expect(await engine.compact!('s1')).toBeUndefined() // no turn yet: nothing to compact
    const first = textOf(await collect(engine.run(turn(false))))
    expect(await engine.compact!('s1')).toEqual({ before: 70000, after: 9000 })
    const second = textOf(await collect(engine.run(turn(true))))
    expect(second.split(' ')[0]).toBe(first.split(' ')[0]) // the same process
    expect(second).toMatch(/turn=2/)
    engine.dispose!()
  }, 30_000)

  it('keeps the session as it was when the stop comes while it compacts, or before the turn goes', async () => {
    process.env['FAKE_COMPACT_MS'] = '5000'
    try {
      const engine = claudeEngine(() => bin, async () => ({ env: {} }))
      const turn = (prompt: string, resume: boolean, signal = new AbortController().signal, compact = false): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt, cwd: dir, account: cfg, signal, session: { id: 's1', resume, keep: true, ...(compact ? { compact: true } : {}) } })
      const first = textOf(await collect(engine.run(turn('oi', false))))
      const stop = new AbortController()
      setTimeout(() => stop.abort(), 200)
      expect(await collect(engine.run(turn('nunca vai', true, stop.signal, true)))).toEqual([{ type: 'stopped', unread: true }])
      expect(await collect(engine.run(turn('nem esta', true, stop.signal)))).toEqual([{ type: 'stopped', unread: true }])
      const next = textOf(await collect(engine.run(turn('segue', true))))
      expect(next.split(' ')[0]).toBe(first.split(' ')[0]) // the same process
      expect(next).toMatch(/turn=2/) // neither got to it
      engine.dispose!()
    } finally {
      delete process.env['FAKE_COMPACT_MS']
    }
  }, 30_000)

  it('counts the cost of each reply in a kept process, not what the process cost since it opened', async () => {
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const turn = (resume: boolean): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt: 'oi', cwd: dir, account: cfg, signal: new AbortController().signal, session: { id: 's1', resume, keep: true } })
    const first = await collect(engine.run(turn(false)))
    const second = await collect(engine.run(turn(true)))
    expect(textOf(second).split(' ')[0]).toBe(textOf(first).split(' ')[0]) // the same process
    expect(costs(first)[0]).toBeCloseTo(0.01, 10)
    expect(costs(second)[0]).toBeCloseTo(0.02, 10) // the process reported 0.03: both replies
    engine.dispose!()
  }, 30_000)

  it('counts a kept session resumed in a new process from the total the last one left', async () => {
    // Claude Code 2.1.321, measured: a process started with --resume reports in its first total
    // what the session cost before too, also after the last one was killed.
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const turn = (resume: boolean, keep: boolean): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt: 'oi', cwd: dir, account: cfg, signal: new AbortController().signal, session: { id: 's1', resume, keep } })
    expect(costs(await collect(engine.run(turn(false, false))))[0]).toBeCloseTo(0.01, 10) // its process closes
    const resumed = await collect(engine.run(turn(true, true)))
    expect(textOf(resumed)).toMatch(/turn=1 resume=true/)
    expect(costs(resumed)[0]).toBeCloseTo(0.01, 10) // the new process reported 0.02: both replies
    expect(costs(await collect(engine.run(turn(false, true))))[0]).toBeCloseTo(0.01, 10) // the same id started anew: from zero
    engine.dispose!()
  }, 30_000)

  it('counts a kept session resumed after a restart from the total saved with it', async () => {
    const id = '9b2f6c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d'
    const turn = (resume: boolean): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt: 'oi', cwd: dir, account: cfg, signal: new AbortController().signal, session: { id, resume, keep: true } })
    const before = claudeEngine(() => bin, async () => ({ env: {} }))
    await collect(before.run(turn(false)))
    await collect(before.run(turn(true)))
    const state = JSON.parse(JSON.stringify(before.saved!(id))) // as the store keeps it
    expect(state.spent).toBeCloseTo(0.03, 10)
    before.dispose!()
    mkdirSync(claudeProjectDir(cfg, dir), { recursive: true })
    writeFileSync(state.file, '{}\n')
    const after = claudeEngine(() => bin, async () => ({ env: {} }))
    expect(after.restore!(id, state)).toBe(true)
    const resumed = await collect(after.run(turn(true)))
    expect(textOf(resumed)).toMatch(/turn=1 resume=true/)
    expect(costs(resumed)[0]).toBeCloseTo(0.01, 10) // the new process reported 0.04
    after.dispose!()
  }, 30_000)

  it('keeps the cost of a reply with no session, one process each, as Claude Code reports it', async () => {
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const turn = (): Turn => ({ model: 'haiku', effort: 'low', system: 'x', prompt: 'oi', cwd: dir, account: cfg, signal: new AbortController().signal })
    const first = await collect(engine.run(turn()))
    const second = await collect(engine.run(turn()))
    expect(textOf(second).split(' ')[0]).not.toBe(textOf(first).split(' ')[0]) // a process each
    expect(costs(first)[0]).toBeCloseTo(0.01, 10)
    expect(costs(second)[0]).toBeCloseTo(0.01, 10)
    engine.dispose!()
  }, 30_000)

  it('takes a session back after a restart only while its file is there, and its clean leaves that file', async () => {
    const work = join(dir, 'agents')
    const cwd = join(work, 'a1')
    mkdirSync(cwd, { recursive: true })
    const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7'
    const before = claudeEngine(() => bin, async () => ({ env: {} }))
    await collect(before.run({ model: 'haiku', effort: 'low', system: 'x', prompt: 'oi', cwd, account: cfg, signal: new AbortController().signal, session: { id, resume: false, keep: true } }))
    const state = before.saved!(id)
    const file = join(claudeProjectDir(cfg, cwd), `${id}.jsonl`)
    expect(state).toEqual({ file, spent: 0.01 })
    before.dispose!()

    const after = claudeEngine(() => bin, async () => ({ env: {} }))
    expect(after.restore!(id, state)).toBe(false) // the stand-in writes no file
    mkdirSync(claudeProjectDir(cfg, cwd), { recursive: true })
    writeFileSync(file, '{}\n')
    const other = join(claudeProjectDir(cfg, cwd), '0f8fad5b-d9cb-469f-a165-70867728950e.jsonl')
    writeFileSync(other, '{}\n')
    expect(after.restore!(id, state)).toBe(true)
    expect(after.restore!('not-a-session', { file })).toBe(false)
    after.clean!(work, [cfg])
    expect(existsSync(file)).toBe(true)
    expect(existsSync(other)).toBe(false)
    const resumed = textOf(await collect(after.run({ model: 'haiku', effort: 'low', system: 'x', prompt: 'voltei', cwd, account: cfg, signal: new AbortController().signal, session: { id, resume: true, keep: true } })))
    expect(resumed).toMatch(/resume=true/)
    after.dispose!()
  }, 30_000)

  it('cleans what an earlier run left in the agents’ own folders only, the accounts’ too', () => {
    const engine = claudeEngine(() => bin, async () => ({ env: {} }))
    const work = join(dir, 'agents')
    mkdirSync(join(work, 'a1'), { recursive: true })
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    const left = join(claudeProjectDir(cfg, join(work, 'a1')), `${id}.jsonl`)
    const beside = join(claudeProjectDir(cfg, join(work, 'a1')), id)
    const neighbour = join(claudeProjectDir(cfg, join(dir, 'agents-backup', 'x')), `${id}.jsonl`)
    for (const f of [left, neighbour]) {
      mkdirSync(join(f, '..'), { recursive: true })
      writeFileSync(f, '{}\n')
    }
    mkdirSync(beside)
    engine.clean!(work, [cfg])
    expect(existsSync(left)).toBe(false)
    expect(existsSync(beside)).toBe(false)
    expect(existsSync(neighbour)).toBe(true)
  })
})
