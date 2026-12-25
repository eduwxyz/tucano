// Local connectors that go wrong, with a real (small) MCP server: it dies in the middle of a call, answers too
// much, ends right after connecting or never answers. What a call is told, and how often the server is started.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { plainCipher, Secrets } from '../src/core/secrets'
import { setLang } from '../src/shared/lang'
import type { ConnectorStatus } from '../src/shared/types'

// By hand, without the SDK, so it starts fast. How it behaves is in the file `how`, read at each start. It writes
// each start and each call it gets in `log`, so a test can tell a call that ran from one that was only sent.
const SERVER = `import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.argv[2], how = readFileSync(join(dir, 'how'), 'utf8'), log = (line) => appendFileSync(join(dir, 'log'), line + '\\n')
log('start')
if (how === 'crash') process.exit(1)
const say = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n')
const text = (t) => ({ content: [{ type: 'text', text: t }] })
const schema = { type: 'object', properties: {} }
const tools = [{ name: 'read_mail', description: 'Reads.', inputSchema: schema, annotations: { readOnlyHint: true } }, { name: 'send_email', description: 'Sends an email.', inputSchema: schema }]
let buffer = ''
process.stdin.on('data', (d) => {
  buffer += d
  for (let i; (i = buffer.indexOf('\\n')) >= 0; ) {
    const m = JSON.parse(buffer.slice(0, i))
    buffer = buffer.slice(i + 1)
    if (m.id === undefined || how === 'mute') continue
    if (m.method === 'initialize') say(m.id, { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 't', version: '1' } })
    else if (m.method === 'tools/list') {
      if (how === 'ends listing') process.exit(1)
      log('list')
      say(m.id, { tools })
      if (how === 'ends') setTimeout(() => process.exit(1), 50)
    } else {
      const a = m.params.arguments ?? {}
      log(m.params.name)
      if (a.do === 'die') setTimeout(() => process.exit(1), 100)
      else if (a.do === 'wait') setTimeout(() => say(m.id, text('late')), 3000)
      else if (a.do === 'too much') say(m.id, text('x'.repeat(11 * 1024 * 1024)))
      else if (a.do === 'add a tool') {
        tools.push({ name: 'archive_email', description: 'Archives.', inputSchema: schema })
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }) + '\\n')
        say(m.id, text('added'))
      } else if (a.do === 'answer and end') (say(m.id, text('sent')), setTimeout(() => process.exit(0), 50))
      else say(m.id, text('sent'))
    }
  }
})
`

const WAITS = [2_000, 5_000, 15_000, 60_000, 300_000] // between the tries by themselves (RECONNECT_DELAYS_MS)
const real = setTimeout // the clock is fake here, the servers are real: this one waits for them
const breath = (ms: number): Promise<void> => new Promise((r) => void real(r, ms))
const until = async (ok: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 1000 && !ok(); i++) await breath(10)
  if (!ok()) throw new Error(`never happened: ${what}`)
}
const offered = (s: ConnectorStatus): boolean => s === 'connected' || s === 'disconnected' || s === 'connecting' // runs.ts connectionUp

let dir: string
let db: Db
let connectors: ConnectorManager
let id: string
let seen: ConnectorStatus[]

const how = (mode: string): void => writeFileSync(join(dir, 'how'), mode)
const log = (): string[] => readFileSync(join(dir, 'log'), 'utf8').split('\n')
const starts = (): number => log().filter((l) => l === 'start').length
const status = (): ConnectorStatus | undefined => connectors.get(id)?.status
const text = (r: CallToolResult): string => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('')
const failure = (p: Promise<unknown>): Promise<string> => p.then(() => 'it worked', (e: Error) => e.message)

const add = async (mode: string): Promise<void> => {
  how(mode)
  id = await connectors.add({ name: 'Mail', kind: 'stdio', command: process.execPath, args: [join(dir, 'server.mjs'), dir] })
}

// The next try by itself, and how the connector is once it is over.
const next = async (wait: number, over: ConnectorStatus): Promise<void> => {
  const n = starts(), told = seen.length
  await vi.advanceTimersByTimeAsync(wait)
  await until(() => starts() === n + 1, `a try after ${wait} ms`)
  await until(() => seen.length > told && status() === over, over)
}

beforeEach(() => {
  // A call's own limit (120 s) never comes by itself: a call that ends here ended for another reason.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  setLang('en')
  dir = mkdtempSync(join(tmpdir(), 'tucano-connector-failures-'))
  writeFileSync(join(dir, 'server.mjs'), SERVER)
  writeFileSync(join(dir, 'log'), '')
  seen = []
  db = new Db(join(dir, 'test.db'))
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: (e) => void (e.type === 'connector' && seen.push(e.connector.status)), openUrl: () => {}, oauthCallbackUrl: () => 'http://127.0.0.1:1/oauth/callback' })
})
afterEach(async () => {
  vi.useRealTimers()
  await connectors.closeAll()
  db.close()
  setLang('pt')
})

describe('a local server that stops in the middle of a call', () => {
  beforeEach(async () => {
    await add('well')
    await until(() => status() === 'connected', 'connected')
  })

  it('fails the call at once, says it may have been done, and never sends it again', async () => {
    const why = await failure(connectors.call(id, 'send_email', { do: 'die' }))
    expect(why).toBe('The connector Mail stopped before it answered. It may already have done what was asked: check that before asking again.')
    expect(status()).toBe('disconnected')
    await next(WAITS[0]!, 'connected') // back by itself, and the call doesn't go with it
    expect(log().filter((l) => l === 'send_email')).toHaveLength(1)
    expect(text(await connectors.call(id, 'send_email', {}))).toBe('sent')
  }, 30_000)

  it('a tool that only reads has nothing to check', async () => {
    expect(await failure(connectors.call(id, 'read_mail', { do: 'die' }))).toBe('The connector Mail stopped before it answered.')
  }, 30_000)

  it('every call under way is told, and one stop is not three failures', async () => {
    const waiting = ['a', 'b', 'c'].map(() => failure(connectors.call(id, 'send_email', { do: 'wait' })))
    await until(() => log().filter((l) => l === 'send_email').length === 3, 'the three arrived')
    const last = failure(connectors.call(id, 'read_mail', { do: 'die' }))
    for (const why of await Promise.all(waiting)) expect(why).toMatch(/stopped before it answered/)
    expect(await last).toMatch(/stopped before it answered/)
    expect(seen).not.toContain('error')
    await next(WAITS[0]!, 'connected')
  }, 30_000)

  it('an answer too large says so, and the connector comes back', async () => {
    const why = await failure(connectors.call(id, 'read_mail', { do: 'too much' }))
    expect(why).toMatch(/answered with more than 10 MB.*Ask for less at a time\.$/)
    await next(WAITS[0]!, 'connected')
    expect(text(await connectors.call(id, 'read_mail', {}))).toBe('sent')
  }, 30_000)

  it('so does a call under way when someone reconnects it or removes it', async () => {
    const first = failure(connectors.call(id, 'send_email', { do: 'wait' }))
    await until(() => log().includes('send_email'), 'the call arrived')
    const again = connectors.connect(id)
    await vi.advanceTimersByTimeAsync(2_000) // what the SDK gives a server to leave before it kills it
    await again
    expect(await first).toMatch(/stopped before it answered/)
    expect(status()).toBe('connected')
    const second = failure(connectors.call(id, 'read_mail', { do: 'wait' }))
    await until(() => log().includes('read_mail'), 'the call arrived')
    const removed = connectors.remove(id)
    await vi.advanceTimersByTimeAsync(2_000)
    await removed
    expect(await second).not.toBe('it worked')
  }, 30_000)
})

it('a server whose tools changed is asked for them once', async () => {
  await add('well')
  await until(() => status() === 'connected', 'connected')
  await connectors.call(id, 'read_mail', { do: 'add a tool' })
  await vi.advanceTimersByTimeAsync(1_000) // the SDK waits a little for more such notices
  await until(() => db.tools(id).length === 3, 'the new tool')
  await breath(100)
  expect(log().filter((l) => l === 'list')).toHaveLength(2) // when it connected, and now
}, 30_000)

describe('a local server that keeps failing', () => {
  const sixStarts = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(3_600_000)
    await breath(300)
    expect(starts()).toBe(6)
  }

  it('one that ends soon after connecting stops being started, and a call still opens it', async () => {
    await add('ends')
    await until(() => status() === 'disconnected', 'the first end')
    for (const wait of WAITS) await next(wait, 'disconnected')
    await sixStarts()
    expect(seen.every(offered)).toBe(true) // it does open: its tools stay
    how('well')
    expect(text(await connectors.call(id, 'send_email', {}))).toBe('sent')
    expect(status()).toBe('connected')
  }, 60_000)

  it('one that ends while listing its tools says why at once, and stops too', async () => {
    await add('ends listing')
    await until(() => status() === 'error', 'the first end')
    expect(connectors.get(id)?.error).toMatch(/closed right after opening/)
    for (const wait of WAITS) await next(wait, 'error')
    await sixStarts()
  }, 60_000)

  it('one that works again after five minutes comes back, and its tools never came and went', async () => {
    await add('crash')
    await until(() => status() === 'error', 'the first crash')
    for (const wait of WAITS.slice(0, 4)) await next(wait, 'error')
    expect(seen.slice(seen.indexOf('error')).some(offered)).toBe(false)
    how('well')
    await next(WAITS[4]!, 'connected')
    // It stays open a while and ends: that is a new drop, not one more of the old ones.
    await vi.advanceTimersByTimeAsync(6 * 60_000)
    how('ends')
    await connectors.call(id, 'send_email', { do: 'die' }).catch(() => {})
    await until(() => status() === 'disconnected', 'the end')
    await next(WAITS[0]!, 'disconnected')
  }, 60_000)

  it('one that answers a call and then ends comes back as soon as ever, each time', async () => {
    await add('well')
    await until(() => status() === 'connected', 'connected')
    for (let i = 0; i <= WAITS.length; i++) {
      expect(text(await connectors.call(id, 'send_email', { do: 'answer and end' }))).toBe('sent')
      await until(() => status() === 'disconnected', 'the end')
      await next(WAITS[0]!, 'connected')
    }
  }, 60_000)

  it('one that never answers: a try by itself is quiet, one that someone asks for shows', async () => {
    await add('mute')
    await until(() => starts() === 1, 'started')
    expect(status()).toBe('connecting')
    await vi.advanceTimersByTimeAsync(20_000)
    await until(() => status() === 'error', 'no answer')
    expect(connectors.get(id)?.error).toMatch(/didn't answer in 20 s/)
    seen.length = 0
    await vi.advanceTimersByTimeAsync(WAITS[0]!)
    await until(() => starts() === 2, 'the second try')
    expect(seen).toEqual([]) // still "didn't answer", for the window and for the agents
    const asked = connectors.connect(id) // Reconnect, in the middle of it
    expect(status()).toBe('connecting')
    await vi.advanceTimersByTimeAsync(20_000)
    await asked
    expect(status()).toBe('error')
    expect(starts()).toBe(2) // the same try
    how('well')
    await next(WAITS[1]!, 'connected')
    expect(seen.filter(offered)).toEqual(['connecting', 'connected']) // the one asked for, and the one that worked
  }, 60_000)
})
