// What a page gets down its line, asked as the server's own page asks it and sent as the real server sends it: the
// parts that test/live-steps.test.ts covers one by one, as src/server/index.ts joins them. Joined wrong, everything
// still works, only at many times the cost.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Message } from '../src/shared/types'
import { reply, step } from './helpers/live-replies'
import { bootServer, ServerPage } from './helpers/server'

let core: Awaited<ReturnType<typeof bootServer>>
beforeAll(async () => void (core = await bootServer()), 60_000)

let pages: ServerPage[] = []
const open = async (page = new ServerPage()): Promise<ServerPage> => (pages.push(page), await page.open(), page)
afterEach(() => {
  for (const p of pages.splice(0)) p.drop()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

let said = 0
// A reply of so many tool calls, sent as each one starts and ends.
function work(calls: number): Message {
  const m = reply(`r${++said}`)
  core.say(m, true)
  for (let i = 0; i < calls; i++)
    for (const status of ['running', 'done'] as const) {
      m.run = { ...m.run!, steps: [...m.run!.steps.slice(0, i), step(`s${i}`, { status, input: 'x'.repeat(300) })] }
      core.say(m)
    }
  m.run = { ...m.run!, status: 'done' }
  core.say(m)
  return m
}
const [WHOLE, CHANGE] = ['{"event":{"type":"message"', '{"steps"']
const count = (sent: string[], start: string): number => sent.filter((t) => t.startsWith(start)).length

describe('a reply at work, down the line of the server’s own page', () => {
  it('comes whole when it starts and when it ends, and as what changed in between', async () => {
    const p = await open()
    const m = work(40)
    await p.current()
    expect(count(p.sent, CHANGE)).toBe(78)
    expect(count(p.sent, WHOLE)).toBe(4) // its start, its first step (nothing before it to change), that step's end, its own end
    expect(p.messages.get(m.id)).toEqual(m)
    expect(p.reads).toBe(0)
  })

  it('is written out once for all the pages it goes to, a word that streams too', async () => {
    const all = await Promise.all(Array.from({ length: 12 }, () => open()))
    const write = vi.spyOn(JSON, 'stringify')
    const m = work(5)
    core.hub.emit({ type: 'delta', id: m.id, text: 'olá' })
    const written = write.mock.calls.filter(([x]) => (x as { event?: unknown } | null)?.event)
    write.mockRestore()
    await Promise.all(all.map((p) => p.current()))
    expect(new Set(all.map((p) => p.sent.filter((t) => !t.includes('wiki')).join('\n'))).size).toBe(1)
    expect(written.length).toBeLessThanOrEqual(12 + 1) // at most each version once, and the word: not each page's
  })

  it('comes whole every time to a page that doesn’t ask, and to all of them where the server was told so', async () => {
    const old = await open(new ServerPage(''))
    vi.stubEnv('TUCANO_STEP_CHANGES', '0')
    const p = await open()
    const m = work(10)
    for (const x of [old, p]) {
      await x.current()
      expect(count(x.sent, WHOLE)).toBe(22)
      expect(count(x.sent, CHANGE)).toBe(0)
      expect(x.messages.get(m.id)).toEqual(m)
    }
    expect(p.sent).toEqual(old.sent)
  })
})
