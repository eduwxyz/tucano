import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, EngineId, Message, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { ANTIGRAVITY_TOOL_OUTPUT } from '../src/core/engines/antigravity'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { pagePart } from '../src/core/web-tools'

// Antigravity CLI searches the web by itself and hands its model nothing that reads a page, so an agent on it,
// with Web on, reads one with the app's own read_web_page. The CLI also keeps a tool's answer over 10 KiB in a file
// its model can't open, so a long page goes in parts.

const ready = { installed: true, loggedIn: true }
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'antigravity:antigravity/gemini-4-neon-medium', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })

type Answer = { text: string; refused: boolean }
type Model = (it: { turn: Turn; tools: string[]; call: (name: string, args: Record<string, unknown>) => Promise<Answer> }) => Promise<void>

// A "model" on the harness named: it sees the gateway's tools and calls them, as the CLI would.
function scripted(id: EngineId, model: Model): Engine {
  return {
    id,
    async *run(turn) {
      if (turn.mcpUrl) {
        const client = new Client({ name: 'scripted', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
        try {
          const tools = (await client.listTools()).tools.map((t) => t.name)
          const call = async (name: string, args: Record<string, unknown>): Promise<Answer> => {
            try {
              const r = (await client.callTool({ name, arguments: { _stage: 'Work', ...args } })) as { content: { text?: string }[]; isError?: boolean }
              return { text: r.content.map((c) => c.text ?? '').join(''), refused: !!r.isError }
            } catch (e) {
              return { text: String(e), refused: true }
            }
          }
          await model({ turn, tools, call })
        } finally {
          await client.close()
        }
      }
      yield { type: 'text', delta: 'ok' }
      yield { type: 'done', text: 'ok', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  }
}

let db: Db
let settings: Settings
let gateway: Gateway
let fetched: string[]

beforeEach(async () => {
  db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-db-')), 'test.db'))
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: { ...ready, route: 'endpoint' } }, routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3 } as unknown as Settings
  gateway = new Gateway()
  await gateway.start()
  fetched = []
})
afterEach(() => gateway.stop())

function runner(id: EngineId, model: Model, page = (url: string): string => `# Releases\n${url}\n\nv1.2.3, de 3 de dezembro.`): Runner {
  const engines = Object.fromEntries((['claude', 'codex', 'opencode', 'pi', 'antigravity', 'cursor', 'grok', 'cline', 'hermes', 'endpoint'] as const).map((e) => [e, fakeEngine(e)])) as Record<EngineId, Engine>
  engines[id] = scripted(id, model)
  const read = async (url: string): Promise<string> => (fetched.push(url), page(url))
  return new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-work-')), gateway, web: { search: async () => [], read } })
}
const reply = (): Message => db.messages().filter((m) => m.author.kind === 'agent').at(-1)!
const dm = (a: Agent): void => {
  db.saveAgent(a)
  db.createConversation({ id: 'd1', kind: 'dm', name: a.handle, members: [a.id] })
}

describe('an agent on Antigravity, with Web on', () => {
  it("reads a page with the app's own tool, which its instructions name, and searches with the CLI's", async () => {
    dm(agent('iris', { web: true }))
    const seen: { tools: string[]; turn?: Turn; page?: Answer } = { tools: [] }
    const r = runner('antigravity', async ({ turn, tools, call }) => {
      seen.turn = turn
      seen.tools = tools
      seen.page = await call('read_web_page', { url: 'https://github.com/acme/app/releases' })
    })
    await r.send('d1', 'qual o release mais recente de github.com/acme/app?')
    await r.idle()
    expect(seen.tools).toContain('read_web_page')
    expect(seen.tools).not.toContain('search_web') // the search stays the CLI's own search_web
    expect(seen.turn?.web).toBe(true)
    // The CLI shows its model the gateway's tools by name alone, and denies the read of their descriptions.
    expect(seen.turn?.system).toMatch(/chame a ferramenta read_web_page com o endereço em "url"/)
    expect(seen.page).toEqual({ text: '# Releases\nhttps://github.com/acme/app/releases\n\nv1.2.3, de 3 de dezembro.', refused: false })
    expect(fetched).toEqual(['https://github.com/acme/app/releases'])
    expect(reply().run?.status).toBe('done')
    expect(reply().run?.steps.filter((s) => s.tool === 'read_web_page')).toMatchObject([{ label: 'Leu a página', detail: 'https://github.com/acme/app/releases', status: 'done' }])
  })

  it('has Web on unless it was turned off, like the search', async () => {
    dm(agent('iris')) // web never set
    let tools: string[] = []
    const r = runner('antigravity', async (it) => void (tools = it.tools))
    await r.send('d1', 'oi')
    await r.idle()
    expect(tools).toContain('read_web_page')
  })

  it("gets a long page in parts under what the CLI hands its model, and goes on from where each was cut", async () => {
    dm(agent('iris', { web: true }))
    const long = `# Relatório\nhttps://example.com/longo\n\n${'A ação subiu 3,5% na sessão de terça, puxada pelo câmbio. 📈\n'.repeat(600)}A palavra-chave é ARARA-AZUL-47.\n`
    const parts: string[] = []
    const r = runner(
      'antigravity',
      async ({ call }) => {
        for (let from: number | undefined = 0; from !== undefined && parts.length < 20; ) {
          const got = await call('read_web_page', { url: 'https://example.com/longo', ...(from ? { from } : {}) })
          parts.push(got.text)
          const next = /read_web_page, a mesma url e from: (\d+)\]$/.exec(got.text)
          from = next ? Number(next[1]) : undefined
        }
      },
      () => long
    )
    await r.send('d1', 'leia https://example.com/longo e diga a palavra-chave')
    await r.idle()
    expect(parts.length).toBeGreaterThan(3)
    for (const p of parts) expect(Buffer.byteLength(p, 'utf8')).toBeLessThanOrEqual(ANTIGRAVITY_TOOL_OUTPUT)
    // Without the notes, the parts are the page, with nothing lost or said twice.
    expect(parts.map((p) => p.replace(/^\[a partir do caractere \d+ de \d+\]\n/, '').replace(/\n\[a página continua: [^\]]*\]$/, '')).join('')).toBe(long)
    expect(parts.at(-1)).toContain('ARARA-AZUL-47')
    expect(fetched).toEqual(['https://example.com/longo']) // read once: the next parts come from what the reply read
    expect(reply().run?.steps.filter((s) => s.tool === 'read_web_page').map((s) => s.detail)[1]).toMatch(/^https:\/\/example\.com\/longo · de \d+$/)
  })

  it('is told when the page could not be read', async () => {
    dm(agent('iris', { web: true }))
    let got: Answer | undefined
    const r = runner(
      'antigravity',
      async ({ call }) => void (got = await call('read_web_page', { url: 'http://10.0.0.1/admin' })),
      () => {
        throw new Error('endereço da rede interna')
      }
    )
    await r.send('d1', 'leia http://10.0.0.1/admin')
    await r.idle()
    expect(got).toEqual({ text: 'Não consegui ler a página: endereço da rede interna', refused: true })
    expect(reply().run?.steps.filter((s) => s.tool === 'read_web_page')).toMatchObject([{ status: 'error' }])
  })
})

describe('reading a page, elsewhere', () => {
  it('is not for an agent on Antigravity with Web off', async () => {
    dm(agent('iris', { web: false }))
    const seen: { tools: string[]; turn?: Turn; page?: Answer } = { tools: [] }
    const r = runner('antigravity', async ({ turn, tools, call }) => {
      seen.turn = turn
      seen.tools = tools
      seen.page = await call('read_web_page', { url: 'https://github.com/acme/app/releases' })
    })
    await r.send('d1', 'leia https://github.com/acme/app/releases')
    await r.idle()
    expect(seen.tools).not.toContain('read_web_page')
    expect(seen.tools).not.toContain('search_web')
    expect(seen.turn?.web).toBe(false) // which takes the CLI's own page reads and tells it so
    expect(seen.turn?.system).not.toContain('read_web_page')
    expect(seen.page?.refused).toBe(true) // called by name all the same: refused
    expect(fetched).toEqual([])
  })

  it("stays the harness's own where it has one", async () => {
    dm(agent('iris', { web: true, modelId: 'sonnet' }))
    const seen: { tools: string[]; turn?: Turn } = { tools: [] }
    const r = runner('claude', async ({ turn, tools }) => {
      seen.turn = turn
      seen.tools = tools
    })
    await r.send('d1', 'oi')
    await r.idle()
    expect(seen.tools).toContain('ask_user')
    expect(seen.tools).not.toContain('read_web_page')
    expect(seen.turn?.system).not.toContain('read_web_page')
  })
})

describe('a page in parts', () => {
  const page = `# Título\nhttps://example.com/p\n\n${'linha de texto com acentuação e um emoji 🙂\n'.repeat(300)}`

  it('is the page as it is, with no limit and from the start', () => {
    expect(pagePart(page)).toBe(page)
    expect(pagePart('curta', 0, 9000)).toBe('curta')
  })

  it('counts bytes, not characters, and never cuts an emoji in two', () => {
    const emoji = '🙂'.repeat(5000) // 2 UTF-16 units and 4 bytes each, no line to cut at
    const part = pagePart(emoji, 0, 1000)
    expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(1000)
    const body = part.replace(/\n\[a página continua: [^\]]*\]$/, '')
    expect(body).toBe('🙂'.repeat(body.length / 2))
    expect(body.length).toBeGreaterThan(400) // most of the room is used
    expect(part).toMatch(new RegExp(`from: ${body.length}\\]$`))
  })

  it('cuts at the end of a line when one is near, and says where to go on', () => {
    const part = pagePart(page, 0, 2000)
    expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(2000)
    const [, left, next] = /\n\n\[a página continua: (\d+) caracteres a mais\. Leia com read_web_page, a mesma url e from: (\d+)\]$/.exec(part)!
    expect(page.slice(0, Number(next)).endsWith('🙂\n')).toBe(true)
    expect(Number(left)).toBe(page.length - Number(next))
    expect(pagePart(page, Number(next), 2000).startsWith(`[a partir do caractere ${next} de ${page.length}]\nlinha de texto`)).toBe(true)
  })

  it('says so past the end', () => {
    expect(pagePart(page, page.length + 10, 2000)).toBe(`[a página acaba no caractere ${page.length}: não há mais o que ler]`)
  })
})
