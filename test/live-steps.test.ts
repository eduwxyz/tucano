// A reply at work sent as what changed (src/shared/live-steps.ts). A page that takes changes has to end up, at every
// event, with exactly what a page that gets whole messages has: these put the two side by side, for the same person,
// through the core's own rules and the server's own writing.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Message, Step } from '../src/shared/types'
import type { CoreEvent } from '../src/shared/rpc'
import { StepsIn, StepsOut, type LineWire } from '../src/shared/live-steps'
import { messageJson } from '../src/server/event-stream'
import type { PortLike } from '../src/core/people'
import { dice, picked, replies, reply, step, team as teamOf } from './helpers/live-replies'

// A page at the end of a server's line: what comes is written out and read back, as over the network.
class Page implements PortLike {
  heard: string[] = [] // each event as the page has it, whole
  bytes = 0
  changes = 0
  lose = 0 // how many of the next versions never arrive
  loses = (): boolean => false // whether this change never does
  unaware = new Set<string>() // the messages that lost one, and had nothing since that tells
  reads: { id: string; answer: (steps?: Step[]) => void; fail: () => void }[] = []
  out: StepsOut | undefined
  private in = new StepsIn(
    (e) => this.show(e),
    (id) => new Promise((ok, no) => this.reads.push({ id, answer: ok, fail: () => no(new Error('down')) }))
  )
  constructor(asks: boolean, private show: (e: CoreEvent) => void = (e) => void this.heard.push(JSON.stringify(e))) {
    if (asks) this.out = new StepsOut()
  }
  postMessage(msg: unknown): void {
    const text = this.out ? this.out.json(msg, messageJson) : messageJson(msg)
    this.bytes += text.length
    const m = JSON.parse(text) as LineWire
    if (this.lose-- > 0) return
    const id = 'steps' in m ? m.steps.message.id : m.event.type === 'message' ? m.event.message.id : ''
    if ('steps' in m && this.loses()) return void this.unaware.add(id)
    this.unaware.delete(id)
    if ('event' in m) return this.in.event(m.event, m.n)
    this.changes++
    this.in.change(m.steps)
  }
  close(): void {}
  // How many replies either end still keeps something of.
  get kept(): number {
    const size = (x: unknown): number => (x as { known: Map<string, unknown> } | undefined)?.known.size ?? 0
    return size(this.out) + size(this.in)
  }
}

const team = () => teamOf((asks) => new Page(asks))

describe('a page that takes changes, beside one that gets every message whole', () => {
  it('hears the same events, one by one, whatever thousands of replies do, whoever reads and whenever they came', () => {
    const t = team()
    for (const p of [t.ana, 'carla', 'bia', 'bia', 'rui']) t.open(p) // Bia on two pages
    const done: Record<string, number> = {}
    let changes = 0, events = 0
    const each = (pair: (typeof t.pages)[number]): void => {
      const [a, b] = [pair.asks.heard.splice(0), pair.whole.heard.splice(0)]
      expect(a.length).toBe(b.length)
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) expect(JSON.parse(a[i]!), `${pair.person}, after ${JSON.stringify(done)}`).toEqual(JSON.parse(b[i]!))
      expect(pair.asks.reads).toEqual([]) // and never had to ask
      events += a.length
    }
    for (const _ of replies(t, 2_000, 1, done)) t.pages.forEach(each)
    for (const { asks, whole } of t.pages) {
      expect(whole.changes).toBe(0)
      changes += asks.changes
    }
    expect(Object.keys(done)).toHaveLength(25) // everything a reply does, and people do around it, happened
    expect(events).toBeGreaterThan(100_000)
    expect(changes).toBeGreaterThan(20_000)
    // Every reply ended or left the page's sight, and nothing of them is kept. Rui's access was cut under his open page,
    // which in the app closes it (core/index.ts, refreshRestricted).
    for (const { person, asks } of t.pages) if (person !== 'rui') expect(asks.kept, person).toBe(0)
  }, 60_000)

  it('reads each version as its own: a step added to the very list that was sent before still arrives', () => {
    const t = team()
    const { asks, whole } = t.open(t.ana)
    const m = reply('r1', 'open', { run: { status: 'working', steps: [step('s1', { status: 'done' }), step('s2')] } })
    t.say(m)
    m.run!.steps.push(step('s3', { label: 'Approved' }))
    t.say(m)
    m.run!.steps[0]!.detail = 'changed where it is'
    t.say(m)
    expect(asks.changes).toBe(1) // the last one changed from the first step on: whole
    expect(asks.heard).toEqual(whole.heard)
  })

  it('sends only what changed: a reply of 200 calls no longer grows with the square of its calls', () => {
    const cost = (calls: number): { asks: number; whole: number } => {
      const t = team()
      const { asks, whole } = t.open(t.ana)
      const m = reply('r1')
      for (let i = 0; i < calls; i++) for (const status of ['running', 'done'] as const) {
        m.run = { ...m.run!, steps: [...m.run!.steps.slice(0, i), step(`s${i}`, { status, input: 'x'.repeat(500) })] }
        t.say(m)
      }
      m.run = { ...m.run!, status: 'done' }
      t.say(m)
      expect(asks.heard).toEqual(whole.heard)
      return { asks: asks.bytes, whole: whole.bytes }
    }
    const [few, many] = [cost(50), cost(200)]
    expect(many.whole / few.whole).toBeGreaterThan(14)
    expect(many.asks / few.asks).toBeLessThan(5)
    expect(many.whole / many.asks).toBeGreaterThan(50)
  })

  it('a change is written once for all the pages it goes to, and a page that came later gets its own', () => {
    const t = team()
    let written = 0
    const counted = (s: Step): Step => Object.defineProperty({ ...s }, 'toJSON', { enumerable: false, value: () => (written++, s) })
    for (let i = 0; i < 20; i++) hubAdd(t, new Page(true), t.ana)
    const m = reply('r1', 'open', { run: { status: 'working', steps: [counted(step('s1')), counted(step('s2'))] } })
    t.say(m)
    written = 0
    t.db.saveMessage(m)
    const late = new Page(true)
    hubAdd(t, late, 'carla')
    written = 0
    m.run = { ...m.run!, steps: [...m.run!.steps, counted(step('s3'))] }
    t.hub.emit({ type: 'message', message: { ...m } })
    expect(written).toBe(3 + 3) // each step once to compare, and once more in the whole message the late page gets
    expect(late.changes).toBe(0)
    m.run = { ...m.run!, steps: [...m.run!.steps, counted(step('s4'))] }
    written = 0
    t.hub.emit({ type: 'message', message: { ...m } })
    expect(written).toBe(4)
    expect(late.changes).toBe(1)
  })
})

const hubAdd = (t: ReturnType<typeof team>, page: Page, person: string): void => void t.hub.add(page, { person })

describe('who gets a change', () => {
  it('is the page the server serves, which asks for it (the bridge script in src/server/index.ts)', () => {
    expect(readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')).toContain("new EventSource('./events?steps=1")
  })

  it('is who may read the message: nothing for anyone else, and whole for someone who sees it again', () => {
    const t = team()
    const [ana, bia, rui] = [t.open(t.ana), t.open('bia'), t.open('rui')]
    const m = reply('r1', 'open', { run: { status: 'working', steps: [step('s1')] } })
    const next = (id: string): number[] => {
      m.run = { ...m.run!, steps: [...m.run!.steps, step(id)] }
      t.say(m)
      return [ana, bia, rui].map((p) => (expect(p.asks.heard).toEqual(p.whole.heard), p.asks.heard.splice(0).length + p.whole.heard.splice(0).length))
    }
    t.say(m)
    expect(next('s2')).toEqual([4, 4, 4]) // the first version, and this one, on both pages
    t.db.setPersonAccess('rui', picked(['a1'], []))
    expect(next('s3')).toEqual([2, 2, 0])
    expect(next('s4')).toEqual([2, 2, 0])
    t.db.setPersonAccess('rui', picked(['a1'], ['open']))
    expect(next('s5')).toEqual([2, 2, 2]) // worked out from the last version his line was sent, not theirs
    expect(rui.asks.changes).toBe(2)
    const secret = reply('r2', 'closed', { run: { status: 'working', steps: [step('s1')] } })
    t.say(secret)
    secret.run = { ...secret.run!, steps: [...secret.run!.steps, step('s2')] }
    t.say(secret)
    expect([ana, bia, rui].map((p) => p.asks.heard.length)).toEqual([0, 2, 0])
  })

  it('never someone who didn’t ask: a phone gets the bytes it always got', () => {
    const t = team()
    const got: string[] = [], was: string[] = []
    t.open(t.ana)
    t.hub.add({ postMessage: (m: unknown) => (got.push(messageJson(m)), was.push(JSON.stringify(m))), close: () => {} } as unknown as Page, { person: t.ana })
    for (const _ of replies(t, 40, 7, {}));
    expect(got.length).toBeGreaterThan(300)
    expect(got).toEqual(was)
    expect(got.some((x) => x.startsWith('{"steps"'))).toBe(false)
  })
})

describe('a change that doesn’t fit what the page has', () => {
  const calls = (n: number): Step[] => Array.from({ length: n }, (_, i) => step(`s${i}`, { status: 'done' }))
  // A page that lost one change of a reply, and the next one just came.
  function lost(show?: (e: CoreEvent) => void) {
    const t = team()
    const page = new Page(true, show)
    hubAdd(t, page, t.ana)
    const m = reply('r1', 'open', { run: { status: 'working', steps: calls(2) } })
    const grow = (n: number, more: Partial<Message> = {}): void => (Object.assign(m, more), (m.run = { ...m.run!, steps: calls(n) }), t.say(m))
    t.say(m)
    page.lose = 1
    grow(3)
    page.heard = []
    grow(4, { text: 'a' })
    const now = (): Message | undefined => (page.heard.length ? (JSON.parse(page.heard.at(-1)!) as { message: Message }).message : undefined)
    const stored = (): Step[] => t.db.message('r1')!.run!.steps
    return { t, page, m, grow, now, stored, settle: () => new Promise((r) => setTimeout(r, 0)) }
  }

  it('shows nothing made up: its steps are read again, with the words that came meanwhile, and the changes go on from there', async () => {
    const x = lost()
    expect(x.page.heard).toEqual([])
    expect(x.page.reads.map((r) => r.id)).toEqual(['r1'])
    x.m.text += 'b'
    x.t.hub.emit({ type: 'delta', id: 'r1', text: 'b' })
    x.page.reads[0]!.answer(x.stored())
    await x.settle()
    expect(x.now()).toEqual(JSON.parse(JSON.stringify(x.m)))
    x.grow(5, { text: '' })
    expect(x.now()).toEqual(JSON.parse(JSON.stringify(x.m)))
    expect(x.page.reads).toHaveLength(1)
  })

  it('an answer older than what came since is still right, and one is enough: a page on a slow line isn’t left behind', async () => {
    const x = lost()
    const old = x.stored()
    x.grow(5, { text: 'later' })
    x.grow(4) // one step back
    x.m.run!.steps[3]!.detail = 'changed where it is'
    x.grow(6)
    expect(x.page.heard).toEqual([])
    expect(x.page.reads).toHaveLength(1)
    x.page.reads[0]!.answer(old)
    await x.settle()
    expect(x.page.heard).toHaveLength(1)
    expect(x.now()).toEqual(JSON.parse(JSON.stringify(x.m)))
    x.grow(7)
    expect(x.now()).toEqual(JSON.parse(JSON.stringify(x.m)))
    expect(x.page.reads).toHaveLength(1)
  })

  it('whatever changes are lost and however late the answers come, it shows only what was sent, and catches up', async () => {
    // What a page shows of each message: the last version it heard, and the words since.
    const shows = (heard: string[], now: Map<string, Message>, seen?: (m: Message) => void): void => {
      for (const h of heard.splice(0)) {
        const e = JSON.parse(h) as CoreEvent
        if (e.type === 'message') (now.set(e.message.id, e.message), seen?.(e.message))
        if (e.type === 'delta' && now.has(e.id)) now.set(e.id, { ...now.get(e.id)!, text: now.get(e.id)!.text + e.text })
        if (e.type === 'messages_removed') for (const id of e.ids) now.delete(id)
        if (e.type === 'conversation_removed') for (const [id, m] of now) if (m.conversationId === e.id) now.delete(id)
      }
    }
    const count = { lost: 0, reads: 0, behind: 0 }
    for (let seed = 1; seed <= 6; seed++) {
      const t = team(), d = dice(seed * 31), { asks, whole } = t.open('bia')
      asks.loses = () => d.chance(0.15) && !!++count.lost
      const now = new Map<string, Message>(), right = new Map<string, Message>(), sent = new Set<string>()
      let waiting: { due: number; id: string; steps: Step[] | undefined; answer: (s?: Step[]) => void }[] = []
      const run = replies(t, 60, seed, {})
      for (let i = 0; !run.next().done || waiting.length; i++) {
        // The core reads the steps when it's asked. The answer takes its time, and more is said meanwhile.
        for (const r of asks.reads.splice(0)) (count.reads++, waiting.push({ ...r, due: i + d.upTo(15), steps: t.db.message(r.id)?.run?.steps }))
        for (const r of waiting) if (r.due <= i) r.answer(r.steps && (JSON.parse(JSON.stringify(r.steps)) as Step[]))
        waiting = waiting.filter((r) => r.due > i)
        await new Promise((r) => setImmediate(r))
        shows(whole.heard, right, (m) => sent.add(JSON.stringify([m.id, m.run?.steps])))
        shows(asks.heard, now)
        for (const [id, m] of right) {
          const behind = asks.unaware.has(id) || [...waiting, ...asks.reads].some((r) => r.id === id)
          if (!behind) expect(now.get(id)).toEqual(m)
          else (count.behind++, expect(sent.has(JSON.stringify([id, now.get(id)!.run?.steps]))).toBe(true))
        }
      }
      expect(now).toEqual(right)
    }
    expect(count.lost).toBeGreaterThan(150)
    expect(count.reads).toBeGreaterThan(70)
    expect(count.reads).toBeLessThanOrEqual(count.lost) // one for each at most, however many changes came while it was on its way
    expect(count.behind).toBeGreaterThan(300)
  }, 60_000)

  it('an answer that comes after the reply ended, or left the page’s sight, goes nowhere', async () => {
    const old = lost().stored()
    const ended = lost()
    ended.m.run = { ...ended.m.run!, status: 'done' }
    ended.t.say(ended.m)
    ended.page.reads[0]!.answer(old)
    await ended.settle()
    expect(ended.page.heard).toHaveLength(1)
    expect(ended.now()?.run?.status).toBe('done')

    for (const e of [{ type: 'messages_removed', conversationId: 'open', ids: ['r1'], artifacts: [] }, { type: 'conversation_removed', id: 'open' }] satisfies CoreEvent[]) {
      const gone = lost()
      gone.t.hub.emit(e)
      gone.page.reads[0]!.answer(old)
      await gone.settle()
      expect(gone.page.heard.map((h) => (JSON.parse(h) as CoreEvent).type)).toEqual([e.type])
    }
  })

  it('a read that fails, or finds nothing, leaves the page as it was; the next change asks again', async () => {
    for (const end of ['fail', 'answer'] as const) {
      const x = lost()
      x.page.reads[0]![end]()
      await x.settle()
      expect(x.page.heard).toEqual([])
      x.grow(5)
      expect(x.page.reads).toHaveLength(2)
      x.page.reads[1]!.answer(x.stored())
      await x.settle()
      expect(x.now()?.run?.steps).toHaveLength(5)
    }
  })

  it('any version lost is noticed, a whole one too, and the same change twice is not put on top of itself', () => {
    const change = (page: Page, m: Message, steps: Step[]): void => ((m.run = { ...m.run!, steps }), page.postMessage({ event: { type: 'message', message: { ...m } } }))
    const page = new Page(true), m = reply('r1')
    change(page, m, calls(2))
    page.lose = 1
    change(page, m, [step('first'), ...calls(2)]) // nothing in common with the one before: whole
    change(page, m, [step('first'), ...calls(3)])
    expect(page.heard).toHaveLength(1)
    expect(page.reads).toHaveLength(1)

    const shown: CoreEvent[] = []
    const twice = new StepsIn((e) => void shown.push(e), () => new Promise(() => {}))
    twice.event({ type: 'message', message: reply('r1', 'open', { run: { status: 'working', steps: calls(1) } }) }, 0)
    const next = { n: 1, from: 1, message: reply('r1'), steps: [step('s1')] }
    twice.change(next)
    twice.change(next)
    expect(shown).toHaveLength(2)
  })
})

// The window itself (src/renderer/src/store.ts), twice: one gets changes, the other whole messages.
describe('the window’s state', () => {
  type Store = typeof import('../src/renderer/src/store')
  type Window = { store: Store; take: (m: unknown) => void; asked: string[] }
  async function window_(t: ReturnType<typeof team>): Promise<Window> {
    vi.resetModules()
    let arrive: ((e: unknown) => void) | undefined
    const asked: string[] = []
    const settings = { workspaceName: 'Ana', language: 'en', engines: {}, theme: 'system' }
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage(req: { id: number; method: string; params?: { ids: string[] } }) {
        asked.push(req.method)
        const result =
          req.method === 'snapshot'
            ? { settings, agents: [], conversations: t.db.conversations(), messages: t.db.conversations().flatMap((c) => t.db.recentMessages(c.id, 1000)), since: {}, connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac', packaged: false, isolatedComputers: true, people: [], you: t.ana }
            : req.method === 'runSteps'
              ? Object.fromEntries(req.params!.ids.map((id) => [id, t.db.message(id)!.run!.steps]))
              : undefined
        queueMicrotask(() => port.onmessage!({ data: JSON.parse(JSON.stringify({ id: req.id, result })) }))
      }
    }
    const win = {
      addEventListener: (_: string, l: (e: unknown) => void) => (arrive = l),
      removeEventListener: () => {},
      tucano: { onNavigate: () => {}, viewing: () => {}, connect: () => queueMicrotask(() => arrive!({ source: win, data: 'core:port', ports: [port] })) }
    }
    vi.stubGlobal('window', win)
    const store = await import('../src/renderer/src/store')
    await store.start()
    return { store, asked, take: (m) => port.onmessage!({ data: m }) }
  }
  // A line into a window, of changes or not.
  const into = (w: Window, asks: boolean): PortLike & { lose: number; changes: number } => {
    const out = asks ? new StepsOut() : undefined
    return {
      lose: 0,
      changes: 0,
      postMessage(msg) {
        const m = JSON.parse(out ? out.json(msg, messageJson) : messageJson(msg)) as LineWire
        if (this.lose-- > 0) return
        if ('steps' in m) this.changes++
        w.take(m)
      },
      close: () => {}
    }
  }
  const shown = (w: Window, ids: string[]): unknown => {
    const s = w.store.getState()
    return { messages: s.messages, live: ids.map((id) => w.store.liveText(id)), working: [...w.store.workingAgents(s)] }
  }

  it('is the same at every event as that of a window that gets whole messages, one that opened halfway included', async () => {
    const t = team()
    const [a, b] = [await window_(t), await window_(t)]
    const [asks, whole] = [into(a, true), into(b, false)]
    t.hub.add(asks as unknown as Page, { person: 'bia' })
    t.hub.add(whole as unknown as Page, { person: 'bia' })
    const ids = Array.from({ length: 150 }, (_, i) => `r${i + 1}`)
    let half: { w: Window; line: PortLike } | undefined
    const run = replies(t, 150, 3, {})
    for (let i = 0; !run.next().done; i++) {
      expect(shown(a, ids)).toEqual(shown(b, ids))
      if (i === 600) {
        const w = await window_(t)
        half = { w, line: into(w, true) }
        t.hub.add(half.line as unknown as Page, { person: 'bia' })
      }
    }
    expect(asks.changes).toBeGreaterThan(400)
    // The one that opened halfway: every reply that spoke since is as in the others.
    const [late, first] = [half!.w.store.getState(), b.store.getState()]
    const spoke = Object.values(first.messages).flat().filter((m) => Number(m.id.slice(1)) > 100)
    expect(spoke.length).toBeGreaterThan(20)
    for (const m of spoke) expect(half!.w.store.messageById(late, m.id)).toEqual(m)
    expect(a.asked).not.toContain('runSteps')
  }, 60_000)

  it('is right again after a change is lost: the window asks the core for the steps by itself', async () => {
    const t = team()
    const [a, b] = [await window_(t), await window_(t)]
    const [asks, whole] = [into(a, true), into(b, false)]
    t.hub.add(asks as unknown as Page, { person: t.ana })
    t.hub.add(whole as unknown as Page, { person: t.ana })
    const m = reply('r1', 'open', { run: { status: 'working', steps: [step('s0')] } })
    t.say(m)
    for (let i = 1; i < 40; i++) {
      if (i % 5 === 0) asks.lose = 1
      m.run = { ...m.run!, steps: [...m.run!.steps, step(`s${i}`)] }
      t.say(m)
      await new Promise((r) => setTimeout(r, 0))
      if (i % 5) expect(shown(a, ['r1'])).toEqual(shown(b, ['r1']))
    }
    expect(a.asked.filter((x) => x === 'runSteps')).toHaveLength(7)
    expect(b.asked).not.toContain('runSteps')
  })
})
