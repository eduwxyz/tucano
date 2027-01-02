// Tucano na tela: a question about something picked on screen lands in an agent's DM, with what was
// picked kept on the message and the picture attached; the bar follows the answer; moving it to
// another agent takes it (and its reply) out of the first DM. Over the real core with fake engines.
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Agent, Artifact, Conversation, Message, ScreenAgent, ScreenAnswer, ScreenAsked } from '../src/shared/types'
import { screenBlock } from '../src/core/context'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let ana: Client
const until = async (ok: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}
type Snap = { agents: Agent[]; conversations: Conversation[]; messages: Message[]; artifacts: Artifact[] }
const snap = (): Promise<Snap> => ana.call<Snap>('snapshot')
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)

// A 1×1 PNG: the window's picture, as the bar sends it.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const screen = {
  app: 'Slack',
  title: '#suporte',
  element: { role: 'text', name: 'Júlia: vou responder os três clientes hoje' },
  text: 'Júlia: vou responder os três clientes hoje\nPedro: e o reembolso?'
}

beforeAll(async () => {
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
}, 30_000)
afterAll(() => {
  try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
})

describe('a question from the screen', () => {
  let asked: ScreenAsked
  let nina: ScreenAgent
  let other: ScreenAgent

  it('lists the agents this person may ask', async () => {
    const agents = await ana.call<ScreenAgent[]>('screenAgents')
    nina = agents.find((a) => a.handle === 'nina')!
    other = agents.find((a) => a.handle !== 'nina' && a.kind !== 'tuca')!
    expect(nina).toBeTruthy()
    expect(other).toBeTruthy()
    expect(Object.keys(nina)).not.toContain('instructions')
  })

  it('goes to the agent named with @, in her DM, with what was picked and the picture', async () => {
    asked = await ana.call<ScreenAsked>('screenAsk', { text: '@nina o que ela prometeu?', screen, image: { name: 'Slack.png', mime: 'image/png', data: PNG } })
    expect(asked.agentId).toBe(nina.id)
    expect(asked.conversationId).toBe(await ana.call<string>('openDm', { agentId: nina.id }))
    await until(async () => (await snap()).messages.some((m) => m.id === asked.messageId))
    const s = await snap()
    const m = s.messages.find((x) => x.id === asked.messageId)!
    expect(m.text).toBe('o que ela prometeu?')
    expect(m.screen).toEqual(screen)
    expect(s.artifacts.filter((a) => a.messageId === m.id && a.kind === 'image')).toHaveLength(1)
  })

  it('is followed to its answer', async () => {
    let answer: ScreenAnswer = { state: 'waiting', text: '' }
    await until(async () => (answer = await ana.call<ScreenAnswer>('screenAnswer', { messageId: asked.messageId })).state === 'done')
    expect(answer.text.length).toBeGreaterThan(0)
  })

  it('moves to another agent: out of the first DM, with its reply, into the other one', async () => {
    const moved = await ana.call<ScreenAsked>('screenMove', { messageId: asked.messageId, agentId: other.id })
    expect(moved.agentId).toBe(other.id)
    expect(moved.conversationId).toBe(await ana.call<string>('openDm', { agentId: other.id }))
    expect(ana.events.some((e) => e.type === 'messages_removed' && e.conversationId === asked.conversationId && e.ids.includes(asked.messageId))).toBe(true)
    await until(async () => (await snap()).messages.some((m) => m.id === moved.messageId))
    const s = await snap()
    expect(s.messages.filter((m) => m.conversationId === asked.conversationId && (m.id === asked.messageId || m.run?.replyTo === asked.messageId))).toEqual([])
    const m = s.messages.find((x) => x.id === moved.messageId)!
    expect(m.screen).toEqual(screen)
    expect(s.artifacts.filter((a) => a.messageId === m.id && a.kind === 'image')).toHaveLength(1)
    await until(async () => (await ana.call<ScreenAnswer>('screenAnswer', { messageId: moved.messageId })).state === 'done')
  })

  it('takes a question after the answer into the same DM, as a plain message', async () => {
    const first = await ana.call<ScreenAsked>('screenAsk', { text: 'o que é isso?', screen, agentId: nina.id })
    await until(async () => (await ana.call<ScreenAnswer>('screenAnswer', { messageId: first.messageId })).state === 'done')
    const more = await ana.call<ScreenAsked>('screenAsk', { text: 'e resume em uma frase', screen, agentId: nina.id, followUp: first.messageId })
    expect(more).toMatchObject({ conversationId: first.conversationId, agentId: nina.id })
    await until(async () => (await snap()).messages.some((m) => m.id === more.messageId))
    const m = (await snap()).messages.find((x) => x.id === more.messageId)!
    expect(m.text).toBe('e resume em uma frase')
    expect(m.screen).toBeUndefined()
    await until(async () => (await ana.call<ScreenAnswer>('screenAnswer', { messageId: more.messageId })).state === 'done')
    // Only after a question of this person's from the screen, and with the agent of its DM.
    expect(await err(ana.call('screenAsk', { text: 'oi', screen, agentId: other.id, followUp: first.messageId }))).toMatch(/agente|agent/i)
    expect(await err(ana.call('screenAsk', { text: 'oi', screen, agentId: nina.id, followUp: more.messageId }))).toMatch(/mensagem|message/i)
  })

  it('always lands somewhere when nobody is named', async () => {
    const r = await ana.call<ScreenAsked>('screenAsk', { text: 'o que é isso?', screen: { app: 'Finder' } })
    expect((await ana.call<ScreenAgent[]>('screenAgents')).some((a) => a.id === r.agentId)).toBe(true)
  })

  it('refuses an empty question and an agent that is not there', async () => {
    expect(await err(ana.call('screenAsk', { text: '  ', screen }))).toMatch(/pergunta|question/i)
    expect(await err(ana.call('screenAsk', { text: 'oi', screen, agentId: 'nope' }))).toMatch(/agente|agent/i)
  })
})

describe('what the agent reads', () => {
  it('says where the question came from, and the window text only while it is recent', () => {
    const full = screenBlock(screen, true)
    expect(full).toContain('Slack')
    expect(full).toContain('#suporte')
    expect(full).toContain('vou responder os três clientes hoje')
    expect(full).toContain('Pedro: e o reembolso?')
    expect(screenBlock(screen, false)).not.toContain('Pedro: e o reembolso?')
    expect(screenBlock({ app: 'Finder' }, true)).toMatch(/janela toda|whole window/)
  })
})
