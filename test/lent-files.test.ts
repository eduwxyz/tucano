// A file from a computer lent to a server, shown in the server's conversation, end to end: a real node over
// real HTTP, a connector on the server, a scripted agent. What the node may read, what fits the line, what an
// older end of it sees, and how far the server trusts what it's told the file is.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, Message, Settings } from '../src/shared/types'
import type { Computers } from '../src/core/computer'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway, textResult } from '../src/core/gateway'
import { carry, honestName, imageSize, takeLentFile, type Shrinker } from '../src/core/lent-files'
import { MacComputer } from '../src/core/mac'
import { NODE_BASH, NodeLog, NodeServer, type NodeReach } from '../src/core/node-server'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { shrinkPicture, type Picture } from '../src/main/shrink'
import { NODE_FILE_MAX_BYTES, NODE_SCREENSHOT, NODE_SHOW_FILE } from '../src/shared/node-link'
import { lend, until, type Lent } from './helpers/node-link'

// A PNG's signature and header, and as many bytes after it as asked.
const png = (width = 40, height = 80, bytes = 200): Buffer => {
  const head = Buffer.alloc(33)
  head.write('\x89PNG\r\n\x1a\n', 'latin1')
  head.writeUInt32BE(13, 8)
  head.write('IHDR', 12, 'latin1')
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  return Buffer.concat([head, Buffer.alloc(bytes - head.length, 7)])
}
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0, 90, 0, 60, 3]), Buffer.alloc(40)])
const PDF = Buffer.from('%PDF-1.7\n\x00\x01', 'latin1')

const ready = { installed: true, loggedIn: true }
let dir: string // the server's data
let mine: string // the lent computer's data
let lentDir: string
let outside: string
let db: Db
let mineDb: Db
let gateway: Gateway
let connectors: ConnectorManager
let node: NodeServer
let reach: NodeReach
let mac: MacComputer
let log: NodeLog
let lent: Lent | undefined
let shots: { url: string; width: number }[]
let plan: ({ tool: string; args: Record<string, unknown> } | null)[]
let results: CallToolResult[]
let names: string[]
let settings: Settings
let secrets: { name: string; value: string }[]

const scripted = (): Engine => ({
  id: 'claude',
  async *run(turn) {
    if (turn.mcpUrl) {
      const client = new Client({ name: 'scripted', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
      names = (await client.listTools()).tools.map((t) => t.name)
      const p = plan.shift()
      if (p) results.push((await client.callTool({ name: names.find((n) => n.endsWith(p.tool)) ?? p.tool, arguments: p.args })) as CallToolResult)
      await client.close()
    }
    yield { type: 'text', delta: 'ok' }
    yield { type: 'done', text: 'ok', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
  }
})
const runner = (): Runner =>
  new Runner({
    db,
    dataDir: dir,
    engines: { claude: scripted(), codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
    settings: async () => settings,
    emit: () => {},
    workDir: join(dir, 'work'),
    gateway,
    connectors,
    computers: { call: async () => ({ result: textResult('no computer here') }) } as unknown as Computers,
    vault: { usable: () => [], pick: () => ({ keys: [], missing: [] }), open: async () => ({}), openedFor: () => secrets, mask: (_: string, t: string) => t, maskAll: (t: string) => t, warm: async () => {}, loginSites: () => [] } as never
  })

const textOf = (r: CallToolResult | undefined): string => (r?.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
const kept = (): Buffer => {
  const a = db.artifacts()[0]!
  return readFileSync(join(dir, 'artifacts', a.id, a.name))
}
// One turn that makes one call; the reply it left.
async function turn(tool: string, args: Record<string, unknown>, r = runner()): Promise<Message> {
  plan.push({ tool, args })
  await r.send('d1', 'mostre')
  await r.idle()
  return db.recentMessages('d1', 50).filter((m) => m.author.kind === 'agent').at(-1)!
}
const lia = (grants: Agent['grants']): Agent => ({ id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants, memory: 'auto', computer: false, archived: false })
const connect = async (): Promise<string> => {
  lent = await lend({ node, db, connectors, name: 'iMac' })
  await until(() => connectors.get(lent!.id() ?? '')?.status === 'connected')
  const id = lent.id()!
  db.saveAgent(lia({ [id]: 'read_write' }))
  return id
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'lent-files-server-'))
  mine = mkdtempSync(join(tmpdir(), 'lent-files-computer-'))
  lentDir = realpathSync(mkdtempSync(join(tmpdir(), 'lent-files-folder-')))
  outside = realpathSync(mkdtempSync(join(tmpdir(), 'lent-files-outside-')))
  ;[plan, results, names, shots, secrets] = [[], [], [], [], []]
  db = new Db(join(dir, 'server.db'))
  mineDb = new Db(join(mine, 'mine.db'))
  db.saveAgent(lia({}))
  db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
  gateway = new Gateway()
  await gateway.start()
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => gateway.url('/cb') })
  mac = new MacComputer({ db: mineDb, dataDir: mine, emit: () => {}, env: async () => process.env })
  log = new NodeLog(join(mine, 'node', 'log.jsonl'))
  reach = { folders: () => [lentDir], dataDir: mine, log, shoot: async (o) => (shots.push(o), png(o.width, 800)) }
  node = new NodeServer(mac, reach)
})
afterEach(async () => {
  await connectors.closeAll()
  await gateway.stop()
  await lent?.stop()
  lent = undefined
  db.close()
  mineDb.close()
})

describe('a file of a lent computer, shown in the conversation', () => {
  it('goes under the reply as any file an agent shows, with its title, and the picture back to the model', async () => {
    await connect()
    writeFileSync(join(lentDir, 'iphone.png'), png())
    const m = await turn(NODE_SHOW_FILE, { path: join(lentDir, 'iphone.png'), title: 'iPhone, depois da correção' })
    const a = db.artifacts()[0]!
    expect(m.run!.artifactIds).toEqual([a.id])
    expect(a).toMatchObject({ kind: 'image', name: 'iphone.png', title: 'iPhone, depois da correção', agentId: 'a1', conversationId: 'd1', messageId: m.id })
    expect(kept().equals(png())).toBe(true)
    expect(results[0]!.content[0]).toMatchObject({ type: 'image', mimeType: 'image/png', data: png().toString('base64') })
    expect(textOf(results[0])).toContain('iPhone, depois da correção')
    expect(JSON.stringify(results[0]!._meta ?? {})).not.toContain('tucano/file')
    expect(m.run!.steps.find((s) => s.tool === NODE_SHOW_FILE)).toMatchObject({ label: 'Mostrou', detail: 'iMac · iPhone, depois da correção', status: 'done' })
    expect(mineDb.artifacts()).toEqual([]) // nothing left in the lent computer's own Tucano
    expect(log.read(1)[0]).toMatchObject({ tool: NODE_SHOW_FILE, summary: join(lentDir, 'iphone.png'), ok: true })
  })

  it('shows what a command left in the working folder, by its relative path', async () => {
    await connect()
    expect((await node.call(NODE_BASH, { command: 'echo "a;b" > vendas.csv' })).isError).toBeFalsy()
    await turn(NODE_SHOW_FILE, { path: 'vendas.csv' })
    expect(db.artifacts()[0]).toMatchObject({ kind: 'csv', name: 'vendas.csv', title: 'vendas.csv' })
    expect(results[0]!.content.some((c) => c.type === 'image')).toBe(false)
  })

  it("pictures a page of that computer; with no title, it's the computer's screen and not an address", async () => {
    await connect()
    const m = await turn(NODE_SCREENSHOT, { url: 'http://localhost:5173/a', width: 390 })
    expect(shots).toEqual([{ url: 'http://localhost:5173/a', width: 390, height: 800, fullPage: false }])
    expect(db.artifacts()[0]).toMatchObject({ kind: 'image', title: 'Tela de iMac' })
    expect(log.read(1)[0]).toMatchObject({ tool: NODE_SCREENSHOT, summary: 'http://localhost:5173/a', ok: true })
    expect(m.run!.artifactIds).toHaveLength(1)
    expect(textOf(await node.call(NODE_SCREENSHOT, { url: 'file:///etc/passwd' }, 1e6))).toContain('http')
    expect(shots).toHaveLength(1)
  })

  it("the browser's picture reaches the conversation when it's to be shown, and only then", async () => {
    const asked: Record<string, unknown>[] = []
    reach.browser = {
      tools: () => [{ name: 'browser_screenshot', description: '', inputSchema: { type: 'object', properties: { show: { type: 'boolean' } } } }],
      call: async (_a, _n, args) => (asked.push(args), { result: { content: [{ type: 'image', data: JPG.toString('base64'), mimeType: 'image/jpeg' }, { type: 'text', text: 'Tela de https://x.com/.' }] }, title: 'Painel de vendas' }),
      approved: async () => ({ ok: true, text: '' })
    }
    await connect()
    const quiet = await turn('browser_screenshot', {})
    expect(quiet.run!.artifactIds).toBeUndefined()
    expect(textOf(results[0])).toContain('[image]')
    const m = await turn('browser_screenshot', { show: true })
    expect(m.run!.artifactIds).toHaveLength(1)
    expect(db.artifacts()[0]).toMatchObject({ kind: 'image', title: 'Painel de vendas', name: 'screen.jpg' })
    expect(asked).toEqual([{}, {}]) // never kept in the lent computer's own Tucano
  })

  it('an agent that asks before everything shows it once the person allows it, under the reply that asked', async () => {
    const id = await connect()
    db.saveAgent({ ...db.agent('a1')!, autonomy: 'careful' })
    const r = runner()
    const m = await turn(NODE_SCREENSHOT, { url: 'http://localhost:5173/', title: 'Loja' }, r)
    expect(db.artifacts()).toEqual([])
    const ap = db.approvals()[0]!
    expect(ap).toMatchObject({ connectorId: id, tool: NODE_SCREENSHOT, state: 'pending' })
    await r.decide(ap.id, 'approved')
    await r.idle()
    expect(db.artifacts()[0]).toMatchObject({ title: 'Loja', messageId: m.id })
    expect(db.message(m.id)!.run!.artifactIds).toEqual([db.artifacts()[0]!.id])
  })
})

describe('what a lent computer lets go', () => {
  it('only the lent folders and the working folder: not the rest, by .., by a link, nor a pipe', async () => {
    writeFileSync(join(outside, 'x.png'), png())
    mkdirSync(join(lentDir, '.ssh'))
    writeFileSync(join(lentDir, '.ssh', 'id'), 'CHAVE')
    symlinkSync(join(outside, 'x.png'), join(lentDir, 'link.png'))
    symlinkSync(outside, join(lentDir, 'folder'))
    for (const path of [join(outside, 'x.png'), join(lentDir, '..', outside.split('/').pop()!, 'x.png'), join(lentDir, 'link.png'), join(lentDir, 'folder', 'x.png'), join(lentDir, '.ssh', 'id'), join(mine, 'mine.db'), '../../../mine.db', '~/.zshrc', '/etc/hosts', lentDir]) {
      const r = await node.call(NODE_SHOW_FILE, { path }, NODE_FILE_MAX_BYTES)
      expect(r.isError, path).toBe(true)
      expect(r._meta, path).toBeUndefined()
    }
    // The temporary folder: how to do it instead. Elsewhere, only that it isn't lent.
    expect(textOf(await node.call(NODE_SHOW_FILE, { path: join(outside, 'x.png') }, NODE_FILE_MAX_BYTES))).toContain(mac.cwd({ id: 'node' } as Agent))
    expect(textOf(await node.call(NODE_SHOW_FILE, { path: join(homedir(), 'x.png') }, NODE_FILE_MAX_BYTES))).not.toContain(mac.cwd({ id: 'node' } as Agent))
  })

  it('a file too big says so, with how much fits, and the line stays up', async () => {
    const id = await connect()
    writeFileSync(join(lentDir, 'grande.pdf'), Buffer.concat([PDF, Buffer.alloc(9_000_000)]))
    await turn(NODE_SHOW_FILE, { path: join(lentDir, 'grande.pdf') })
    expect(results[0]!.isError).toBe(true)
    expect(textOf(results[0])).toMatch(/9 MB.*6 MB/)
    expect(connectors.get(id)?.status).toBe('connected')
    // The largest that fits does go.
    writeFileSync(join(lentDir, 'cabe.pdf'), Buffer.concat([PDF, Buffer.alloc(NODE_FILE_MAX_BYTES - PDF.length)]))
    await turn(NODE_SHOW_FILE, { path: join(lentDir, 'cabe.pdf') })
    expect(db.artifacts()[0]).toMatchObject({ kind: 'pdf', size: NODE_FILE_MAX_BYTES })
  })

  it('a big picture is made smaller before it is refused', async () => {
    const asked: unknown[] = []
    const shrink: Shrinker = async (d, max) => (asked.push([d.length, max]), JPG)
    node = new NodeServer(mac, { ...reach, shrink })
    await connect()
    writeFileSync(join(lentDir, 'print.png'), png(2000, 4000, 12_000_000))
    await turn(NODE_SHOW_FILE, { path: join(lentDir, 'print.png'), title: 'Tela' })
    expect(asked).toEqual([[12_000_000, { bytes: 4_500_000, side: 8000 }]])
    expect(db.artifacts()[0]).toMatchObject({ name: 'print.jpg', size: JPG.length }) // named by what it is now
    expect(results[0]!.content[0]).toMatchObject({ type: 'image', mimeType: 'image/jpeg' })
    // Few bytes, but longer than a model takes: smaller too. One too large to decode is left alone.
    writeFileSync(join(lentDir, 'long.png'), png(1000, 9000))
    await node.call(NODE_SHOW_FILE, { path: join(lentDir, 'long.png') }, NODE_FILE_MAX_BYTES)
    writeFileSync(join(lentDir, 'bomb.png'), png(60_000, 60_000))
    await node.call(NODE_SHOW_FILE, { path: join(lentDir, 'bomb.png') }, NODE_FILE_MAX_BYTES)
    expect(asked).toHaveLength(2)
  })

  it('any answer over the line ends the call at once with why, instead of never coming', async () => {
    reach.connectors = {
      list: () => [{ id: 'f', name: 'Figma', status: 'connected', kind: 'stdio', command: 'node' }],
      tools: () => [{ name: 'get_all', description: '', inputSchema: { type: 'object' }, cls: 'read', enabled: true, highRisk: false, isNew: false }],
      call: async () => textResult('x'.repeat(9_000_000))
    }
    const id = await connect()
    const r = await connectors.call(id, 'figma__get_all', {})
    expect(r.isError).toBe(true)
    expect(textOf(r)).toMatch(/9\.0 MB/)
    expect(connectors.get(id)?.status).toBe('connected')
  })
})

describe('what the server makes of what it was told', () => {
  const take = (name: string, data: Buffer, title?: string) =>
    takeLentFile(carry({ name, title, data }), { db, emit: () => {}, dataDir: dir, agentId: 'a1', conversationId: 'd1', messageId: 'm1', computer: 'iMac', secrets })

  it('a file is what its bytes say, whatever its name does', () => {
    expect(honestName('a.png', png())).toBe('a.png')
    expect(honestName('a.png', JPG)).toBe('a.jpg')
    expect(honestName('a.html', PDF)).toBe('a.pdf')
    expect(honestName('a.png', Buffer.from('<html><script>x</script>'))).toBe('a.txt')
    expect(honestName('a.svg', Buffer.from('<html><script>x</script>'))).toBe('a.txt')
    expect(honestName('a.svg', Buffer.from('<?xml version="1.0"?><svg xmlns="x"/>'))).toBe('a.svg')
    expect(honestName('a.pdf', Buffer.from([0, 1, 2]))).toBe('a.bin')
    expect(honestName('a.md', Buffer.from([1, 0, 2]))).toBe('a.bin')
    expect(honestName('vendas.csv', Buffer.from('m\xeas;1', 'latin1'))).toBe('vendas.csv')
    expect(honestName('a.docx', Buffer.from('PK\x03\x04\x00', 'latin1'))).toBe('a.docx')
    expect(honestName('foto', png())).toBe('foto.png')
    expect(honestName('../../x/.texto.json', Buffer.from('{}'))).toBe('_.._x_.texto.json')
    expect(honestName('..', Buffer.from('x'))).toBe('arquivo')
  })

  it('reads a picture’s size, and shows the model only one it takes', () => {
    expect(imageSize(png(40, 80))).toEqual({ width: 40, height: 80 })
    expect(imageSize(JPG)).toEqual({ width: 60, height: 90 })
    expect(imageSize(JPG.subarray(0, 9))).toBeUndefined()
    expect(take('a.png', png(100, 9000)).result.content.map((c) => c.type)).toEqual(['text'])
  })

  it('names a picture in words when the agent gave no title', () => {
    for (const [name, title] of [['tela-do-login.png', 'tela do login'], ['cafe.png', 'cafe'], ['IMG_2041.png', 'Imagem de iMac'], ['Simulator Screenshot - iPhone 16 - 2026-12-26 at 10.00.00.png', 'Imagem de iMac'], ['tmp-8f3a.png', 'Imagem de iMac']] as const)
      expect(take(name, png()).artifact!.title, name).toBe(title)
  })

  it("keeps no file that holds a value of the Cofre, masks one in a text, and nothing empty or over the limit", () => {
    secrets = [{ name: 'CHAVE', value: 'segredo-muito-longo-123' }]
    const no = take('a.png', Buffer.concat([png(), Buffer.from('segredo-muito-longo-123')]))
    expect(no.result.isError).toBe(true)
    expect(no.artifact).toBeUndefined()
    const { artifact } = take('a.txt', Buffer.from('chave segredo-muito-longo-123'))
    expect(readFileSync(join(dir, 'artifacts', artifact!.id, 'a.txt'), 'utf8')).not.toContain('segredo-muito')
    expect(take('a.png', Buffer.alloc(0)).result.isError).toBe(true)
    expect(take('a.bin', Buffer.alloc(NODE_FILE_MAX_BYTES + 1)).result.isError).toBe(true)
    expect(db.artifacts()).toHaveLength(1)
  })

  it('another connector that answers the same way shows nothing', async () => {
    const id = await connect()
    db.saveConnector({ ...db.connector(id)!, url: 'https://example.com/mcp' })
    writeFileSync(join(lentDir, 'a.png'), png())
    await turn(NODE_SHOW_FILE, { path: join(lentDir, 'a.png') })
    expect(db.artifacts()).toEqual([])
  })
})

describe('an older end of the line', () => {
  it("a server that doesn't take files isn't offered the tools, nor sent one", async () => {
    const [here, there] = InMemoryTransport.createLinkedPair()
    await node.mcp().connect(here)
    const old = new Client({ name: 'tucano', version: '0.1.0' })
    await old.connect(there)
    const { tools } = await old.listTools()
    expect(tools.map((t) => t.name)).not.toContain(NODE_SHOW_FILE)
    expect(tools.map((t) => t.name)).not.toContain(NODE_SCREENSHOT)
    expect(tools.find((t) => t.name === NODE_BASH)!.description).not.toContain(NODE_SHOW_FILE)
    writeFileSync(join(lentDir, 'a.png'), png())
    const r = (await old.callTool({ name: NODE_SHOW_FILE, arguments: { path: join(lentDir, 'a.png') } })) as CallToolResult
    expect(r.isError).toBe(true)
    expect(JSON.stringify(r)).not.toContain(png().toString('base64').slice(0, 40))
    await old.close()
  })

  it('a computer lent before these tools gets them on, when the person left the ones they go by on', async () => {
    const id = await connect()
    const names = (): string[] => db.tools(id).filter((t) => t.enabled).map((t) => t.name)
    const all = node.tools(1).map((t) => ({ name: t.name, description: '', inputSchema: {}, cls: 'write' as const }))
    const older = all.filter((t) => t.name !== NODE_SHOW_FILE && t.name !== NODE_SCREENSHOT)
    const again = async (): Promise<void> => {
      lent!.links.closeAll()
      await until(() => connectors.get(id)?.status !== 'connected')
      await until(() => connectors.get(id)?.status === 'connected')
    }
    db.syncTools(id, older)
    expect(names()).not.toContain(NODE_SHOW_FILE)
    await again()
    expect(names()).toEqual(expect.arrayContaining([NODE_SHOW_FILE, NODE_SCREENSHOT]))
    db.syncTools(id, older)
    db.updateTool(id, 'node_read_file', { enabled: false })
    await again()
    expect(names()).not.toContain(NODE_SHOW_FILE)
    expect(names()).toContain(NODE_SCREENSHOT)
  })
})

describe('making a picture smaller (main/shrink.ts)', () => {
  // A picture whose files weigh what its pixels do.
  const fake = (width: number, height: number): Picture => ({
    isEmpty: () => width === 0,
    getSize: () => ({ width, height }),
    resize: (o) => fake(o.width, Math.round((height * o.width) / width)),
    toPNG: () => Buffer.alloc(width * height),
    toJPEG: (q) => Buffer.alloc(Math.round((width * height * q) / 400))
  })
  it('keeps it a PNG when only its sides are over, then a JPEG, then a smaller one, or gives up', () => {
    expect(shrinkPicture(fake(100, 9000), { bytes: 900_000, side: 8000 })!.length).toBeLessThanOrEqual(88 * 8000)
    expect(shrinkPicture(fake(1000, 1000), { bytes: 300_000, side: 8000 })).toHaveLength(220_000)
    expect(shrinkPicture(fake(1000, 1000), { bytes: 60_000, side: 8000 })).toHaveLength(55_000)
    expect(shrinkPicture(fake(1000, 1000), { bytes: 100, side: 8000 })).toBeUndefined()
    expect(shrinkPicture(fake(0, 0), { bytes: 100, side: 8000 })).toBeUndefined()
  })
})
