// What the app itself puts in front of the model on every call, measured from a real run: the
// system prompt, the live context (the first block of the conversation) and the app's own tools
// as the gateway lists them. Each has a ceiling in test/context-budget.json, per language and per
// kind of agent. A change that makes one bigger fails here until the ceiling is raised in the
// same pull request, so the growth is a decision someone sees in review and not a drift. A change
// that makes one clearly smaller fails too, until the ceiling comes down with it, so the saving
// stays saved.
//
// To write the numbers a change gives: TUCANO_CONTEXT_BUDGET=update npx vitest run test/context-budget.test.ts
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterAll, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Agent, EngineId, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { Docs } from '../src/core/docs'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Memories } from '../src/core/memory'
import { Routines } from '../src/core/routines'
import { Runner } from '../src/core/runs'
import { Skills } from '../src/core/skills'
import { Wiki } from '../src/core/wiki'

const FILE = join(__dirname, 'context-budget.json')
const UPDATE = process.env['TUCANO_CONTEXT_BUDGET'] === 'update'
// How far under its ceiling a part may fall before the ceiling has to come down: small enough that a
// real saving is locked in, big enough that a reworded sentence doesn't need a new number.
const SLACK = 0.02

const PARTS = ['system', 'live', 'tools'] as const
type Part = (typeof PARTS)[number]
type Sizes = Record<Part, number>
const PROFILES = ['agent in a DM', 'agent in a channel', 'Tuca'] as const
type Profile = (typeof PROFILES)[number]
// Measured in the two languages the app has had from the start.
type Lang = 'pt' | 'en'
type Budget = Record<Lang, Record<Profile, Sizes>>

const ENGINES: EngineId[] = ['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint']
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })

interface Seen {
  turn: Turn
  tools: { name: string; description?: string; inputSchema: unknown }[]
}

// A workspace with what an ordinary one has switched on (memory, routines, skills, Documentos, a
// wiki page, a teammate) and the agent's reply to one short message in each place.
async function measure(lang: Lang): Promise<Record<Profile, Sizes>> {
  setLang(lang)
  const root = mkdtempSync(join(tmpdir(), 'tucano-context-budget-'))
  const db = new Db(join(root, 'core.db'))
  const gateway = new Gateway()
  await gateway.start()
  const docs = new Docs({ dir: join(root, 'documents'), indexPath: join(root, 'docs.db'), artifactsDir: join(root, 'artifacts'), agents: () => db.agents(), people: () => db.people(), artifact: (id) => db.artifact(id), canSeeArtifact: () => true, emit: () => {} })
  const wiki = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
  try {
    docs.init()
    await docs.loaded
    wiki.init(false)
    wiki.save({ title: 'Acme', kind: 'Client', body: 'Acme buys the yearly plan.', by: 'me', byName: 'Ana' })
    db.saveAgent(agent('lia'))
    db.saveAgent(agent('rex'))
    db.saveAgent(agent('tuca', { kind: 'tuca' }))
    db.createConversation({ id: 'dm', kind: 'dm', name: 'lia', members: ['lia'] })
    db.createConversation({ id: 'eng', kind: 'channel', name: 'engenharia', members: ['lia', 'rex'] })
    db.createConversation({ id: 'dm-tuca', kind: 'dm', name: 'tuca', members: ['tuca'] })
    const settings = { workspaceName: 'Ana', context: '', engines: Object.fromEntries(ENGINES.map((id) => [id, { installed: true, loggedIn: true }])), routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3 } as unknown as Settings

    const seen: Seen[] = []
    const probe: Engine = {
      id: 'claude',
      sessions: true, // as Claude Code and Codex: some tools are there from the first reply for it
      async *run(turn: Turn) {
        if (turn.mcpUrl) {
          const client = new Client({ name: 'context-budget', version: '0.0.0' })
          await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
          try {
            seen.push({ turn, tools: (await client.listTools()).tools })
          } finally {
            await client.close()
          }
        }
        yield { type: 'done', text: 'ok', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
      }
    }
    const engines = Object.fromEntries(ENGINES.map((id) => [id, id === 'claude' ? probe : fakeEngine(id)])) as Record<EngineId, Engine>
    const memory = new Memories({ db, engines, settings: async () => settings, emit: () => {}, workDir: join(root, 'work') })
    const routines = new Routines({ db, runner: { runRoutine: async () => undefined }, emit: () => {} })
    const skills = new Skills({ db, emit: () => {} })
    const runner = new Runner({ db, gateway, engines, settings: async () => settings, emit: () => {}, workDir: join(root, 'work'), dataDir: root, memory, routines, skills, docs, wiki })

    const sizes = {} as Record<Profile, Sizes>
    for (const [profile, conversation, text] of [['agent in a DM', 'dm', 'oi'], ['agent in a channel', 'eng', '@lia oi'], ['Tuca', 'dm-tuca', 'oi']] as const) {
      const before = seen.length
      await runner.send(conversation, text, [], undefined, db.owner().id)
      await runner.idle()
      const reply = seen.slice(before)
      expect(reply, `${profile}: one reply with the gateway`).toHaveLength(1)
      const { turn, tools } = reply[0]!
      const blocks = turn.blocks ?? []
      // The live context is the first block when there is one; the conversation's own blocks follow.
      const live = blocks.length > 0 && /^# (?:Contexto de agora|Context right now)\n/.test(blocks[0]!) ? blocks[0]! : ''
      sizes[profile] = {
        system: turn.system.length,
        live: live.length,
        // What a model reads of a tool: its name, its description and its arguments' schema.
        tools: tools.reduce((n, t) => n + JSON.stringify({ name: t.name, description: t.description, inputSchema: t.inputSchema }).length, 0)
      }
    }
    return sizes
  } finally {
    await gateway.stop()
    docs.close()
    wiki.close()
    db.close()
    // Windows lets go of a closed database's files a moment later.
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

const budget = JSON.parse(readFileSync(FILE, 'utf8')) as Budget & { _?: string }
const measured: Partial<Record<Lang, Record<Profile, Sizes>>> = {}

afterAll(() => {
  setLang('pt')
  if (!UPDATE || !measured.pt || !measured.en) return
  const next = { _: budget._, pt: measured.pt, en: measured.en }
  writeFileSync(FILE, `${JSON.stringify(next, null, 2)}\n`)
})

describe('the context the app adds to every model call', () => {
  for (const lang of ['pt', 'en'] as const) {
    it(`stays within its budget (${lang})`, async () => {
      const sizes = (measured[lang] = await measure(lang))
      if (UPDATE) return
      const problems: string[] = []
      for (const profile of PROFILES) {
        for (const part of PARTS) {
          const now = sizes[profile][part]
          const ceiling = budget[lang][profile][part]
          const where = `${lang} · ${profile} · ${part}`
          if (now > ceiling) problems.push(`${where}: ${now} chars (~${Math.round(now / 4)} tokens), over its ceiling of ${ceiling}. It goes to the model on every call: if the growth is on purpose, raise the ceiling in test/context-budget.json in this change.`)
          else if (now < ceiling * (1 - SLACK)) problems.push(`${where}: ${now} chars, well under its ceiling of ${ceiling}. Lower the ceiling in test/context-budget.json so the saving stays.`)
        }
      }
      expect(problems, `\n${problems.join('\n')}\n(TUCANO_CONTEXT_BUDGET=update npx vitest run test/context-budget.test.ts writes the new numbers.)\n`).toEqual([])
    })
  }
})
