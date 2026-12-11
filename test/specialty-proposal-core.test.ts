// A specialist's study end to end, over the real core with the test engine: each topic studied and kept,
// then the instructions it wrote for itself left in its DM as a card. Leve lets an admin change those words
// before applying them (leve/Change.tsx): the card takes the new words, the agent gets them, and Desfazer
// brings back what it had. One core for the whole file.
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Agent, Message } from '../src/shared/types'
import { proposalsOf } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let ana: Client
const until = async (ok: () => boolean | Promise<boolean>, ms = 25_000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 25))
  }
}
type Snap = { agents: Agent[]; messages: Message[] }
const snap = (): Promise<Snap> => ana.call<Snap>('snapshot')
const nina = async (): Promise<Agent> => (await snap()).agents.find((a) => a.handle === 'nina')!

beforeAll(async () => {
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
}, 30_000)
afterAll(() => {
  try {
    rmSync(core.dataDir, { recursive: true, force: true })
  } catch {} // Windows: still open
})

let card: Message
describe('a specialist, from the study to its own instructions', () => {
  it('studies each topic, keeps it, and leaves the instructions it wrote as a card in its DM', async () => {
    const before = (await nina()).instructions
    await ana.call('specializeAgent', { id: (await nina()).id, area: 'conteúdo pra Instagram', topics: ['Ganchos', 'Frequência'], sources: [] })
    await until(async () => (await nina()).specialty?.state === 'done')
    const s = (await nina()).specialty!
    expect(s.topics.map((t) => [t.title.split(':')[0], t.state])).toEqual([
      ['Ganchos', 'done'],
      ['Frequência', 'done'],
      ['O seu caso', 'done']
    ])
    await until(async () => (await snap()).messages.some((m) => proposalsOf(m.run).some((p) => p.kind === 'agent')))
    card = (await snap()).messages.find((m) => proposalsOf(m.run).some((p) => p.kind === 'agent'))!
    // In its DM itself, not in the study's thread: it's what the person is to read there.
    expect(card.threadId).toBeUndefined()
    const p = proposalsOf(card.run)[0]!
    expect(p.kind === 'agent' && p.changes.instructions).toMatch(/O que eu faço/)
    // Until applied, it works as it was asked.
    expect((await nina()).instructions).toBe(before)
  })

  it('applies the words an admin changed, and Desfazer brings back what it had', async () => {
    const before = (await nina()).instructions
    await ana.call('applyProposal', { messageId: card.id, index: 0, instructions: '  Cuido do Instagram da confeitaria e pergunto antes de postar.  ' })
    expect((await nina()).instructions).toBe('Cuido do Instagram da confeitaria e pergunto antes de postar.')
    const p = proposalsOf((await snap()).messages.find((m) => m.id === card.id)!.run)[0]!
    expect(p.state).toBe('applied')
    expect(p.kind === 'agent' && p.changes.instructions).toBe('Cuido do Instagram da confeitaria e pergunto antes de postar.')
    await ana.call('undoProposal', { messageId: card.id, index: 0 })
    expect((await nina()).instructions).toBe(before)
  })
})
