// The real server (src/server/index.ts) in this test's process, on a port of its own, over a stand-in core, and pages
// that reach it over real connections: what a page is sent, with nothing in between left out.
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { createServer, request, type ClientRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGunzip } from 'node:zlib'
import { vi } from 'vitest'
import type { CoreEvent } from '../../src/shared/rpc'
import type { Message, Step } from '../../src/shared/types'
import { StepsIn, type StepsChange } from '../../src/shared/live-steps'

const TOKEN = 'a-token-for-tests'
let port = 0

export async function until(what: string, is: () => boolean): Promise<void> {
  for (const by = Date.now() + 10_000; !is(); await new Promise((r) => setTimeout(r, 2))) if (Date.now() > by) throw new Error(`never came: ${what}`)
}

// Returns the core behind it (stand-in-core.ts), where a test says things.
export async function bootServer(): Promise<(typeof import('./stand-in-core'))['core']> {
  port = await new Promise<number>((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo
      s.close(() => ok(port))
    })
  })
  Object.assign(process.env, { TUCANO_DATA: mkdtempSync(join(tmpdir(), 'tucano-server-')), TUCANO_PORT: String(port), TUCANO_TOKEN: TOKEN })
  // The server loads the core from the file beside its own build: here, the stand-in.
  vi.doMock('node:url', async (original) => {
    const url = await original<typeof import('node:url')>()
    return { ...url, pathToFileURL: (path: string) => (path.endsWith('core.js') ? { href: join(import.meta.dirname, 'stand-in-core.ts') } : url.pathToFileURL(path)) }
  })
  await import('../../src/server/index')
  return (await import('./stand-in-core')).core
}

// A key a person signs in with, as a browser's cookie has it.
export const keyOf = (name: string): string => `p_${createHash('sha256').update(name).digest('base64url')}`

// A page: the bridge script and the window's rpc.ts in one. `asks`: what it says it can take (/events?…).
export class ServerPage {
  client = ''
  last = '' // the last event heard, "<line>:<number>"
  hellos = 0
  resumed = 0
  reads = 0 // times it had to read a reply's steps again
  sent: string[] = [] // the text of each thing that came
  messages = new Map<string, Message>() // what it shows
  private marks = 0
  private seq = 0
  private req: ClientRequest | undefined
  private answers = new Map<number, (v: unknown) => void>()
  private steps = new StepsIn(
    (e) => this.show(e),
    (id) => (this.reads++, this.call<Record<string, Step[]>>('runSteps', { ids: [id] }).then((r) => r[id]))
  )

  constructor(private asks = 'steps=1&resume=', private cookie = TOKEN) {}

  // Its line; after a drop, the one it had, from the last thing it heard (or from `from`).
  async open(from = this.last): Promise<'hello' | 'resumed'> {
    const { hellos, resumed } = this
    this.connect(this.asks.replace('resume=', `resume=${encodeURIComponent(from)}`))
    await until('its line', () => this.hellos + this.resumed > hellos + resumed)
    return this.resumed > resumed ? 'resumed' : 'hello'
  }

  private connect(query: string): void {
    const req = (this.req = request({ host: '127.0.0.1', port, path: `/events?${query}`, headers: this.headers(), agent: false }, (res) => {
      let rest = ''
      const text = res.on('error', () => {}).pipe(createGunzip()).setEncoding('utf8').on('error', () => {})
      text.on('data', (d: string) => {
        const blocks = (rest + d).split('\n\n')
        rest = blocks.pop()!
        for (const b of blocks) if (this.req === req) this.hear(Object.fromEntries(b.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)])))
      })
    }))
    req.on('error', () => {}).end()
  }

  // The connection dies, with what was on its way.
  drop(): void {
    const req = this.req
    this.req = undefined
    req?.destroy()
  }

  call<T>(method: string, params?: unknown): Promise<T> {
    const id = ++this.seq
    return new Promise((ok, no) => {
      this.answers.set(id, ok as (v: unknown) => void)
      this.post('rpc', { id, method, params }).then((status) => status > 299 && no(new Error(String(status))), no)
    })
  }

  post(path: string, body: unknown): Promise<number> {
    return new Promise((ok, no) => {
      const req = request({ host: '127.0.0.1', port, path: `/${path}?c=${this.client}`, method: 'POST', headers: this.headers(), agent: false }, (res) => (res.resume(), ok(res.statusCode!)))
      req.on('error', no).end(JSON.stringify(body))
    })
  }

  // Everything said so far has reached it.
  async current(): Promise<void> {
    const { core } = await import('./stand-in-core')
    const had = this.marks
    core.hub.emit({ type: 'wiki' })
    await until('what was said', () => this.marks > had)
  }

  private hear({ event, id, data = '' }: Record<string, string>): void {
    if (event === 'hello') return void ((this.client = data), (this.last = ''), this.hellos++)
    if (event === 'resumed') return void this.resumed++
    if (event) return
    const number = (last: string): number => Number(last.split(':')[1])
    if (id && this.last && number(id) <= number(this.last)) return
    if (id) this.last = id
    this.sent.push(data)
    const m = JSON.parse(data) as { id?: number; result?: unknown; event?: CoreEvent; n?: number; steps?: StepsChange }
    if (m.steps) this.steps.change(m.steps)
    else if (m.event) this.steps.event(m.event, m.n)
    else if (m.id !== undefined) this.answers.get(m.id)?.(m.result)
  }

  private headers = (): Record<string, string> => ({ cookie: `tucano=${this.cookie}`, 'user-agent': 'Mozilla/5.0', 'accept-encoding': 'gzip' })

  private show(e: CoreEvent): void {
    if (e.type === 'wiki') this.marks++
    if (e.type === 'message') this.messages.set(e.message.id, e.message)
    const m = e.type === 'delta' && this.messages.get(e.id)
    if (m) this.messages.set(m.id, { ...m, text: m.text + e.text })
    if (e.type === 'messages_removed') for (const id of e.ids) this.messages.delete(id)
    if (e.type === 'conversation_removed') for (const [id, m] of this.messages) if (m.conversationId === e.id) this.messages.delete(id)
  }
}
