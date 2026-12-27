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
async function reply(said: string, settles = true): Promise<Message> {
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
  if (settles) await until(async () => proposalsOf((await msg(found!.id)).run).every((p) => !!p.state || !!p.error))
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
    const m = await reply(call('read_routines', { agent: 'lia' }))
    expect(m.text).toContain(`"id": "${resumo.id}"`)
    expect(m.text).toContain(JSON.stringify(LONG))
    expect(m.text).toContain('"enabled": true')
    expect(m.run?.steps.some((s) => s.label === 'Leu as rotinas')).toBe(true)
  })

  it("reads an agent's instructions whole, with what it has", async () => {
    const m = await reply(call('read_agent', { agent: '@lia' }))
    const lia = await agent('lia')
    expect(m.text).toContain(JSON.stringify(lia.instructions))
    expect(m.text).toContain('"handle": "@lia"')
    expect(m.text).toContain('"archived": false')
  })
})

describe('delegation limits on a proposal', () => {
  it('does not overwrite a later edit to a field omitted from a pending card', async () => {
    const old = await agent('lia')
    const channelIds = (await snap()).conversations.filter((c) => c.kind === 'channel' && c.members.includes(old.id)).map((c) => c.id)
    const m = await reply(call('propose_agent_change', { agent: 'lia', delegation_limits: { open: 20 } }), false)
    await ana.call('saveAgent', { agent: { ...old, delegationLimits: { depth: 2 } }, channelIds })
    expect(await err(ana.call('applyProposal', { messageId: m.id, index: 0 }))).toContain('limites de delegação mudaram')
    expect((await agent('lia')).delegationLimits).toEqual({ depth: 2 })
    await ana.call('saveAgent', { agent: { ...old, delegationLimits: {} }, channelIds })
  })

  it('waits for a click, survives an older client’s edit and undoes to an absent override', async () => {
    const old = await agent('lia')
    const channelIds = (await snap()).conversations.filter((c) => c.kind === 'channel' && c.members.includes(old.id)).map((c) => c.id)
    const m = await reply(call('propose_agent_change', { agent: 'lia', delegation_limits: { per_reply: 7, open: 20, depth: 3 } }), false)
    const expected = { perReply: 7, open: 20, depth: 3 }
    expect(await card(m)).toMatchObject({ kind: 'agent', changes: { delegationLimits: expected }, before: { delegationLimits: {} } })
    expect((await card(m)).state).toBeUndefined()
    expect((await agent('lia')).delegationLimits).toBeUndefined()
    await ana.call('applyProposal', { messageId: m.id, index: 0 })
    expect((await agent('lia')).delegationLimits).toEqual(expected)
    expect((await card(m)).undo?.prior?.delegationLimits).toEqual({})
    await ana.call('saveAgent', { agent: old, channelIds })
    expect((await agent('lia')).delegationLimits).toEqual(expected)
    expect(await err(ana.call('saveAgent', { agent: { ...old, delegationLimits: { depth: 9 } }, channelIds }))).toContain('inteiros')
    const reset = await reply(call('propose_agent_change', { agent: 'lia', delegation_limits: {} }), false)
    await ana.call('applyProposal', { messageId: reset.id, index: 0 })
    expect((await agent('lia')).delegationLimits).toBeUndefined()
    expect(await err(ana.call('undoProposal', { messageId: m.id, index: 0 }))).toContain('limites de delegação')
    await ana.call('undoProposal', { messageId: reset.id, index: 0 })
    expect((await agent('lia')).delegationLimits).toEqual(expected)
    await ana.call('undoProposal', { messageId: m.id, index: 0 })
    expect((await agent('lia')).delegationLimits).toBeUndefined()
  })
})

describe('B. a routine changed in place: 9h → 11h → 10h is still one routine', () => {
  const cards: Message[] = []
  it('changes the same routine each time, never a second one', async () => {
    const lia = await agent('lia')
    for (const hora of ['11:00', '10:00']) {
      const m = await reply(call('propose_routine', { replaces: resumo.id, time: hora }))
      cards.push(m)
      expect(await card(m)).toMatchObject({ kind: 'routine', replaces: resumo.id, state: 'applied', auto: true, appliedId: resumo.id })
      const mine = await routinesOf(lia.id)
      expect(mine.length).toBe(1)
      expect(mine[0]).toMatchObject({ id: resumo.id, prompt: LONG, schedule: { days: [1, 2, 3, 4, 5], time: hora }, enabled: true })
    }
  })

  it('refuses a new routine with the same name, pointing to replaces', async () => {
    const m = await reply(call('propose_routine', { agent: 'lia', name: 'Resumo dos tickets', request: 'Outro.', days: [1], time: '12:00' }))
    expect(m.text).toContain(`replaces: "${resumo.id}"`)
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
    const m = await reply(call('propose_routine', { agent: 'theo', name: 'Plantão', request: 'Veja os alertas.', days: [6], time: '08:00', off: true }))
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
    const m = await reply(call('propose_routine_action', { action: 'disable', routines: ids }))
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
    const m = await reply(call('propose_routine_action', { action: 'delete', routines: ids }))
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
    const m = await reply(call('propose_archive', { agents: ['theo', '@nina'] }))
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
    m = await reply(call('propose_agent_change', { agent: 'lia', handle: '@Lia Suporte' }))
    expect(await card(m)).toMatchObject({ kind: 'agent', agentId: lia.id, changes: { handle: 'lia-suporte' }, state: 'applied' })
    const s = await snap()
    expect(s.agents.find((a) => a.id === lia.id)?.handle).toBe('lia-suporte')
    expect(s.routines.find((r) => r.id === ask.id)?.prompt).toBe('Pergunte a @lia-suporte como estão os tickets.')
    expect(s.agents.find((a) => a.id === nina.id)?.instructions).toBe('Você escreve posts. Dúvida de suporte: @lia-suporte.')
  })

  it("can't take another agent's", async () => {
    const r = await reply(call('propose_agent_change', { agent: 'theo', handle: 'lia-suporte' }))
    expect(r.text).toContain('Já existe um agente com o @lia-suporte')
    expect((await agent('theo')).handle).toBe('theo')
  })

  it('Desfazer gives the old @handle back, and calls it again in the texts, keeping what was written since', async () => {
    const nina = await agent('nina')
    const channels = (await snap()).conversations.filter((c) => c.kind === 'channel' && c.members.includes(nina.id)).map((c) => c.id)
    await ana.call('saveAgent', { agent: { ...nina, instructions: `${nina.instructions}\nE mais isto.` }, channelIds: channels })
    await ana.call('undoProposal', { messageId: m.id })
    const s = await snap()
    expect(s.agents.find((a) => a.name === 'Lia')?.handle).toBe('lia')
    expect(s.routines.find((r) => r.name === 'Pedir à Lia')?.prompt).toBe('Pergunte a @lia como estão os tickets.')
    expect(s.agents.find((a) => a.id === nina.id)?.instructions).toBe('Você escreve posts. Dúvida de suporte: @lia.\nE mais isto.')
    expect((await card(m)).state).toBe('undone')
    await ana.call('saveAgent', { agent: { ...(await agent('nina')), instructions: 'Você escreve posts. Dúvida de suporte: @lia.' }, channelIds: channels })
  })
})

describe('G. skills on and off through propose_agent_change, end to end', () => {
  it('takes an agent off a skill and Desfazer puts it back', async () => {
    const [lia, theo] = [await agent('lia'), await agent('theo')]
    const k = await ana.call<{ id: string }>('saveSkill', { skill: { name: 'triagem', description: 'Quando chegar um ticket', body: 'Separe por prioridade.', agents: [lia.id, theo.id] } })
    const m = await reply(call('propose_agent_change', { agent: 'lia', skills: [{ skill: 'triagem', on: false }] }))
    expect(await card(m)).toMatchObject({ kind: 'agent', skills: [{ skillId: k.id, on: false }], state: 'applied' })
    const skills = async (): Promise<string[]> => ((await ana.call<{ skills: { id: string; agents: string[] }[] }>('snapshot')).skills.find((x) => x.id === k.id)?.agents ?? []).sort()
    expect(await skills()).toEqual([theo.id])
    // read_agent shows it.
    expect((await reply(call('read_agent', { agent: 'lia' }))).text).not.toContain('"triagem"')
    await ana.call('undoProposal', { messageId: m.id })
    expect(await skills()).toEqual([lia.id, theo.id].sort())
  })
})

describe('H. several changes in one reply that touch the same @handle', () => {
  const lia = (): Promise<Agent> => agent('lia')
  const ninaSays = async (): Promise<string> => (await snap()).agents.find((a) => a.name === 'Nina')!.instructions
  it('1. one agent takes the @ another one leaves earlier in the same reply, and Desfazer tudo gives both back', async () => {
    const [l, t] = [await lia(), await agent('theo')]
    const m = await reply([call('propose_agent_change', { agent: 'lia', handle: 'lia-velha' }), call('propose_agent_change', { agent: 'theo', handle: 'lia' })].join('\n'))
    expect(proposalsOf(m.run).map((p) => p.state)).toEqual(['applied', 'applied'])
    let s = await snap()
    expect([s.agents.find((a) => a.id === l.id)?.handle, s.agents.find((a) => a.id === t.id)?.handle]).toEqual(['lia-velha', 'lia'])
    const out = await ana.call<{ failed: unknown[] }>('undoProposals', { messageId: m.id })
    expect(out.failed).toEqual([])
    s = await snap()
    expect([s.agents.find((a) => a.id === l.id)?.handle, s.agents.find((a) => a.id === t.id)?.handle]).toEqual(['lia', 'theo'])
  })

  it('1. two agents trading their @s is refused on the proposal, saying how', async () => {
    const m = await reply([call('propose_agent_change', { agent: 'lia', handle: 'theo' }), call('propose_agent_change', { agent: 'theo', handle: 'lia' })].join('\n'))
    expect(proposalsOf(m.run)).toEqual([])
    expect(m.text).toContain('@ provisório')
    expect([(await lia()).handle, (await agent('theo')).handle]).toEqual(['lia', 'theo'])
  })

  for (const order of ['rename first', 'instructions first'] as const) {
    it(`2. a rename and new instructions for another agent that call the old @ (${order}): they call the new one, and each card undoes`, async () => {
      const before = await ninaSays()
      const lines = [call('propose_agent_change', { agent: 'lia', handle: 'lia-suporte' }), call('propose_agent_change', { agent: 'nina', instructions: 'Você escreve posts. Dúvida: fale com @lia.' })]
      const m = await reply((order === 'rename first' ? lines : [...lines].reverse()).join('\n'))
      expect(proposalsOf(m.run).map((p) => p.state)).toEqual(['applied', 'applied'])
      expect(await ninaSays()).toBe('Você escreve posts. Dúvida: fale com @lia-suporte.')
      const rename = proposalsOf(m.run).findIndex((p) => p.kind === 'agent' && !!p.changes.handle)
      // The rename alone first: Nina's new instructions call @lia again; then her card.
      await ana.call('undoProposal', { messageId: m.id, index: rename })
      expect((await lia()).handle).toBe('lia')
      expect(await ninaSays()).toBe('Você escreve posts. Dúvida: fale com @lia.')
      await ana.call('undoProposal', { messageId: m.id, index: 1 - rename })
      expect(await ninaSays()).toBe(before)
    })
  }

  it('2. Desfazer tudo on a rename and new instructions gives everything back', async () => {
    const before = await ninaSays()
    const m = await reply([call('propose_agent_change', { agent: 'lia', handle: 'lia-suporte' }), call('propose_agent_change', { agent: 'nina', instructions: 'Fale com @lia.' })].join('\n'))
    const out = await ana.call<{ failed: unknown[] }>('undoProposals', { messageId: m.id })
    expect(out.failed).toEqual([])
    expect([(await lia()).handle, await ninaSays()]).toEqual(['lia', before])
  })

  it('3. a rename and a change to a routine that calls the old @: both go in, and Desfazer tudo gives it back', async () => {
    const ask = (await snap()).routines.find((r) => r.name === 'Pedir à Lia')!
    const m = await reply([call('propose_agent_change', { agent: 'lia', handle: 'lia-suporte' }), call('propose_routine', { replaces: ask.id, time: '11:00', request: 'Pergunte a @lia de novo.' })].join('\n'))
    expect(proposalsOf(m.run).map((p) => [p.state, p.error])).toEqual([['applied', undefined], ['applied', undefined]])
    expect((await snap()).routines.find((r) => r.id === ask.id)).toMatchObject({ prompt: 'Pergunte a @lia-suporte de novo.', schedule: { time: '11:00' } })
    const out = await ana.call<{ failed: unknown[] }>('undoProposals', { messageId: m.id })
    expect(out.failed).toEqual([])
    expect((await snap()).routines.find((r) => r.id === ask.id)).toMatchObject({ prompt: ask.prompt, schedule: ask.schedule })
    expect((await lia()).handle).toBe('lia')
  })

  it('4. a rename leaves when a routine runs next as it was', async () => {
    const ask = (await snap()).routines.find((r) => r.name === 'Pedir à Lia')!
    const m = await reply(call('propose_agent_change', { agent: 'lia', handle: 'lia-suporte' }))
    expect((await snap()).routines.find((r) => r.id === ask.id)).toMatchObject({ prompt: 'Pergunte a @lia-suporte como estão os tickets.', nextAt: ask.nextAt })
    await ana.call('undoProposal', { messageId: m.id })
    expect((await snap()).routines.find((r) => r.id === ask.id)).toMatchObject({ prompt: ask.prompt, nextAt: ask.nextAt })
  })
})

describe('I. Desfazer and archived agents', () => {
  it('5. a routine changed in place, or turned off, comes back off when its agent was archived since', async () => {
    const nina = await agent('nina')
    const r = await routine(nina.id, 'Item cinco', 'Faça o item cinco.')
    const changed = await reply(call('propose_routine', { replaces: r.id, time: '13:00' }))
    const other = await routine(nina.id, 'Item seis', 'Faça o item seis.')
    const off = await reply(call('propose_routine_action', { action: 'disable', routines: [other.id] }))
    await ana.call('archiveAgent', { id: nina.id, archived: true })
    await ana.call('undoProposal', { messageId: changed.id })
    await ana.call('undoProposal', { messageId: off.id })
    const s = await snap()
    expect(s.routines.find((x) => x.id === r.id)).toMatchObject({ schedule: { time: '09:00' }, enabled: false })
    expect(s.routines.find((x) => x.id === other.id)).toMatchObject({ enabled: false })
    await ana.call('archiveAgent', { id: nina.id, archived: false })
  })

  it('6. Desfazer on an archive turns back on only routines no one changed since, refusing otherwise', async () => {
    const nina = await agent('nina')
    for (const x of await routinesOf(nina.id)) if (!x.enabled) await ana.call('saveRoutine', { routine: { ...x, enabled: true } })
    const m = await reply(call('propose_archive', { agents: ['nina'] }))
    expect(await card(m)).toMatchObject({ state: 'applied' })
    const posts = (await routinesOf(nina.id)).find((x) => x.name === 'Posts')!
    // Someone brings Nina back by hand, changes a routine, and archives her again.
    await ana.call('archiveAgent', { id: nina.id, archived: false })
    await ana.call('saveRoutine', { routine: { ...posts, prompt: 'Escreva os posts da semana.', enabled: false } })
    await ana.call('archiveAgent', { id: nina.id, archived: true })
    expect(await err(ana.call('undoProposal', { messageId: m.id }))).toContain('“Posts” mudou depois disso')
    expect((await agent('nina')).archived).toBe(true)
    // Brought back by hand again: the card has nothing of hers to turn on, and goes.
    await ana.call('archiveAgent', { id: nina.id, archived: false })
    await ana.call('undoProposal', { messageId: m.id })
    expect((await routinesOf(nina.id)).find((x) => x.name === 'Posts')?.enabled).toBe(false)
    expect((await card(m)).state).toBe('undone')
  })
})

describe('J. a routine by a name the agent got meanwhile', () => {
  it('7. a card for a new routine is refused when one by that name was made by hand before it was applied', async () => {
    await ana.call('updateSettings', { patch: { tucaApplyNow: false } })
    const theo = await agent('theo')
    const m = await reply(call('propose_routine', { agent: 'theo', name: 'Relatório', request: 'Faça o relatório.', days: [5], time: '17:00' }), false)
    expect((await card(m)).state).toBeUndefined()
    await routine(theo.id, 'relatório', 'Feito à mão.')
    expect(await err(ana.call('applyProposal', { messageId: m.id, index: 0 }))).toContain('Theo já tem a rotina “relatório”')
    expect((await routinesOf(theo.id)).filter((r) => r.name.toLowerCase() === 'relatório').length).toBe(1)
    await ana.call('updateSettings', { patch: { tucaApplyNow: null } })
  })
})
