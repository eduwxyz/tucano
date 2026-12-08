// The Tuca changing what exists, over the real core with fake engines: he reads the routines and an
// agent whole; a routine he changes is changed in place (9h → 11h → 10h leaves one routine, not three);
// one can be made off; routines are deleted or turned on and off at once; agents are archived at once;
// an agent gets a new @handle, with what called the old one following it. Each applies when his reply
// ends, and Desfazer puts back exactly what was there: a deleted routine with its id, a routine as it
// was, the routines an archive turned off, the old @handle and the texts that called it.
// One core for the whole file: the describes run in order and build on each other.
import { rmSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Message, Proposal, Routine } from '../src/shared/types'
import { proposalsOf } from '../src/shared/types'
import { bootCore, type Client, type TestCore } from './helpers/core'

vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

let core: TestCore
let ana: Client
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)
const until = async (ok: () => boolean | Promise<boolean>, ms = 20_000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}
type Snap = { agents: Agent[]; conversations: Conversation[]; messages: Message[]; routines: Routine[] }
const err = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e: Error) => e.message)
const snap = (): Promise<Snap> => ana.call<Snap>('snapshot')
const msg = async (id: string): Promise<Message> => (await snap()).messages.find((m) => m.id === id)!
const agent = async (handle: string): Promise<Agent> => (await snap()).agents.find((a) => a.handle === handle)!
const routinesOf = async (agentId: string): Promise<Routine[]> => (await snap()).routines.filter((r) => r.agentId === agentId)
const card = async (m: Message): Promise<Proposal> => proposalsOf((await msg(m.id)).run)[0]!
const call = (tool: string, args: Record<string, unknown>): string => `chame ${tool} com ${JSON.stringify(args)}`

let tuca: string
// The Tuca's reply to what was just said, once it's done and what it proposed went in.
async function reply(said: string): Promise<Message> {
  const before = new Set((await snap()).messages.filter((m) => m.conversationId === tuca).map((m) => m.id))
  await ana.call('sendMessage', { conversationId: tuca, text: said })
  let found: Message | undefined
  await until(async () => {
    found = (await snap()).messages.find((m) => m.conversationId === tuca && !before.has(m.id) && m.author.kind === 'agent' && m.run?.status === 'done')
    return !!found
  }).catch(async (e: Error) => {
    throw new Error(`${e.message}: ${JSON.stringify((await snap()).messages.filter((m) => m.conversationId === tuca).map((m) => [m.author.kind, m.text.slice(0, 60), m.run?.status, m.run?.error, m.run?.steps.map((x) => [x.label, x.status, x.detail?.slice(0, 80)])]))}`)
  })
  // What it proposed settles as the reply ends.
  await until(async () => proposalsOf((await msg(found!.id)).run).every((p) => !!p.state || !!p.error))
  return msg(found!.id)
}
async function routine(agentId: string, name: string, prompt: string, extra: Partial<Routine> = {}): Promise<Routine> {
  const conversationId = await ana.call<string>('openDm', { agentId })
  return ana.call<Routine>('saveRoutine', { routine: { name, agentId, conversationId, prompt, schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }, enabled: true, ...extra } })
}

beforeAll(async () => {
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  tuca = (await ana.call<{ conversationId: string }>('ensureTuca', {})).conversationId
  // A first exchange, as a person starts: until the core is all up, a reply may fail on the network check.
  await until(async () => {
    const before = (await snap()).messages.filter((m) => m.conversationId === tuca).length
    await ana.call('sendMessage', { conversationId: tuca, text: 'oi' })
    let last: Message | undefined
    await until(async () => {
      last = (await snap()).messages.filter((m) => m.conversationId === tuca).slice(before).find((m) => m.author.kind === 'agent' && !!m.run && m.run.status !== 'working')
      return !!last
    })
    return last!.run!.status === 'done'
  }, 25_000)
}, 30_000)
afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  try { rmSync(core.dataDir, { recursive: true, force: true }) } catch {} // Windows: still open
  expect(crashes).toEqual([])
})

const LONG = `Leia os tickets novos do dia.\n${'Separe por prioridade e escreva um resumo curto. '.repeat(6)}\nFIM DO PEDIDO`
let resumo: Routine

describe('A. he reads what exists, whole', () => {
  it('lists the routines with their ids and the request uncut', async () => {
    const lia = await agent('lia')
    resumo = await routine(lia.id, 'Resumo dos tickets', LONG)
    const m = await reply(call('ler_rotinas', { agente: 'lia' }))
    expect(m.text).toContain(`"id": "${resumo.id}"`)
    expect(m.text).toContain(JSON.stringify(LONG))
    expect(m.text).toContain('"ligada": true')
    expect(m.run?.steps.some((s) => s.label === 'Leu as rotinas')).toBe(true)
  })

  it("reads an agent's instructions whole, with what it has", async () => {
    const m = await reply(call('ler_agente', { agente: '@lia' }))
    const lia = await agent('lia')
    expect(m.text).toContain(JSON.stringify(lia.instructions))
    expect(m.text).toContain('"handle": "@lia"')
    expect(m.text).toContain('"arquivado": false')
  })
})

describe('B. a routine changed in place: 9h → 11h → 10h is still one routine', () => {
  const cards: Message[] = []
  it('changes the same routine each time, never a second one', async () => {
    const lia = await agent('lia')
    for (const hora of ['11:00', '10:00']) {
      const m = await reply(call('propor_rotina', { substitui: resumo.id, hora }))
      cards.push(m)
      expect(await card(m)).toMatchObject({ kind: 'routine', replaces: resumo.id, state: 'applied', auto: true, appliedId: resumo.id })
      const mine = await routinesOf(lia.id)
      expect(mine.length).toBe(1)
      expect(mine[0]).toMatchObject({ id: resumo.id, prompt: LONG, schedule: { days: [1, 2, 3, 4, 5], time: hora }, enabled: true })
    }
  })

  it('refuses a new routine with the same name, pointing to substitui', async () => {
    const m = await reply(call('propor_rotina', { agente: 'lia', nome: 'Resumo dos tickets', pedido: 'Outro.', dias: [1], hora: '12:00' }))
    expect(m.text).toContain(`substitui: "${resumo.id}"`)
    expect(proposalsOf(m.run).length).toBe(0)
    expect((await routinesOf(resumo.agentId)).length).toBe(1)
  })

  it('Desfazer puts back the routine as it was, the latest change first', async () => {
    // The 11h card can't go back while the 10h one stands on top of it.
    expect(await err(ana.call('undoProposal', { messageId: cards[0]!.id }))).toContain('mudou depois disso')
    await ana.call('undoProposal', { messageId: cards[1]!.id })
    expect((await snap()).routines.find((r) => r.id === resumo.id)?.schedule).toEqual({ days: [1, 2, 3, 4, 5], time: '11:00' })
    await ana.call('undoProposal', { messageId: cards[0]!.id })
    const back = (await snap()).routines.find((r) => r.id === resumo.id)!
    expect(back).toMatchObject({ name: resumo.name, prompt: LONG, schedule: resumo.schedule, enabled: true, conversationId: resumo.conversationId })
    expect((await card(cards[0]!)).state).toBe('undone')
  })
})

describe('C. a routine made off', () => {
  it('is made, off, and goes with Desfazer', async () => {
    const theo = await agent('theo')
    const m = await reply(call('propor_rotina', { agente: 'theo', nome: 'Plantão', pedido: 'Veja os alertas.', dias: [6], hora: '08:00', desligada: true }))
    const made = (await routinesOf(theo.id)).find((r) => r.name === 'Plantão')!
    expect(made).toMatchObject({ enabled: false })
    expect(made.nextAt).toBeUndefined()
    await ana.call('undoProposal', { messageId: m.id })
    expect((await routinesOf(theo.id)).some((r) => r.name === 'Plantão')).toBe(false)
  })
})

describe('D. routines deleted or turned on and off at once', () => {
  let ids: string[] = []
  it('turns several off on one card, and Desfazer turns them back on', async () => {
    const nina = await agent('nina')
    ids = [(await routine(nina.id, 'Posts', 'Escreva os posts.')).id, (await routine(nina.id, 'Revisão', 'Revise os posts.')).id, (await routine(nina.id, 'Métricas', 'Veja as métricas.', { enabled: false })).id]
    const m = await reply(call('propor_rotinas', { acao: 'desligar', rotinas: ids }))
    // Only the ones on were on the card.
    expect(await card(m)).toMatchObject({ kind: 'routines', action: 'disable', ids: ids.slice(0, 2), state: 'applied' })
    expect((await routinesOf(nina.id)).every((r) => !r.enabled)).toBe(true)
    await ana.call('undoProposal', { messageId: m.id })
    const after = await routinesOf(nina.id)
    expect(ids.map((id) => after.find((r) => r.id === id)?.enabled)).toEqual([true, true, false])
  })

  it('deletes several at once, and Desfazer brings them back as they were, with their ids', async () => {
    const nina = await agent('nina')
    const before = await routinesOf(nina.id)
    const m = await reply(call('propor_rotinas', { acao: 'apagar', rotinas: ids }))
    expect(await card(m)).toMatchObject({ kind: 'routines', action: 'delete', state: 'applied' })
    expect(await routinesOf(nina.id)).toEqual([])
    await ana.call('undoProposal', { messageId: m.id })
    const back = await routinesOf(nina.id)
    for (const r of before) expect(back.find((x) => x.id === r.id)).toMatchObject({ name: r.name, prompt: r.prompt, schedule: r.schedule, enabled: r.enabled, conversationId: r.conversationId })
    expect(back.length).toBe(before.length)
  })
})

describe('E. agents archived at once', () => {
  it('archives several on one card, turning their routines off', async () => {
    const [theo, nina] = [await agent('theo'), await agent('nina')]
    const m = await reply(call('propor_arquivar', { agentes: ['theo', '@nina'] }))
    expect(await card(m)).toMatchObject({ kind: 'archive', agentIds: [theo.id, nina.id], state: 'applied' })
    expect([(await agent('theo')).archived, (await agent('nina')).archived]).toEqual([true, true])
    expect((await routinesOf(nina.id)).every((r) => !r.enabled)).toBe(true)
    // Desfazer brings both back, and the routines that were on.
    await ana.call('undoProposal', { messageId: m.id })
    expect([(await agent('theo')).archived, (await agent('nina')).archived]).toEqual([false, false])
    const back = await routinesOf(nina.id)
    expect(['Posts', 'Revisão', 'Métricas'].map((n) => back.find((r) => r.name === n)?.enabled)).toEqual([true, true, false])
  })
})

describe('F. a new @handle', () => {
  let m: Message
  it('changes it, and the routines and instructions that called the old one call the new one', async () => {
    const [lia, theo, nina] = [await agent('lia'), await agent('theo'), await agent('nina')]
    const ask = await routine(theo.id, 'Pedir à Lia', 'Pergunte a @lia como estão os tickets.')
    const channels = (await snap()).conversations.filter((c) => c.kind === 'channel' && c.members.includes(nina.id)).map((c) => c.id)
    await ana.call('saveAgent', { agent: { ...nina, instructions: 'Você escreve posts. Dúvida de suporte: @lia.' }, channelIds: channels })
    m = await reply(call('propor_ajuste', { agente: 'lia', handle: '@Lia Suporte' }))
    expect(await card(m)).toMatchObject({ kind: 'agent', agentId: lia.id, changes: { handle: 'lia-suporte' }, state: 'applied' })
    const s = await snap()
    expect(s.agents.find((a) => a.id === lia.id)?.handle).toBe('lia-suporte')
    expect(s.routines.find((r) => r.id === ask.id)?.prompt).toBe('Pergunte a @lia-suporte como estão os tickets.')
    expect(s.agents.find((a) => a.id === nina.id)?.instructions).toBe('Você escreve posts. Dúvida de suporte: @lia-suporte.')
  })

  it("can't take another agent's", async () => {
    const r = await reply(call('propor_ajuste', { agente: 'theo', handle: 'lia-suporte' }))
    expect(r.text).toContain('Já existe um agente com o @lia-suporte')
    expect((await agent('theo')).handle).toBe('theo')
  })

  it('Desfazer is refused while a text it rewrote changed since, then gives the old @handle and the texts back', async () => {
    const nina = await agent('nina')
    const channels = (await snap()).conversations.filter((c) => c.kind === 'channel' && c.members.includes(nina.id)).map((c) => c.id)
    await ana.call('saveAgent', { agent: { ...nina, instructions: `${nina.instructions}\nE mais isto.` }, channelIds: channels })
    expect(await err(ana.call('undoProposal', { messageId: m.id }))).toContain('alguém mudou as instruções de Nina')
    await ana.call('saveAgent', { agent: { ...nina }, channelIds: channels })
    await ana.call('undoProposal', { messageId: m.id })
    const s = await snap()
    expect(s.agents.find((a) => a.name === 'Lia')?.handle).toBe('lia')
    expect(s.routines.find((r) => r.name === 'Pedir à Lia')?.prompt).toBe('Pergunte a @lia como estão os tickets.')
    expect(s.agents.find((a) => a.id === nina.id)?.instructions).toBe('Você escreve posts. Dúvida de suporte: @lia.')
    expect((await card(m)).state).toBe('undone')
  })
})

describe('G. skills on and off through propor_ajuste, end to end', () => {
  it('takes an agent off a skill and Desfazer puts it back', async () => {
    const [lia, theo] = [await agent('lia'), await agent('theo')]
    const k = await ana.call<{ id: string }>('saveSkill', { skill: { name: 'triagem', description: 'Quando chegar um ticket', body: 'Separe por prioridade.', agents: [lia.id, theo.id] } })
    const m = await reply(call('propor_ajuste', { agente: 'lia', skills: [{ skill: 'triagem', on: false }] }))
    expect(await card(m)).toMatchObject({ kind: 'agent', skills: [{ skillId: k.id, on: false }], state: 'applied' })
    const skills = async (): Promise<string[]> => ((await ana.call<{ skills: { id: string; agents: string[] }[] }>('snapshot')).skills.find((x) => x.id === k.id)?.agents ?? []).sort()
    expect(await skills()).toEqual([theo.id])
    // ler_agente shows it.
    expect((await reply(call('ler_agente', { agente: 'lia' }))).text).not.toContain('"triagem"')
    await ana.call('undoProposal', { messageId: m.id })
    expect(await skills()).toEqual([lia.id, theo.id].sort())
  })
})
