// What a page gets down its line, asked as the server's own page asks it and sent as the real server sends it: the
// parts that test/live-steps.test.ts covers one by one, as src/server/index.ts joins them. Joined wrong, everything
// still works, only at many times the cost.
import { createHash } from 'node:crypto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Message } from '../src/shared/types'
import { dice, replies, reply, step } from './helpers/live-replies'
import { bootServer, keyOf, ServerPage, until } from './helpers/server'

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
// A reply of so many tool calls, sent as each one starts and ends. `between`: after each call.
async function work(calls: number, between?: (i: number) => Promise<void>): Promise<Message> {
  const m = reply(`r${++said}`)
  core.say(m, true)
  for (let i = 0; i < calls; i++)
    for (const status of ['running', 'done'] as const) {
      m.run = { ...m.run!, steps: [...m.run!.steps.slice(0, i), step(`s${i}`, { status, input: 'x'.repeat(300) })] }
      core.say(m)
      if (status === 'done') await between?.(i)
    }
  m.run = { ...m.run!, status: 'done' }
  core.say(m)
  return m
}
const current = async (p: ServerPage): Promise<Map<string, Message>> => (await p.current(), p.messages)
const [WHOLE, CHANGE] = ['{"event":{"type":"message"', '{"steps"']
const count = (sent: string[], start: string): number => sent.filter((t) => t.startsWith(start)).length

describe('a reply at work, down the line of the server’s own page', () => {
  it('comes whole when it starts and when it ends, and as what changed in between', async () => {
    const p = await open()
    const m = await work(40)
    await p.current()
    expect(count(p.sent, CHANGE)).toBe(78)
    expect(count(p.sent, WHOLE)).toBe(4) // its start, its first step (nothing before it to change), that step's end, its own end
    expect(p.messages.get(m.id)).toEqual(m)
    expect(p.reads).toBe(0)
  })

  it('is written out once for all the pages it goes to, a word that streams too', async () => {
    const all = await Promise.all(Array.from({ length: 12 }, () => open()))
    const write = vi.spyOn(JSON, 'stringify')
    const m = await work(5)
    core.hub.emit({ type: 'delta', id: m.id, text: 'olá' })
    const written = write.mock.calls.filter(([x]) => (x as { event?: unknown } | null)?.event)
    write.mockRestore()
    await Promise.all(all.map((p) => p.current()))
    expect(new Set(all.map((p) => p.sent.filter((t) => !t.includes('wiki')).join('\n'))).size).toBe(1)
    expect(written.length).toBeLessThanOrEqual(12 + 1) // at most each version once, and the word: not each page's
  })

  it('still comes as what changed after each drop: whole once on each connection, and never whole again and again', async () => {
    const [p, steady] = [await open(), await open()]
    const m = await work(60, async (i) => {
      if (i % 15 !== 7) return
      await p.current()
      p.drop()
      core.say(reply(`said-${i}`, 'open', { text: 'while it was away', run: undefined }))
      expect(await p.open()).toBe('resumed')
    })
    await Promise.all([p.current(), steady.current()])
    expect(p.messages).toEqual(steady.messages)
    expect(p.messages.get(m.id)).toEqual(m)
    const mine = p.sent.filter((t) => t.includes(`"id":"${m.id}"`))
    expect(count(mine, WHOLE)).toBe(4 + 4) // as above, and once after each drop
    expect(count(mine, CHANGE)).toBe(118 - 4)
    expect(p.reads).toBe(0)
  })

  it('reads the same as on a page that never dropped, whatever the replies do and whenever it drops', async () => {
    const d = dice(5), key = keyOf('bia')
    core.keys.set(key, 'bia')
    const steady = await open(new ServerPage('', key)) // a page from before all this
    const pages = await Promise.all([0, 1, 2].map(() => open(new ServerPage(undefined, key))))
    const down = new Set<ServerPage>()
    let back = 0
    for (const _ of replies({ ...core, open: () => { throw new Error() }, pages: Array(9).fill(null), leave: () => {} }, 40, 5, {})) {
      for (const p of pages) {
        if (!down.has(p)) d.chance(0.05) && (p.drop(), down.add(p))
        else if (d.chance(0.2)) {
          if ((await p.open()) === 'hello') p.messages = new Map(await current(steady)) // it starts over, with the workspace
          else back++
          down.delete(p)
        }
      }
      if (d.chance(0.05)) for (const p of pages) if (!down.has(p)) expect(await current(p)).toEqual(await current(steady))
    }
    for (const p of down) if ((await p.open()) === 'hello') p.messages = new Map(await current(steady))
    for (const p of pages) expect(await current(p)).toEqual(await current(steady))
    expect(back).toBeGreaterThan(30)
    expect(pages.map((p) => p.reads)).toEqual([0, 0, 0])
  }, 30_000)

  it('goes on only for whoever had the line: anyone else with its id gets one of their own', async () => {
    for (const who of ['bia', 'carla']) core.keys.set(keyOf(who), who)
    const [bia, carla] = [await open(new ServerPage(undefined, keyOf('bia'))), new ServerPage(undefined, keyOf('carla'))]
    await bia.current()
    bia.drop()
    core.say(reply(`r${++said}`, 'bia-dm', { text: 'só da Bia' }))
    pages.push(carla)
    expect(await carla.open(bia.last)).toBe('hello')
    await carla.current()
    expect(carla.sent.join()).not.toContain('só da Bia')
    expect(await bia.open()).toBe('resumed')
    await bia.current()
    expect(bia.sent.join()).toContain('só da Bia')
  })

  it('is one line to the core, whose person and device it learned at the start, and which isn’t looking while it’s down', async () => {
    const key = keyOf('bia')
    core.keys.set(key, 'bia')
    const [lines, bia] = [core.opened.length, await open(new ServerPage(undefined, key))]
    await bia.current()
    expect(core.opened.slice(lines)).toEqual([{ person: 'bia', client: 'web', device: createHash('sha256').update(key).digest('base64url') }])
    expect(await bia.post('viewing', { conversationId: 'open' })).toBe(204)
    bia.drop()
    await until('that she looks at nothing', () => core.viewing.at(-1)?.conversationId === null)
    expect(await bia.post('viewing', { conversationId: 'open' })).toBe(410)
    expect(await bia.open()).toBe('resumed')
    expect(await bia.post('viewing', { conversationId: 'open' })).toBe(204)
    expect(core.viewing.map((v) => [v?.person, v?.conversationId])).toEqual([['bia', 'open'], ['bia', null], ['bia', 'open']])
    expect(core.opened).toHaveLength(lines + 1)
    expect(await bia.post('viewing', { closed: true })).toBe(410) // closing: over at once
    bia.drop()
    expect(await bia.open()).toBe('hello')
  })

  it('starts over at a drop where the server was told so, as a page from before this does', async () => {
    vi.stubEnv('TUCANO_LINE_RESUME', '0')
    const p = await open()
    await p.current()
    expect(p.last).toBe('')
    p.drop()
    expect(await p.open()).toBe('hello')
  })

  it('comes whole every time to a page that doesn’t ask, and to all of them where the server was told so', async () => {
    const old = await open(new ServerPage(''))
    vi.stubEnv('TUCANO_STEP_CHANGES', '0')
    const p = await open()
    const m = await work(10)
    for (const x of [old, p]) {
      await x.current()
      expect(count(x.sent, WHOLE)).toBe(22)
      expect(count(x.sent, CHANGE)).toBe(0)
      expect(x.messages.get(m.id)).toEqual(m)
    }
    expect(p.sent).toEqual(old.sent)
  })
})
