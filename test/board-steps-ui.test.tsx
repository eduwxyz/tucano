// The board while agents work: a step redraws no card, only an open card's panel. What must hold for that is that
// the cards on screen are, after anything that happens, the ones a board opened at that moment would draw.
import { parseHTML } from 'linkedom'
import { act, Profiler } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, Approval, Conversation, Delegation, Inbox, Message, Run, Step, Task } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body></body></html>')
Object.assign(globalThis, {
  window,
  document,
  HTMLElement: window.HTMLElement,
  Node: window.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  getComputedStyle: () => ({ transform: 'none' }),
  addEventListener() {},
  removeEventListener() {}
})
Object.assign(window, { tucano: { onNavigate() {}, viewing() {} } })
Object.assign(window.HTMLElement.prototype, { getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }), animate() {} })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))

const core = vi.hoisted(() => ({ tell: (_: unknown): void => {}, answer: (_: string): unknown => undefined }))
vi.mock('../src/renderer/src/rpc', async (original) => ({
  ...(await original<typeof import('../src/renderer/src/rpc')>()),
  connect: async (tell: (e: unknown) => void) => void (core.tell = tell),
  call: async (method: string) => structuredClone(core.answer(method))
}))
const { getState, start } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { BoardPage } = await import('../src/renderer/src/components/Board')
const settings = getState().settings

const START = new Date(2026, 11, 24, 10, 0).getTime()
const agent = (id: string, name: string, more: Partial<Agent> = {}): Agent => ({ id, name, handle: id, role: 'Ajuda', color: 'sky', grants: {}, ...more }) as Agent
const room = (id: string, kind: 'channel' | 'dm' = 'channel'): Conversation => ({ id, kind, name: id, members: ['lia', 'theo', 'nina'], createdAt: START }) as Conversation
const thinking: Step = { id: 't', label: 'Pensando', status: 'running', work: 'think' }

// What the core knows, and the events it sends as things happen to it.
class Work {
  now = START
  n = 0
  agents = [agent('tuca', 'Tuca', { kind: 'tuca' }), agent('lia', 'Lia'), agent('theo', 'Theo', { reportsTo: 'lia' }), agent('nina', 'Nina', { reportsTo: 'lia' })]
  rooms = [room('eng'), room('dados'), room('site'), room('lia-dm', 'dm')]
  messages: Message[] = []
  delegations: Delegation[] = []
  inbox: Inbox = { approvals: [], questions: [] }
  tasks: Task[] = []

  constructor(readonly random: () => number) {}
  one = <T,>(list: readonly T[]): T => list[Math.floor(this.random() * list.length)]!
  chance = (p: number): boolean => this.random() < p
  id = (p: string): string => `${p}${++this.n}`
  answer = (method: string): unknown =>
    method === 'tasks' ? this.tasks
    : method === 'docByArtifact' ? {}
    : method === 'snapshot' ? {
        messages: this.messages, agents: this.agents, conversations: this.rooms, delegations: this.delegations, inbox: this.inbox, settings, you: 'ana',
        people: [{ id: 'ana', name: 'Ana', role: 'owner', about: '' }, { id: 'bia', name: 'Bia', role: 'member', about: '' }],
        connectors: [], approvals: [], memories: [], artifacts: [], computers: [], browsers: [], routines: [], skills: [], platform: 'mac'
      }
    : undefined
  tell = (e: object): Promise<void> => act(async () => core.tell(structuredClone(e)))
  put(m: Message): Promise<void> {
    const i = this.messages.findIndex((x) => x.id === m.id)
    if (i < 0) this.messages.push(m)
    else this.messages[i] = m
    return this.tell({ type: 'message', message: m } satisfies CoreEvent)
  }
  run = (m: Message, run: Partial<Run>, more: Partial<Message> = {}): Promise<void> => this.put({ ...m, ...more, run: { ...m.run!, ...run } })
  some = (ok: (m: Message) => boolean): Message | undefined => {
    const list = this.messages.filter(ok)
    return list.length ? this.one(list.slice(-8)) : undefined
  }
  working = (): Message | undefined => this.some((m) => m.run?.status === 'working')
  words = (): string => this.one(['', 'Pronto.', 'Bom dia!\n\n**Revisei** os números da semana', 'Li tudo e está certo', '# Resumo\nTrês pontos'])
  ask(conversationId: string, threadId?: string): Message {
    return { id: this.id('p'), conversationId, author: { kind: 'person', id: this.one(['ana', 'ana', 'bia']) }, text: this.one(['@lia Revise o PR', 'Bom dia! Levante os clientes parados', 'E aí?']) + ` ${this.n}`, at: this.now, ...(threadId ? { threadId } : {}) }
  }
  reply(conversationId: string, run: Partial<Run>, more: Partial<Message> = {}): Message {
    return { id: this.id('r'), conversationId, author: { kind: 'agent', id: this.one(['lia', 'theo', 'nina', 'tuca']) }, text: '', at: this.now, run: { status: 'working', steps: this.chance(0.5) ? [thinking] : [], ...run }, ...more } as Message
  }

  // Everything that happens on a board. True: only steps were taken, by a reply that had some.
  happens: Record<string, () => Promise<boolean | void> | void> = {
    asked: async () => {
      const where = this.one(this.rooms).id
      const root = this.chance(0.3) ? this.some((m) => m.conversationId === where && !m.threadId)?.id : undefined
      const m = this.ask(where, root)
      await this.put(m)
      await this.put(this.reply(where, { replyTo: m.id }, root ? { threadId: root } : {}))
    },
    routine: async () => {
      const where = this.one(this.rooms).id
      await this.put({ id: this.id('k'), conversationId: where, author: { kind: 'routine', id: 'r1' }, text: 'Confira os pedidos', at: this.now, routine: { name: 'Pedidos parados', scheduledAt: this.now } } as Message)
      if (this.chance(0.7)) await this.put(this.reply(where, {}))
    },
    // Nobody's request at hand: its card is named by its own words, as they come.
    alone: () => this.put(this.reply(this.one(this.rooms).id, this.chance(0.5) ? { replyTo: 'not-here' } : {})),
    step: async () => {
      const m = this.working()
      if (!m) return this.happens['asked']!()
      const steps = m.run!.steps
      const next = steps.at(-1)?.status === 'running' && this.chance(0.6) ? [...steps.slice(0, -1), { ...steps.at(-1)!, status: 'done' as const, ms: 900 }] : [...steps, { id: this.id('s'), label: 'Rodou os testes', status: 'running' as const }]
      await this.run(m, { steps: next })
      return steps.length > 0
    },
    stepAndWords: () => {
      const m = this.working()
      return m && this.run(m, { steps: [...m.run!.steps, { id: this.id('s'), label: 'Leu', status: 'done' }] }, { text: `${m.text}${this.one(['Vou', ' ver', '\nisso. ', ''])}` })
    },
    steered: async () => {
      const m = this.working()
      if (!m) return
      await this.put(this.ask(m.conversationId, m.threadId))
      await this.run(m, { steps: [...m.run!.steps, { id: this.id('s'), kind: 'steer', label: 'Ana', status: 'done' }] })
    },
    ends: () => {
      const m = this.working()
      const status = this.one(['done', 'done', 'done', 'failed', 'stopped', 'interrupted', 'limit_reached', 'paused'] as const)
      return m && this.run(m, { status, endedAt: this.now, ...(status === 'failed' ? { error: 'O Linear pediu login.' } : {}), ...(this.chance(0.3) ? { artifactIds: ['f1'] } : {}) }, { text: this.words() })
    },
    // What came back late goes on a reply already cut: with work to go on from, it can be continued.
    late: () => {
      const m = this.some((x) => x.run?.status === 'failed' || x.run?.status === 'interrupted')
      return m && this.run(m, { steps: [...m.run!.steps, { id: this.id('s'), label: 'Escreveu o arquivo', status: 'done' }] })
    },
    approval: async () => {
      const m = this.working()
      if (!m) return
      const a = { id: this.id('ap'), agentId: m.author.kind === 'agent' ? m.author.id : '', conversationId: m.conversationId, messageId: m.id, connectorName: 'Gmail', tool: 'send_email', why: 'Mandar o e-mail', args: {}, state: 'pending', createdAt: this.now } as unknown as Approval
      await this.run(m, { status: 'waiting_approval', approvalId: a.id })
      if (this.chance(0.7)) this.inbox = { ...this.inbox, approvals: [...this.inbox.approvals, a] }
      await this.tell({ type: 'inbox', inbox: this.inbox })
    },
    question: async () => {
      const m = this.working()
      if (!m) return
      await this.run(m, { status: 'waiting_input', question: 'Devolvo?', ...(this.chance(0.3) ? { askedTo: 'bia' } : {}) })
      const d = this.delegations.find((x) => x.id === m.run!.handed)
      if (d && this.chance(0.5)) this.delegations = this.delegations.map((x) => (x === d ? { ...d, asking: m.id } : x))
      else if (this.chance(0.7)) this.inbox = { ...this.inbox, questions: [...this.inbox.questions, { id: m.id, agentId: 'lia', text: 'Devolvo?', conversationId: m.conversationId, createdAt: this.now } as Inbox['questions'][number]] }
      await this.tell({ type: 'delegations', delegations: this.delegations })
      await this.tell({ type: 'inbox', inbox: this.inbox })
    },
    answered: async () => {
      const m = this.some((x) => x.run?.status === 'waiting_input' || x.run?.status === 'waiting_approval')
      if (!m) return
      this.inbox = { approvals: this.inbox.approvals.filter((a) => a.messageId !== m.id), questions: this.inbox.questions.filter((q) => q.id !== m.id) }
      await this.tell({ type: 'inbox', inbox: this.inbox })
      if (m.run!.status === 'waiting_approval') return this.run(m, { status: 'working' })
      const said = this.ask(m.conversationId, m.threadId)
      await this.put(said)
      await this.run(m, { status: 'done', endedAt: this.now, answerMessage: said.id })
      await this.put({ ...this.reply(m.conversationId, { replyTo: said.id }, m.threadId ? { threadId: m.threadId } : {}), author: m.author })
    },
    again: () => {
      const m = this.some((x) => !!x.run && ['failed', 'stopped', 'interrupted', 'paused', 'done'].includes(x.run.status))
      const { endedAt: _, error: __, ...run } = m?.run ?? ({} as Run)
      return m && this.put({ ...m, text: '', run: { ...run, status: 'working', steps: this.chance(0.5) ? [thinking] : [], startedAt: this.now } })
    },
    edited: () => {
      const m = this.some((x) => x.author.kind === 'person')
      return m && this.put({ ...m, ...(this.chance(0.5) ? { text: `Mudei de ideia ${this.n}`, editedAt: this.now } : { title: `Título ${this.n}` }) })
    },
    deleted: () => {
      const m = this.some(() => true)
      if (!m) return
      const gone = this.messages.filter((x) => x.id === m.id || x.threadId === m.id).map((x) => x.id)
      this.messages = this.messages.filter((x) => !gone.includes(x.id))
      return this.tell({ type: 'messages_removed', conversationId: m.conversationId, ids: gone, artifacts: [] })
    },
    // A part handed on: the note that opens it, the request, and (not always yet) the reply that took it.
    handed: async () => {
      const m = this.working()
      if (!m || m.author.kind !== 'agent') return
      const to = this.one(['theo', 'nina'])
      const ref = { id: this.id('d'), to, conversationId: 'dados', rootId: this.id('n') }
      await this.put({ id: ref.rootId, conversationId: 'dados', author: m.author, text: `@${to} Levante os números`, at: this.now, run: { status: 'done', steps: [], delegation: ref } })
      this.delegations = [...this.delegations, { ...ref, from: m.author.id, originConversationId: m.conversationId, originMessageId: m.id, requestedBy: this.one(['ana', 'ana', 'bia']), text: 'Levante os números', state: 'open', ...(this.chance(0.15) ? { private: true as const } : {}), createdAt: this.now }]
      await this.tell({ type: 'delegations', delegations: this.delegations })
      await this.run(m, { delegations: [...(m.run!.delegations ?? []), ref], ...(this.chance(0.6) ? { status: 'done', endedAt: this.now } : {}) })
      if (this.chance(0.8)) await this.put({ ...this.reply('dados', { handed: ref.id }, { threadId: ref.rootId }), author: { kind: 'agent', id: to } })
    },
    // Often while the reply that worked on it is still at it.
    handedBack: () => {
      const open = this.delegations.filter((d) => d.state === 'open')
      if (!open.length) return
      const d = this.one(open)
      this.delegations = this.delegations.map((x) => (x === d ? { ...d, state: this.one(['done', 'failed', 'cancelled'] as const), ...(this.chance(0.5) ? { endedAt: this.now } : {}) } : x))
      return this.tell({ type: 'delegations', delegations: this.delegations })
    },
    roomGone: () => {
      if (this.rooms.length < 3 || !this.chance(0.2)) return
      const gone = this.one(this.rooms.filter((r) => r.id !== 'dados')).id
      this.rooms = this.rooms.filter((r) => r.id !== gone)
      this.messages = this.messages.filter((m) => m.conversationId !== gone)
      return this.tell({ type: 'conversation_removed', id: gone })
    },
    agent: () => {
      const i = 1 + Math.floor(this.random() * 3)
      this.agents[i] = { ...this.agents[i]!, name: this.one(['Lia', 'Theo', 'Nina', 'Otto']), archived: this.chance(0.2) }
      return this.tell({ type: 'agent', agent: this.agents[i] })
    },
    task: () => {
      this.tasks = this.tasks.length && this.chance(0.4) ? this.tasks.slice(1) : [...this.tasks, { id: this.id('t'), owner: 'ana', title: 'Comprar o domínio', position: this.n, createdAt: this.now }]
      return this.tell({ type: 'tasks' })
    },
    time: async () => {
      const ms = this.one([5, 20, 45, 120]) * 1000
      this.now += ms
      await act(async () => vi.advanceTimersByTime(ms))
    }
  }
}

// mulberry32: the same sequence for the same seed.
const numbers = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

let roots: Root[] = []
let drawn = 0 // times the first board opened was drawn again, its own clocks left out
const open = async (count = false): Promise<Element> => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(count ? <Profiler id="board" onRender={() => void drawn++}><BoardPage /></Profiler> : <BoardPage />))
  return host
}
const close = async (host: Element): Promise<void> => {
  await act(async () => roots.pop()!.unmount())
  host.remove()
}
// Only the board that saw a reply end draws the check once and has its agent smile for a moment.
const looks = (host: Element): string[] => host.innerHTML.replace(/ (?:fresh|is-happy)(?=[ "])/g, '').split(/(?=<)/)
const begin = async (seed: number): Promise<Work> => {
  const work = new Work(numbers(seed))
  core.answer = work.answer
  await act(start)
  drawn = 0
  return work
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'], now: START })
  setLang('pt')
})
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('the board while agents work', () => {
  for (const seed of [1, 2, 3])
    it(`shows after each thing that happens what a board just opened shows (${seed})`, async () => {
      const work = await begin(seed)
      const board = await open(true)
      const names = [...Object.keys(work.happens), 'asked', 'asked', 'step', 'step', 'step', 'step', 'step', 'stepAndWords', 'stepAndWords', 'time']
      const states = new Set<string>()
      let steps = 0
      for (let i = 0; i < 120; i++) {
        const name = work.one(names)
        drawn = 0
        if ((await work.happens[name]!()) === true) {
          steps++
          expect(drawn, `${i}: a step alone redraws nothing`).toBe(0)
        }
        const other = await open()
        expect(looks(board), `${i}: ${name}`).toEqual(looks(other))
        await close(other)
        for (const el of board.querySelectorAll('.bd-card, .bd-stuck-row')) states.add(el.className)
      }
      expect(steps).toBeGreaterThan(5)
      expect(states.size).toBeGreaterThan(4)
    })

  it('a to-do goes on saying how old it is', async () => {
    const work = await begin(1)
    await work.happens.task!()
    const board = await open()
    expect(board.querySelector('.bd-card.task .time')!.textContent).toBe('agora')
    await act(async () => vi.advanceTimersByTime(35_000)) // the board's own minute isn't over
    expect(board.querySelector('.bd-card.task .time')!.textContent).toBe('há 1 min')
  })

  it('an open card shows every step, the ones taken before it opened too, and closed it goes quiet again', async () => {
    const work = await begin(1)
    const ask = work.ask('eng')
    await work.put(ask)
    let reply = work.reply('eng', { replyTo: ask.id, steps: [thinking] }, { author: { kind: 'agent', id: 'lia' } })
    await work.put(reply)
    const board = await open(true)
    const step = async (label: string): Promise<void> => {
      reply = { ...reply, run: { ...reply.run!, steps: [...reply.run!.steps, { id: label, label, status: 'running' }] } }
      await work.put(reply)
    }
    const press = (el: Element | null): Promise<void> => act(async () => void el!.dispatchEvent(new window.Event('click', { bubbles: true })))
    const panel = (): string[] => [...board.querySelectorAll('.bd-tl .lbl')].map((x) => x.textContent!)

    drawn = 0
    await step('Leu o PR')
    await step('Rodou os testes')
    expect(drawn).toBe(0)

    await press(board.querySelector('.bd-card'))
    expect(panel()).toEqual(['Pensando', 'Leu o PR', 'Rodou os testes'])
    await step('Escreveu o resumo')
    expect(panel()).toEqual(['Pensando', 'Leu o PR', 'Rodou os testes', 'Escreveu o resumo'])

    await press(board.querySelector('.bd-side .bd-icon-btn'))
    drawn = 0
    await step('Conferiu')
    expect(drawn).toBe(0)
    await press(board.querySelector('.bd-card'))
    expect(panel()).toHaveLength(5)
  })
})
