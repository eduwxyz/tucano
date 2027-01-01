import { testDir } from './helpers/temp'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { COMPUTADOR } from '../src/shared/actions'
import type { CoreEvent } from '../src/shared/rpc'
import type { Agent, EngineId, Message, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway, textResult } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { exportTeam, importTeam } from '../src/core/team'
import { People } from '../src/core/people'

const ready = { installed: true, loggedIn: true }
const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id[0]!.toUpperCase() + id.slice(1), handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })

function counted(engine: Engine): Engine & { turns: Turn[] } {
  const turns: Turn[] = []
  return { id: engine.id, turns, run: (t) => (turns.push(t), engine.run(t)) }
}

let db: Db
let events: CoreEvent[]
let settings: Settings
let gateway: Gateway
let claude: ReturnType<typeof counted>
let codex: ReturnType<typeof counted>

function runner(): Runner {
  // "quebre de vez": Clara's reply fails on something that doesn't pass by itself (no waiting to try again).
  const fake = fakeEngine('claude', { delayMs: 1 })
  claude = counted({ id: 'claude', run: (t) => (t.system.includes('Você é Clara') && /quebre de vez/.test(t.prompt) ? (async function* () { yield { type: 'error' as const, message: 'quebrou' } })() : fake.run(t)) })
  codex = counted(fakeEngine('codex', { delayMs: 1 }))
  const engines: Record<EngineId, Engine> = { claude, codex, opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
  return new Runner({ db, engines, settings: async () => settings, emit: (e) => events.push(e), workDir: testDir('ad-work-'), gateway })
}

// What I wrote in a conversation, and the thread under it where whoever I asked closes the subject.
const mine = (conversationId: string): Message[] => db.messages().filter((m) => m.conversationId === conversationId && m.author.kind === 'person')
const under = (root: Message): Message[] => db.messages().filter((m) => m.threadId === root.id)
// The DM of an agent with me, where what it's asked lands when it isn't in the conversation that asked.
const dmOf = (id: string): string => db.conversations().find((c) => c.kind === 'dm' && c.name === id)?.id ?? 'none'
const by = (id: string, conversationId?: string): Message[] => db.messages().filter((m) => m.author.kind === 'agent' && m.author.id === id && (!conversationId || m.conversationId === conversationId))
const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  for (const end = Date.now() + ms; !ok(); ) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((r) => setTimeout(r, 10))
  }
}

// orion (on Codex) ← clara, bento; bento ← nico. Orion is in no channel: I talk to it in its DM.
beforeEach(async () => {
  db = new Db(join(testDir('ad-db-'), 'test.db'))
  events = []
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memory: 'auto', chainDepth: 3 } as unknown as Settings
  db.saveAgent(agent('orion', { modelId: 'gpt-5.6-luna' }))
  db.saveAgent(agent('clara', { reportsTo: 'orion' }))
  db.saveAgent(agent('bento', { reportsTo: 'orion' }))
  db.saveAgent(agent('nico', { reportsTo: 'bento' }))
  db.saveAgent(agent('solo'))
  db.createConversation({ id: 'dm', kind: 'dm', name: 'orion', members: ['orion'] })
  db.createConversation({ id: 'clientes', kind: 'channel', name: 'clientes', topic: 'Suporte e e-mails', members: ['clara'] })
  db.createConversation({ id: 'vendas', kind: 'channel', name: 'vendas', members: ['clara'] })
  db.createConversation({ id: 'eng', kind: 'channel', name: 'engenharia', members: ['bento', 'nico'] })
  gateway = new Gateway()
  await gateway.start()
  return async () => { await gateway.stop(); db.close() }
})

describe('work handed down the tree', () => {
  it('keeps what counts as finished out of the conversation: only whoever does it reads it', async () => {
    const { askMessage, askTask, parseAsk } = await import('../src/core/delegations')
    const ask = parseAsk({ to: 'clara', request: 'responda o Gabriel', done_when: 'rascunho pronto pra revisar.' })
    if ('error' in ask) throw new Error(ask.error)
    const said = askMessage(agent('clara'), ask)
    expect(said).toBe('@clara, um pedido:\n\nresponda o Gabriel')
    expect(askTask(agent('orion'), 'Edu', ask.done)).toContain('Conta como terminado: rascunho pronto pra revisar.')
    expect(askTask(agent('orion'), 'Edu')).not.toContain('Conta como terminado')
  })

  it('keeps who an agent answers to', () => {
    expect(db.agent('clara')?.reportsTo).toBe('orion')
    expect(db.agent('orion')?.reportsTo).toBeUndefined()
    db.saveAgent({ ...db.agent('clara')!, reportsTo: undefined })
    expect(db.agent('clara')?.reportsTo).toBeUndefined()
  })

  it('takes who answers to whom along in a team file', () => {
    const other = new Db(join(testDir('ad-db-'), 'other.db'))
    importTeam(other, exportTeam(db), 1000)
    const id = (handle: string): string | undefined => other.agents().find((a) => a.handle === handle)?.id
    const boss = (handle: string): string | undefined => other.agents().find((a) => a.handle === handle)?.reportsTo
    expect(boss('clara')).toBe(id('orion'))
    expect(boss('nico')).toBe(id('bento'))
    expect(boss('orion')).toBeUndefined()
    expect(boss('solo')).toBeUndefined()
    other.close()
  })

  it('takes the result card back in words to whoever asked, who does not see it drawn', async () => {
    const r = runner()
    const plain = claude.run
    claude.run = (t) =>
      t.system.includes('Você é Clara')
        ? (async function* () {
            yield { type: 'web' as const, action: 'search' as const, detail: 'preço do bolo' }
            await callTool(t.mcpUrl!, 'deliver_result', { title: 'Preço do bolo', state: 'done', proof: { ran: 'preço do bolo' }, rows: [{ label: 'Valor', value: 'R$ 145' }] })
            yield { type: 'done' as const, text: 'Achei.', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
          })()
        : plain(t)
    await r.send('dm', 'delegue a clara: ache o preço')
    await r.idle()
    expect(by('clara').at(-1)?.run?.result).toMatchObject({ title: 'Preço do bolo' })
    const back = codex.turns.at(-1)!
    expect(back.prompt).toContain('Valor: R$ 145')
  })

  it('opens a thread in the DM of whoever does it, when they are not in the conversation, and brings the answer back to where it was asked', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: responda o Fulano')
    await r.idle()

    // In Clara's DM with me: the request in Orion's name, and Clara's answer in its thread.
    const clara = dmOf('clara')
    expect(db.conversation(clara)).toMatchObject({ members: ['clara'], owner: db.ownerId() })
    expect(by('orion', 'clientes')).toEqual([])
    const [root] = by('orion', clara)
    expect(root?.text).toBe('@clara, um pedido:\n\nresponda o Fulano')
    const [answer] = by('clara', clara)
    expect(answer).toMatchObject({ threadId: root!.id, run: { status: 'done' } })
    const [asked] = mine('dm')
    const d = db.delegationAt(root!.id)!
    // What it ends with goes back to the thread of what I asked.
    expect(d).toMatchObject({ from: 'orion', to: 'clara', state: 'done', told: true, originConversationId: 'dm', originThreadId: asked!.id, result: answer!.id })
    expect(root?.run?.delegation).toEqual({ id: d.id, to: 'clara', conversationId: clara, rootId: root!.id })

    // In the DM: Orion's reply that asked, with no text (the line under my message says whom it asked and
    // how it stands), and Orion closing the subject, both in the thread of my message. Nothing in Clara's name.
    const dm = db.messages().filter((m) => m.conversationId === 'dm' && m.author.kind === 'agent')
    expect(dm.map((m) => (m.author as { id: string }).id)).toEqual(['orion', 'orion'])
    expect(dm[0]).toMatchObject({ text: '', run: { delegations: [root!.run!.delegation] } })
    // The reply that asked moved into the thread of my message: the subject lives there.
    expect(dm[0]?.threadId).toBe(asked!.id)
    expect(dm[0]?.run?.steps.map((s) => s.label)).toContain('Pediu a Clara')
    expect(dm[1]).toMatchObject({ threadId: asked!.id, text: 'Pronto: o time terminou o que pedi.' })
    expect(db.messages().some((m) => m.conversationId === 'dm' && m.author.kind === 'system')).toBe(false)
    // Clara was told whose request it is; Orion, what came back, by which code, with her answer itself.
    expect(claude.turns[0]?.prompt).toContain('é um pedido de Orion, a quem você responde')
    expect(codex.turns[1]?.prompt).toContain(`- [${d.id.slice(0, 8)}] Clara, DM: terminou. O que respondeu:\n  > ${answer!.text.split('\n')[0]}`)
    expect(codex.turns[0]?.prompt).toContain('Depois de pedir, encerre sem texto')
  })

  it.each(['dm', 'channel'] as const)('scopes open requests to the current message in a no-threads %s', async (kind) => {
    db.createConversation({ id: 'flat', kind, name: kind === 'dm' ? 'orion-flat' : 'studio', members: ['orion'] })
    const r = runner()
    await r.send('flat', 'delegue a clara: desenhe a tocha RPG-ITEM-OLD')
    await r.idle()
    const [item] = db.liveDelegations(0)
    expect(item).toMatchObject({ state: 'done', told: true, originThreadId: mine('flat')[0]!.id })
    expect(db.message(item!.result!)).toMatchObject({ run: { status: 'done' } })
    db.saveDelegation({ ...item!, state: 'open', told: false, endedAt: undefined, result: undefined })

    const start = codex.turns.length
    await r.send('flat', 'delegue a clara: desenhe o mapa MAPA-NOVO')
    await r.idle()
    const mapTurn = `${codex.turns[start]!.system}\n${codex.turns[start]!.prompt}`
    // The old request isn't one of this message's open requests (what made it go out again)…
    const going = mapTurn.split('Pedidos seus em aberto')[1]?.split('\n\n')[0] ?? ''
    expect(going).not.toContain(item!.id.slice(0, 8))
    // …only listed apart, for when the person brings it up (to cancel it, say).
    expect(mapTurn).toContain('Outros pedidos seus ainda abertos nesta conversa, de outro assunto')
    expect(db.liveDelegations(0).filter((d) => d.originConversationId === 'flat')).toHaveLength(2)
    expect(db.openDelegationsFrom('orion', 'flat', mine('flat')[0]!.id)).toEqual([expect.objectContaining({ id: item!.id })])
    expect(db.openDelegationsFrom('orion', 'flat', mine('flat')[1]!.id)).toEqual([])
  })

  it('shows an agent its team, and no team to one with nobody below', async () => {
    const r = runner()
    await r.send('dm', 'oi')
    db.createConversation({ id: 'ds', kind: 'dm', name: 'solo', members: ['solo'] })
    await r.send('ds', 'oi')
    await r.idle()
    const orion = codex.turns[0]!.prompt
    expect(orion).toContain('## Seu time')
    expect(orion).toContain('- @clara · Clara')
    expect(orion).toContain('canais: #clientes (Suporte e e-mails), #vendas')
    expect(orion).toMatch(/- @nico · Nico.*abaixo de Bento/)
    expect(claude.turns[0]!.prompt).not.toContain('## Seu time')
  })

  it('tells whoever asked once, when everything asked from there has come back', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: responda o Fulano\ndelegue a bento: veja o checkout')
    await r.idle()
    expect(db.openDelegations()).toEqual([])
    expect(by('orion', 'dm')).toHaveLength(2)
    expect(by('orion', 'dm')[0]?.run?.delegations).toHaveLength(2)
    expect(by('orion', 'dm')[1]?.threadId).toBe(mine('dm')[0]!.id)
    expect(by('clara', 'dm')).toHaveLength(0)
    expect(by('bento', 'dm')).toHaveLength(0)
    expect(codex.turns.at(-1)?.prompt).toMatch(/Clara, DM: terminou[\s\S]*Bento, DM: terminou/)
  })

  it('reaches anyone below, not only the next level, and the channel named', async () => {
    const r = runner()
    await r.send('dm', 'delegue a nico: arrume o leitor de QR\ndelegue a clara em #vendas: fale com o Gabriel')
    await r.idle()
    expect(by('orion', dmOf('nico'))[0]?.text).toContain('@nico, um pedido')
    expect(by('nico', dmOf('nico'))).toHaveLength(1)
    expect(by('orion', 'vendas')[0]?.text).toContain('fale com o Gabriel')
    expect(by('clara', 'vendas')).toHaveLength(1)
    expect(by('clara', 'clientes')).toHaveLength(0)
  })

  it('delivers in the DM of an agent that is in no channel, making it when there is none', async () => {
    db.saveAgent(agent('duda', { reportsTo: 'orion' }))
    const r = runner()
    await r.send('dm', 'delegue a duda: diga o que você pode fazer')
    await r.idle()
    const made = db.conversations().find((c) => c.kind === 'dm' && c.name === 'duda')!
    expect(made).toMatchObject({ members: ['duda'] })
    expect(events.some((e) => e.type === 'conversation' && e.conversation.id === made.id)).toBe(true)
    // The request is a thread there, in Orion's name, and Duda answers in it.
    const asked = by('orion', made.id)[0]!
    expect(asked.text).toContain('@duda, um pedido')
    expect(by('duda', made.id)[0]?.threadId).toBe(asked.id)
    // The answer comes back to whoever asked, saying where the work was done.
    expect(codex.turns.at(-1)?.prompt).toMatch(/Duda, DM: terminou/)
    expect(db.openDelegations()).toEqual([])
    // A second request goes to the same DM; a channel it isn't in still can't be named.
    await r.send('dm', 'delegue a duda: e mais isto')
    await r.idle()
    expect(db.conversations().filter((c) => c.kind === 'dm' && c.name === 'duda')).toHaveLength(1)
    await r.send('dm', 'delegue a duda em #vendas: qualquer coisa')
    await r.idle()
    expect(by('orion', 'dm').some((m) => m.text.includes('Duda não está em "vendas", nem em canal nenhum.'))).toBe(true)
  })

  it('does not hold the answers back for a request that waits on an approval of mine', async () => {
    const r = runner()
    // Nico takes 8 s, not 2: the wait for Clara below gives up at 5 s, so his work has to outlast that on
    // any runner. With 2 s of head start a loaded shard had him finished before Clara's answer landed, the
    // sweep found nothing open to wait on, and it reported him as done instead of held at an approval.
    await r.send('dm', 'delegue a clara: fale com o Gabriel\ndelegue a nico: demore 8 s')
    await until(() => db.liveDelegations(0).some((d) => d.to === 'clara' && d.state === 'done'))
    // Clara is done, Nico still at it: Orion waits to tell it all at once.
    expect(by('orion', 'dm')).toHaveLength(1)
    // The fixture, not the behaviour: if Nico has already finished there is nothing parked to tell apart.
    expect(db.openDelegations().some((d) => d.to === 'nico')).toBe(true)
    // Nico's reply stops at an approval. That is mine to give, whenever: Clara's answer shouldn't sit behind it.
    const nico = by('nico', dmOf('nico')).at(-1)!
    db.saveMessage({ ...nico, run: { ...nico.run!, status: 'waiting_approval' } })
    r.sweepDelegations()
    await until(() => by('orion', 'dm').length === 2)
    const told = codex.turns.at(-1)!.prompt
    expect(told).toMatch(/Clara, DM: terminou/)
    // Nico isn't told as something that came back: I see his approval under Orion's message.
    expect(told).toMatch(/Ainda em andamento: \[[0-9a-f]{8}\] Nico, DM \(parado numa aprovação que espera Edu/)
    // When Nico's work does end, Orion hears of it, alone this time.
    await r.idle()
    expect(by('orion', 'dm')).toHaveLength(3)
    expect(codex.turns.at(-1)!.prompt).not.toMatch(/Clara, DM: terminou/)
    expect(db.openDelegations()).toEqual([])
    // Nico's own 8 s have to run out inside the test, so the default 5 s wouldn't hold the fixture.
  }, 30_000)

  it('calls no one when the answer names whoever asked, even in a channel they share', async () => {
    db.setAgentChannels('orion', ['clientes'])
    const r = runner()
    await r.send('dm', 'delegue a clara em #clientes: peça pro orion')
    await r.idle()
    const thread = db.messages().filter((m) => m.conversationId === 'clientes' && m.author.kind === 'agent')
    expect(thread.map((m) => (m.author as { id: string }).id)).toEqual(['orion', 'clara'])
    expect(thread[1]?.text).toBe('@orion, pode ajudar aqui?')
    expect(by('orion', 'dm').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
  })

  it('reaches someone out of its tree too, told it comes from outside their team, and refuses a channel they are not in', async () => {
    const r = runner()
    await r.send('dm', 'delegue a solo: qualquer coisa')
    await r.idle()
    expect(by('orion', dmOf('solo'))[0]?.text).toBe('@solo, um pedido:\n\nqualquer coisa')
    expect(claude.turns.some((t) => t.prompt.includes('um pedido de Orion, de fora do seu time'))).toBe(true)
    expect(db.openDelegations()).toEqual([])
    const before = db.messages().filter((m) => m.conversationId !== 'dm').length
    await r.send('dm', 'delegue a clara em #engenharia: qualquer coisa')
    await r.idle()
    expect(by('orion', 'dm').some((m) => m.text.includes('Clara não está em "engenharia". Os canais dele: #clientes, #vendas.'))).toBe(true)
    expect(db.messages().filter((m) => m.conversationId !== 'dm')).toHaveLength(before)
  })

  it('lets those who answer to the same agent ask each other, and brings the answer back', async () => {
    const r = runner()
    await r.send('clientes', 'delegue a bento: arrume o build')
    await r.idle()
    // Clara reads her colleagues, not a team; Bento reads whose request it is.
    const clara = claude.turns[0]!.prompt
    expect(clara).toContain('## Seus colegas')
    expect(clara).toContain('- @bento · Bento')
    expect(clara).not.toContain('## Seu time')
    // Nico, below Bento, isn't on her way in the tree: he is among the others, whom she may still ask.
    expect(clara.slice(clara.indexOf('## Outros agentes'))).toContain('- @nico')
    expect(clara.slice(0, clara.indexOf('## Outros agentes'))).not.toContain('- @nico')
    const asked = by('clara', dmOf('bento'))[0]!
    expect(asked.text).toContain('@bento, um pedido')
    expect(by('bento', dmOf('bento'))[0]?.threadId).toBe(asked.id)
    expect(claude.turns.some((t) => t.prompt.includes('um pedido de Clara, seu colega de time'))).toBe(true)
    expect(by('bento', 'clientes')).toHaveLength(0)
    expect(claude.turns.at(-1)?.prompt).toMatch(/Bento, DM: terminou/)
    expect(db.openDelegations()).toEqual([])
  })

  it('lets agents in no tree ask each other with no chart drawn, and brings the answer back', async () => {
    db.saveAgent(agent('lia', { role: 'Pesquisa' }))
    db.createConversation({ id: 'pesquisa', kind: 'channel', name: 'pesquisa', members: ['lia'] })
    db.createConversation({ id: 'ds', kind: 'dm', name: 'solo', members: ['solo'] })
    const r = runner()
    await r.send('ds', 'delegue a lia: ache três concorrentes')
    await r.idle()
    // Solo reads Lia as a colleague in a team with no boss; Clara, in Orion's tree, isn't one: she is among the others.
    const solo = claude.turns[0]!.prompt
    expect(solo).toContain('## Seus colegas\nVocês são um time sem chefe')
    expect(solo).toContain('- @lia · Lia')
    expect(solo.slice(0, solo.indexOf('## Outros agentes'))).not.toContain('- @clara')
    expect(solo.slice(solo.indexOf('## Outros agentes'))).toContain('- @clara')
    const asked = by('solo', dmOf('lia'))[0]!
    expect(asked.text).toContain('@lia, um pedido')
    expect(by('lia', dmOf('lia'))[0]?.threadId).toBe(asked.id)
    expect(claude.turns.some((t) => t.prompt.includes('um pedido de Solo, seu colega de time'))).toBe(true)
    expect(claude.turns.at(-1)?.prompt).toMatch(/Lia, DM: terminou/)
    expect(db.openDelegations()).toEqual([])
    // Outside the tree, it still reaches whoever is in one.
    await r.send('ds', 'delegue a clara: qualquer coisa')
    await r.idle()
    expect(by('solo', dmOf('clara'))[0]?.text).toContain('@clara, um pedido')
    expect(claude.turns.some((t) => t.prompt.includes('um pedido de Solo, de fora do seu time'))).toBe(true)
    expect(by('solo', 'ds').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
  })

  it('tells whoever gets a request to decide what it can and ask only what blocks it', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: responda o Fulano')
    await r.idle()
    expect(claude.turns.some((t) => t.prompt.includes('Não pare pra confirmar o que dá pra decidir') && t.prompt.includes('uma pergunta só, com a sua recomendação'))).toBe(true)
  })

  it('never asks back whoever is waiting on the work, and reaches another branch', async () => {
    db.saveAgent(agent('duda', { reportsTo: 'bento' }))
    db.createConversation({ id: 'dn', kind: 'dm', name: 'nico', members: ['nico'] })
    const r = runner()
    await r.send('clientes', 'delegue a bento: delegue a clara: devolva isto')
    await r.idle()
    expect(by('bento', dmOf('bento')).some((m) => m.text.includes('Clara já está esperando por este pedido'))).toBe(true)
    expect(by('bento', 'clientes')).toHaveLength(0) // nothing was asked of Clara, and nothing is posted back
    // Nico answers to Bento: Clara (Bento's own colleague) is on another branch, and still within reach.
    await r.send('dn', 'delegue a clara: qualquer coisa')
    await r.idle()
    expect(by('nico', dmOf('clara'))[0]?.text).toContain('@clara, um pedido')
    expect(by('nico', 'dn').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
  })

  it('passes up to its own boss, reaches another sector\'s head directly too, and a head is told it comes from the other sector', async () => {
    // Two sectors: Orion's (named Técnico) and Mira's (Financeiro) with Lino below it.
    db.saveAgent(agent('orion', { modelId: 'gpt-5.6-luna', sectorName: 'Técnico', sectorDoes: 'Bugs e código' }))
    db.saveAgent(agent('mira', { sectorName: 'Financeiro', sectorDoes: 'Cobranças' }))
    db.saveAgent(agent('lino', { reportsTo: 'mira' }))
    db.createConversation({ id: 'dl', kind: 'dm', name: 'lino', members: ['lino'] })
    const r = runner()
    // Lino reaches the other sector's head too: the tree says whom to think of first, it fences no one in.
    await r.send('dl', 'delegue a orion: veja o boleto')
    await r.idle()
    expect(claude.turns[0]!.prompt).toContain('## Seu chefe\n@mira · Mira')
    expect(by('lino', 'dm')[0]?.text).toBe('@orion, um pedido:\n\nveja o boleto')
    expect(by('lino', 'dl').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
    // Lino passes it up to Mira, told whose it is and what other sectors there are.
    await r.send('dl', 'delegue a mira: veja o boleto')
    await r.idle()
    const mira = claude.turns.find((t) => t.prompt.includes('de Lino, do seu time, que passou isto a você'))!.prompt
    expect(mira).toContain('## Seu setor\nSeu setor: Financeiro · resolve: Cobranças')
    expect(mira).toContain('- @orion · Técnico · resolve: Bugs e código')
    expect(by('lino', 'dl').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
    // Mira, a head, takes it to the Técnico's head, who is told it comes from the Financeiro.
    db.createConversation({ id: 'dmira', kind: 'dm', name: 'mira', members: ['mira'] })
    await r.send('dmira', 'delegue a orion: veja o boleto')
    await r.idle()
    expect(codex.turns.some((t) => t.prompt.includes('um pedido do Financeiro, via Mira: decida quem do seu setor faz'))).toBe(true)
    expect(by('mira', 'dmira').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
    expect(db.openDelegations()).toEqual([])
  })

  it('tells a chosen entry point about the sectors, and a head below it about its own', async () => {
    // Orion tops Clara and Bento, and Bento has Nico: chosen as the entry point, Bento heads a sector under it.
    db.saveAgent({ ...db.agent('orion')!, entry: true })
    db.saveAgent({ ...db.agent('bento')!, sectorName: 'Engenharia', sectorDoes: 'Bugs e código' })
    const r = runner()
    await r.send('dm', 'delegue a bento: arrume o build')
    await r.idle()
    const orion = codex.turns[0]!.prompt
    expect(orion).toContain('## Os setores\nVocê é a porta de entrada: Edu fala com você')
    expect(orion).toContain('- @bento · Engenharia · resolve: Bugs e código')
    const bento = claude.turns.find((t) => t.prompt.includes('um pedido de Orion, a quem você responde'))!.prompt
    expect(bento).toContain('## Seu setor\nSeu setor: Engenharia · resolve: Bugs e código')
    expect(bento).not.toContain('Você é a porta de entrada')
    expect(db.openDelegations()).toEqual([])
    // Nico, in Bento's sector, reads its head first, and still reaches the entry point past it.
    db.createConversation({ id: 'dn', kind: 'dm', name: 'nico', members: ['nico'] })
    await r.send('dn', 'delegue a orion: qualquer coisa')
    await r.idle()
    expect(by('nico', 'dm')[0]?.text).toBe('@orion, um pedido:\n\nqualquer coisa')
    expect(by('nico', 'dn').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
  })

  it('goes straight to its sector\'s head from any depth, so crossing sectors always fits in three requests', async () => {
    // Mira's sector is three deep (Mira ← Lino ← Tito); Nico is two below Orion, the other head.
    db.saveAgent(agent('mira', { sectorName: 'Financeiro' }))
    db.saveAgent(agent('lino', { reportsTo: 'mira' }))
    db.saveAgent(agent('tito', { reportsTo: 'lino' }))
    db.createConversation({ id: 'dt', kind: 'dm', name: 'tito', members: ['tito'] })
    const r = runner()
    // Tito, at the bottom, passes it to Mira past Lino; Mira asks Orion; Orion hands it to Nico: three requests.
    await r.send('dt', 'delegue a mira: delegue a orion: delegue a nico: veja o boleto')
    await r.idle()
    const prompts = [...claude.turns, ...codex.turns].map((t) => t.prompt)
    expect(prompts.find((p) => p.includes('## Chefe do seu setor'))).toContain('## Seu chefe\n@lino · Lino. Passe a ele com delegate só o que você não consegue fazer')
    expect(prompts.some((p) => p.includes('## Chefe do seu setor\n@mira · Mira. Trabalho grande que não é do seu setor vai direto a ele'))).toBe(true)
    expect(prompts.some((p) => p.includes('de Tito, do seu time, que passou isto a você: resolva, ou leve ao setor certo.'))).toBe(true)
    expect(prompts.some((p) => p.includes('um pedido do Financeiro, via Mira'))).toBe(true)
    expect(prompts.some((p) => p.includes('um pedido de Orion, a quem você responde'))).toBe(true)
    expect(db.messages().some((m) => m.text.includes('pedidos seguidos'))).toBe(false)
    expect(db.conversations().some((c) => c.kind === 'dm' && c.name === 'lino')).toBe(false) // Lino wasn't in the way
    expect(by('tito', 'dt').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
    expect(db.openDelegations()).toEqual([])
    // What Tito can't do goes to its own boss, who isn't a head: it solves it or says what is left.
    await r.send('dt', 'delegue a lino: não consigo abrir o sistema')
    await r.idle()
    expect([...claude.turns, ...codex.turns].some((t) => t.prompt.includes('de Tito, do seu time, que passou isto a você: resolva, ou responda dizendo o que falta.'))).toBe(true)
    expect(db.openDelegations()).toEqual([])
  })

  it('stops a piece of work from stacking more than five requests', async () => {
    for (const id of ['duda', 'eva', 'fred', 'gil']) db.saveAgent(agent(id, { reportsTo: 'orion' }))
    const r = runner()
    await r.send('dm', 'delegue a clara: delegue a bento: delegue a duda: delegue a eva: delegue a fred: delegue a gil: mais um')
    await r.idle()
    expect(by('fred', dmOf('fred')).some((m) => m.text.includes('já passou por 5 pedidos seguidos'))).toBe(true)
    expect(db.conversations().some((c) => c.kind === 'dm' && c.name === 'gil')).toBe(false)
    expect(db.openDelegations()).toEqual([])
  })

  it('delivers in the DM when told "dm", even to an agent that has channels', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara em #dm: me dê oi')
    await r.idle()
    const made = db.conversations().find((c) => c.kind === 'dm' && c.name === 'clara')!
    expect(by('orion', made.id)[0]?.text).toContain('@clara, um pedido')
    expect(by('clara', made.id)).toHaveLength(1)
    expect(by('clara', 'clientes')).toHaveLength(0)
    expect(codex.turns.at(-1)!.prompt).toMatch(/Clara, DM: terminou/)
    expect(codex.turns[0]!.prompt).toContain('Quem está nesta conversa trabalha aqui mesmo; quem não está, numa conversa privada dele com Edu.')
  })

  it('takes a question on the work up to whoever asked, who answers what it knows', async () => {
    const r = runner()
    await r.send('dm', 'responda a dúvida com `até sexta`. delegue a clara: pergunte o que faltar')
    await r.idle()

    const thread = db.messages().filter((m) => m.conversationId === dmOf('clara'))
    // Orion's request, Clara's question, Orion's answer, Clara's end.
    expect(thread.map((m) => (m.author as { id: string }).id)).toEqual(['orion', 'clara', 'orion', 'clara'])
    expect(thread[1]?.run?.steps.map((s) => s.label)).toContain('Perguntou a Orion')
    expect(thread[1]?.run?.status).toBe('done') // answered
    expect(thread[2]?.text).toBe('até sexta')
    // No person was asked.
    expect(db.openQuestions()).toEqual([])
    expect(db.answeredQuestions(0)).toEqual([])
    // Nothing in Clara's name in the DM: what she wrote before asking and her question went up to Orion,
    // who answered it itself and said nothing to me about it; then it closed the subject in my thread.
    expect(by('clara', 'dm')).toHaveLength(0)
    const up = codex.turns.find((t) => /deixou uma pergunta e espera/.test(t.prompt))!.prompt
    expect(up).toMatch(/O que escreveu até agora:\n  > [^\n]*Te mandei uma pergunta/)
    expect(up).toMatch(/A pergunta:\n  > /)
    expect(by('orion', 'dm').map((m) => m.text)).toEqual(['', '', 'Pronto: o time terminou o que pedi.'])
    expect(by('orion', 'dm').slice(1).every((m) => m.threadId === mine('dm')[0]!.id)).toBe(true)
    expect(db.delegationAt(thread[0]!.id)).toMatchObject({ state: 'done' })
    expect(db.delegationAt(thread[0]!.id)?.asking).toBeUndefined()
  })

  it('takes to the person what it cannot answer, and passes their answer on', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: pergunte o que faltar')
    await r.idle()
    const asked = by('orion', 'dm').at(-1)!
    expect(asked.run).toMatchObject({ status: 'waiting_input', question: 'Pra quando você precisa disso?' })
    const [root] = by('orion', dmOf('clara'))
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'open', askingTold: true })
    expect(by('clara', dmOf('clara'))[0]?.run?.status).toBe('waiting_input')

    // Orion asked me in the thread of my message: I answer there.
    expect(asked.threadId).toBe(mine('dm')[0]!.id)
    await r.send('dm', 'repasse: até sexta', [], asked.threadId)
    await r.idle()
    const thread = db.messages().filter((m) => m.conversationId === dmOf('clara'))
    expect(thread.map((m) => (m.author as { id: string }).id)).toEqual(['orion', 'clara', 'orion', 'clara'])
    expect(thread[2]?.text).toBe('até sexta')
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'done', told: true })
    expect(by('orion', 'dm').at(-1)?.text).toBe('Pronto: o time terminou o que pedi.')
  })

  it('lets a person answer the question right in its thread', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: pergunte o que faltar')
    await r.idle()
    const [root] = by('orion', dmOf('clara'))
    await r.send(dmOf('clara'), 'até sexta', [], root!.id)
    await r.idle()
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'done' })
    expect(db.delegationAt(root!.id)?.asking).toBeUndefined()
    expect(by('clara', dmOf('clara'))).toHaveLength(2)
  })

  it('closes the question taken to me when I answer it right in the thread it was left in', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: pergunte o que faltar')
    await r.idle()
    // Orion took Clara's question to me, in the thread of my message: two questions on one subject.
    const relay = by('orion', 'dm').at(-1)!
    expect(relay.run?.status).toBe('waiting_input')
    expect(db.question(relay.id)?.state).toBe('open')
    // I answer it where Clara left it: Orion's has nothing left to ask.
    const [root] = by('orion', dmOf('clara'))
    await r.send(dmOf('clara'), 'até sexta', [], root!.id)
    await r.idle()
    expect(db.message(relay.id)?.run?.status).toBe('done')
    expect(db.question(relay.id)?.state).toBe('closed')
    expect(db.openQuestions()).toEqual([])
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'done', told: true })
  })

  it('keeps the question taken to me while another request it carries still waits on an answer', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: pergunte o que faltar\ndelegue a bento: pergunte o que faltar')
    await r.idle()
    const relay = by('orion', 'dm').at(-1)!
    expect(relay.run?.status).toBe('waiting_input')
    const [root] = by('orion', dmOf('clara'))
    await r.send(dmOf('clara'), 'até sexta', [], root!.id)
    await r.idle()
    // Bento's question is still in it: it stays for me to answer.
    expect(db.message(relay.id)?.run?.status).toBe('waiting_input')
  })

  it('goes on without the answer when I cancel the question taken to me: whoever does the work assumes and says so', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: pergunte o que faltar')
    await r.idle()
    const relay = by('orion', 'dm').at(-1)!
    const [root] = by('orion', dmOf('clara'))
    const claras = by('clara', dmOf('clara'))[0]!
    const before = claude.turns.length
    r.cancelQuestion(relay.id, db.owner())
    await r.idle()
    expect(db.message(relay.id)?.run).toMatchObject({ status: 'done', cancelled: true })
    expect(db.question(relay.id)?.state).toBe('closed')
    expect(db.message(claras.id)?.run).toMatchObject({ status: 'done', cancelled: true })
    // Clara is woken, once, to go on without it; the work doesn't hang on a question nobody will answer.
    const woken = claude.turns.slice(before).filter((t) => t.system.includes('Você é Clara'))
    expect(woken).toHaveLength(1)
    expect(woken[0]!.prompt).toContain('A pessoa preferiu não responder a sua pergunta')
    expect(db.delegationAt(root!.id)?.asking).toBeUndefined()
    expect(db.delegationAt(root!.id)?.state).toBe('done')
    expect(db.openQuestions()).toEqual([])
  })

  it('goes on without the answer when I cancel the question right in the thread it was left in, and closes the one taken to me', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: pergunte o que faltar')
    await r.idle()
    const relay = by('orion', 'dm').at(-1)!
    const [root] = by('orion', dmOf('clara'))
    const claras = by('clara', dmOf('clara'))[0]!
    r.cancelQuestion(claras.id, db.owner())
    await r.idle()
    expect(db.message(claras.id)?.run).toMatchObject({ status: 'done', cancelled: true })
    expect(db.message(relay.id)?.run?.status).toBe('done')
    expect(db.question(relay.id)?.state).toBe('closed')
    expect(db.delegationAt(root!.id)?.state).toBe('done')
    expect(by('clara', dmOf('clara'))).toHaveLength(2)
  })

  it('tells whoever asked when the work stops short', async () => {
    const r = runner()
    // Clara's reply fails on something that doesn't pass by itself: no waiting to try again.
    await r.send('dm', 'delegue a clara: quebre de vez')
    await r.idle()
    const [root] = by('orion', dmOf('clara'))
    expect(by('clara', dmOf('clara'))[0]?.run).toMatchObject({ status: 'failed' })
    expect(by('clara', dmOf('clara'))[0]?.run?.retryAt).toBeUndefined()
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'failed', told: true })
    expect(db.messages().some((m) => m.conversationId === 'dm' && m.author.kind === 'system')).toBe(false) // Orion says it
    expect(codex.turns.at(-1)?.prompt).toMatch(/Clara, DM: não terminou \(/)
    // With guidance to decide the way: another agent, another way, or the person.
    expect(codex.turns.at(-1)?.prompt).toContain('Decida você o caminho: passe pra outro agente que faz a mesma coisa')
    expect(by('orion', 'dm').at(-1)?.text).toBe('Não deu certo: o pedido não terminou.')
  })

  it('a request the one asked could not do goes back as not done, with why, instead of a "done" with nothing', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: não consiga: sem acesso ao PostHog')
    await r.idle()
    const [root] = by('orion', dmOf('clara'))
    const [answer] = by('clara', dmOf('clara'))
    expect(answer?.run).toMatchObject({ status: 'done', blocked: 'sem acesso ao PostHog' })
    expect(answer?.run?.steps.map((s) => [s.label, s.detail])).toContainEqual(['Não conseguiu', 'sem acesso ao PostHog'])
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'failed', blocked: 'sem acesso ao PostHog', told: true })
    expect(codex.turns.at(-1)?.prompt).toMatch(/Clara, DM: não terminou \(sem acesso ao PostHog\)/)
    // The reply that comes back goes on from the one that asked: the DM shows them as one.
    const [asked, back] = by('orion', 'dm')
    expect(back?.run?.continues).toBe(asked!.id)
  })

  it('tells whoever asked right away when the one asked cannot even start', async () => {
    settings.engines.claude = { installed: true, loggedIn: false }
    const r = runner()
    await r.send('dm', 'delegue a clara: responda o Fulano')
    await r.idle()
    const [root] = by('orion', dmOf('clara'))
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'failed', told: true })
    expect(codex.turns.at(-1)?.prompt).toMatch(/Clara, DM: não terminou \(O Claude Code não está logado/)
    expect(by('orion', 'dm').at(-1)?.text).toBe('Não deu certo: o pedido não terminou.')
  })

  it('stops whoever is on it when the request is cancelled', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: demore 4 s')
    await until(() => by('clara', dmOf('clara'))[0]?.run?.status === 'working' && by('orion', 'dm')[0]?.run?.status === 'done')
    await r.send('dm', 'cancele o pedido', [], mine('dm')[0]!.id)
    await r.idle()
    const [root] = by('orion', dmOf('clara'))
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'cancelled', told: true })
    expect(by('clara', dmOf('clara'))[0]?.run?.status).toBe('stopped')
    expect(db.messages().some((m) => m.threadId === root!.id && m.text === '**Orion** cancelou este pedido: mudou o plano.')).toBe(true)
    // Orion did it itself: nothing comes back to tell.
    expect(by('orion', 'dm')).toHaveLength(2)
  }, 15_000)

  it('tells whoever asked when the deadline goes by, once', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: demore 2 s, prazo de 1 h')
    await until(() => by('clara', dmOf('clara'))[0]?.run?.status === 'working')
    const [root] = by('orion', dmOf('clara'))
    expect(db.delegationAt(root!.id)?.dueAt).toBeGreaterThan(Date.now() + 3_500_000)
    await until(() => by('orion', 'dm')[0]?.run?.status === 'done')
    r.sweepDelegations(Date.now() + 2 * 3_600_000)
    r.sweepDelegations(Date.now() + 2 * 3_600_000)
    await r.idle()
    expect(by('orion', 'dm').map((m) => m.text).slice(1)).toEqual(['Passou do prazo e ainda não terminou.', 'Pronto: o time terminou o que pedi.'])
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'done', lateTold: true })
  }, 15_000)

  it('closes a request whose reply was cut while the app was away', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: responda o Fulano')
    await r.idle()
    // As if the app had closed mid-reply: the request open again, Clara's reply interrupted long ago.
    const [root] = by('orion', dmOf('clara'))
    const d = db.delegationAt(root!.id)!
    db.saveDelegation({ ...d, state: 'open', told: false, result: undefined, endedAt: undefined })
    const reply = by('clara', dmOf('clara'))[0]!
    db.saveMessage({ ...reply, run: { ...reply.run!, status: 'interrupted', endedAt: Date.now() - 120_000 } })
    r.sweepDelegations()
    await r.idle()
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'failed', told: true })
    expect(by('orion', 'dm').at(-1)?.text).toBe('Não deu certo: o pedido não terminou.')
  })

  it('keeps the approval the work stopped on with the request, and wakes no one for it', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: responda o Fulano')
    await r.idle()
    const [root] = by('orion', dmOf('clara'))
    const d = db.delegationAt(root!.id)!
    // As if the app had been closed right as Clara stopped at an approval: the request open again, her
    // reply waiting for my yes, and nobody having heard of it.
    db.saveDelegation({ ...d, state: 'open', told: false, result: undefined, endedAt: undefined })
    const reply = by('clara', dmOf('clara'))[0]!
    db.saveMessage({ ...reply, run: { ...reply.run!, status: 'waiting_approval' } })
    const turns = codex.turns.length
    r.sweepDelegations()
    await r.idle()
    // I approve it under Orion's message (the line there shows it): Orion isn't called to tell me.
    expect(codex.turns).toHaveLength(turns)
    expect(by('clara', 'dm')).toHaveLength(0)
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'open' })
  })


  it('goes on in the same thread when I follow up on a request that came back', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: responda o Fulano')
    await r.idle()
    const [asked] = mine('dm')
    const [root] = by('orion', dmOf('clara'))
    const first = db.delegationAt(root!.id)!
    // Orion is shown what came back there, by its code.
    await r.send('dm', 'continue com clara: mande também pro Beltrano', [], asked!.id)
    await r.idle()
    expect(codex.turns.at(-2)!.prompt).toContain(`## Pedidos que já voltaram aqui`)
    expect(codex.turns.at(-2)!.prompt).toContain(`- [${first.id.slice(0, 8)}] Clara, DM, terminou: responda o Fulano`)
    // The same request, opened again in its own thread: no new thread in Clara's DM.
    expect(by('orion', dmOf('clara')).filter((m) => !m.threadId)).toHaveLength(1)
    const thread = under(root!)
    expect(thread.map((m) => (m.author as { id: string }).id)).toEqual(['clara', 'orion', 'clara'])
    expect(thread[1]?.text).toBe('@clara, um pedido:\n\nmande também pro Beltrano')
    expect(db.liveDelegations(0)).toHaveLength(1)
    expect(db.delegationAt(root!.id)).toMatchObject({ id: first.id, state: 'done', told: true, text: 'mande também pro Beltrano', originThreadId: asked!.id, result: thread[2]!.id })
    // Clara was told it continues the thread; Orion closed it in my thread again.
    expect(claude.turns.some((t) => t.prompt.includes('Isto continua esta thread'))).toBe(true)
    expect(under(asked!).filter((m) => m.author.kind === 'agent').map((m) => m.text).at(-1)).toBe('Pronto: o time terminou o que pedi.')
  })

  it('takes more for a request still under way into its thread, and the request ends with it', async () => {
    const r = runner()
    await r.send('dm', 'delegue a bento em #engenharia: demore 1 s e veja o checkout')
    const [asked] = mine('dm')
    await until(() => by('bento', 'eng').length > 0)
    const [root] = by('orion', 'eng')
    const first = db.delegationAt(root!.id)!
    expect(first.state).toBe('open')
    // Orion is shown the request it has open, by its code, and adds to it.
    await r.send('dm', 'continue com bento: deixa a #459 de fora', [], asked!.id)
    await r.idle()
    expect(codex.turns.at(-2)!.prompt).toMatch(new RegExp(`- \\[${first.id.slice(0, 8)}\\] Bento, #engenharia, desde`))
    // No new request nor thread: the same one, told in its thread, where Bento took it after the reply he was on.
    expect(by('orion', 'eng').filter((m) => !m.threadId)).toHaveLength(1)
    expect(db.liveDelegations(0)).toHaveLength(1)
    const thread = under(root!)
    const more = thread.findIndex((m) => m.text === '@bento, um pedido:\n\ndeixa a #459 de fora')
    expect(more).toBeGreaterThan(-1)
    const after = thread.slice(more + 1).filter((m) => m.author.kind === 'agent' && m.author.id === 'bento')
    expect(after).toHaveLength(1)
    expect(claude.turns.some((t) => t.prompt.includes('acrescentou ao pedido dele a mensagem acima'))).toBe(true)
    // It ended with that reply, and Orion closed the subject in my thread once.
    expect(db.delegationAt(root!.id)).toMatchObject({ id: first.id, state: 'done', told: true, result: after[0]!.id })
    expect(under(asked!).filter((m) => m.author.kind === 'agent' && m.text === 'Pronto: o time terminou o que pedi.')).toHaveLength(1)
  }, 15_000)

  it('sends more for a request waiting on its question to the answer, not into the thread', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: pergunte o que faltar')
    await r.idle()
    const [asked] = mine('dm')
    const d = db.liveDelegations(0)[0]!
    expect(d.asking).toBeTruthy()
    await r.send('dm', 'continue com clara: e mande também pro Beltrano', [], asked!.id)
    await r.idle()
    expect(under(db.message(d.rootId)!).some((m) => m.text.includes('Beltrano'))).toBe(false)
    expect(by('orion', 'dm').at(-1)?.text).toContain('Responda com answer_delegation')
  })

  it('keeps a request asked in a DM in a DM when other people share the workspace, unless I name the channel', async () => {
    const people = new People(db)
    const joined = people.join(people.createInvite(db.owner(), { role: 'member' }).code, 'Bia')
    if (!('person' in joined)) throw new Error(joined.error)
    const r = runner()
    await r.send('dm', 'delegue a clara: veja quanto o cliente X deve')
    await r.idle()
    const dm = db.conversations().find((c) => c.kind === 'dm' && c.name === 'clara')!
    expect(by('orion', dm.id)[0]?.text).toContain('@clara, um pedido')
    expect(by('orion', 'clientes')).toHaveLength(0)
    // Naming the channel myself takes it there.
    await r.send('dm', 'delegue a clara em #clientes: responda o Fulano no #clientes')
    await r.idle()
    expect(by('orion', 'clientes')[0]?.text).toContain('responda o Fulano')
  })

  it('does not take a follow-up from a DM into the channel an older request is in, unless I name it', async () => {
    const r = runner()
    // Asked when I was alone in the workspace, naming #clientes: it went there.
    await r.send('dm', 'delegue a clara em #clientes: responda o Fulano')
    await r.idle()
    const [asked] = mine('dm')
    const [root] = by('orion', 'clientes')
    const people = new People(db)
    const joined = people.join(people.createInvite(db.owner(), { role: 'member' }).code, 'Bia')
    if (!('person' in joined)) throw new Error(joined.error)
    // Now someone else shares the workspace: what I say in my DM doesn't go to #clientes on a follow-up.
    await r.send('dm', 'continue com clara: o Fulano deve 300 reais', [], asked!.id)
    await r.idle()
    expect(under(root!).some((m) => m.text.includes('300 reais'))).toBe(false)
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'done', text: 'responda o Fulano' })
    // Naming the channel myself lets it go on there.
    await r.send('dm', 'continue com clara: mande pro Fulano no #clientes', [], asked!.id)
    await r.idle()
    expect(under(root!).some((m) => m.text.includes('mande pro Fulano no #clientes'))).toBe(true)
  })

  it('sends it to the DM of whoever does it when I am the only person too, not to one of their channels', async () => {
    const r = runner()
    await r.send('dm', 'delegue a clara: veja quanto o cliente X deve')
    await r.idle()
    expect(by('orion', dmOf('clara'))[0]?.text).toContain('@clara, um pedido')
    expect(by('orion', 'clientes')).toHaveLength(0)
  })

  it('takes what I write in a request thread to whoever is doing it, and the answer still goes back', async () => {
    const r = runner()
    await r.send('dm', 'delegue a bento em #engenharia: demore 1 s e veja o checkout')
    await until(() => by('bento', 'eng').length > 0)
    const [root] = by('orion', 'eng')
    // #engenharia has Bento and Nico: what I write in the thread is for Bento, not for whoever the router picks.
    await r.send('eng', 'deixa a #459 de fora', [], root!.id)
    await r.idle()
    expect(by('nico', 'eng')).toHaveLength(0)
    expect(by('bento', 'eng').length).toBeGreaterThanOrEqual(2)
    // The request ends with Bento's reply to what I wrote, not with the one that was under way.
    expect(db.delegationAt(root!.id)).toMatchObject({ state: 'done', told: true, result: by('bento', 'eng').at(-1)!.id })
    expect(under(mine('dm')[0]!).filter((m) => m.author.kind === 'agent').map((m) => m.text)).toEqual(['', 'Pronto: o time terminou o que pedi.']) // the reply that asked, then the closing
  }, 15_000)

  it('keeps a request to someone in the same channel inside the thread, and closes the outer one only when it comes back', async () => {
    const r = runner()
    // Bento works in #engenharia, and so does Nico: Bento's request to Nico stays in Bento's thread.
    await r.send('dm', 'delegue a bento em #engenharia: delegue a nico: veja o build')
    await r.idle()
    const roots = by('orion', 'eng').filter((m) => !m.threadId)
    expect(roots).toHaveLength(1)
    expect(db.messages().filter((m) => m.conversationId === 'eng' && !m.threadId)).toHaveLength(1) // nothing loose in the channel
    const thread = under(roots[0]!)
    expect(thread.map((m) => (m.author as { id: string }).id)).toEqual(['bento', 'bento', 'nico', 'bento'])
    expect(thread[1]?.text).toBe('@nico, um pedido:\n\nveja o build')
    const outer = db.delegationAt(roots[0]!.id)!
    const inner = db.liveDelegations(0).find((d) => d.to === 'nico')!
    expect(inner).toMatchObject({ from: 'bento', threadId: roots[0]!.id, rootId: thread[1]!.id, state: 'done', told: true, result: thread[2]!.id })
    // Bento's first reply only asked Nico: the outer request stayed open until Nico's answer came back,
    // and it ends with Bento's reply after it.
    expect(thread[0]?.run?.handed).toBe(outer.id)
    expect(thread[2]?.run?.handed).toBe(inner.id)
    expect(outer).toMatchObject({ state: 'done', told: true, result: thread[3]!.id })
    // Orion heard once, with Bento's closing answer.
    expect(codex.turns.filter((t) => /Voltou do que você pediu/.test(t.prompt))).toHaveLength(1)
    expect(under(mine('dm')[0]!).filter((m) => m.author.kind === 'agent').map((m) => m.text)).toEqual(['', 'Pronto: o time terminou o que pedi.']) // the reply that asked, then the closing
  })

  // A request whose thread has nothing after it at all: the one asked never wrote a line, no error
  // either (the run never got going). Nobody used to hear of it, ever.
  const askedButSilent = (extra: { nudges?: number; createdAt?: number } = {}): string => {
    const root = { id: 'raiz-muda', conversationId: 'clientes', author: { kind: 'agent' as const, id: 'orion' }, text: '@clara, um pedido:\n\nresponda o Fulano', at: Date.now() }
    db.saveMessage(root)
    db.saveDelegation({ id: 'pedido-mudo', from: 'orion', to: 'clara', conversationId: 'clientes', rootId: root.id, originConversationId: 'dm', originMessageId: 'mudo-pedido', requestedBy: db.ownerId(), text: 'responda o Fulano', state: 'open', createdAt: extra.createdAt ?? Date.now(), ...(extra.nudges ? { nudges: extra.nudges } : {}) })
    return root.id
  }

  it('knocks once on a request whose thread has nothing, and what comes of it goes back', async () => {
    const r = runner()
    const rootId = askedButSilent()
    // A minute in: too soon to knock.
    r.sweepDelegations()
    expect(db.delegation('pedido-mudo')?.nudges).toBeUndefined()
    r.sweepDelegations(Date.now() + 5 * 60_000)
    await r.idle()
    expect(db.delegation('pedido-mudo')?.nudges).toBe(1)
    // This time it answers, and the answer comes back to where it was asked.
    expect(db.messages().some((m) => m.threadId === rootId && m.author.kind === 'agent')).toBe(true)
    expect(db.delegation('pedido-mudo')).toMatchObject({ state: 'done', told: true })
    expect(codex.turns.at(-1)!.prompt).toMatch(/Clara, #clientes: terminou/)
  })

  it('ends a request whose last reply ended well but stayed open, when the reply to what I wrote there never came', async () => {
    const r = runner()
    const rootId = askedButSilent({ createdAt: Date.now() - 10 * 60_000 })
    // Clara answered; I wrote in the thread meanwhile, and the app closed before her reply to that.
    const answer: Message = { id: 'resposta-clara', conversationId: 'clientes', threadId: rootId, author: { kind: 'agent', id: 'clara' }, text: 'Respondi o Fulano.', at: Date.now() - 9 * 60_000, run: { status: 'done', endedAt: Date.now() - 8 * 60_000 } } as Message
    db.saveMessage(answer)
    db.saveMessage({ id: 'eu-na-thread', conversationId: 'clientes', threadId: rootId, author: { kind: 'person', id: db.ownerId() }, text: 'e o Beltrano?', at: Date.now() - 8 * 60_000 } as Message)
    r.sweepDelegations()
    await r.idle()
    expect(db.delegation('pedido-mudo')).toMatchObject({ state: 'done', told: true, result: 'resposta-clara' })
    expect(codex.turns.at(-1)!.prompt).toMatch(/Clara, #clientes: terminou/)
  })

  it('leaves a request open while what its doer asked of others there is still out', async () => {
    const r = runner()
    const rootId = askedButSilent({ createdAt: Date.now() - 10 * 60_000 })
    // Clara's reply ended well, but it only asked Bento: the request waits for that, not for the sweep.
    db.saveMessage({ id: 'clara-pediu', conversationId: 'clientes', threadId: rootId, author: { kind: 'agent', id: 'clara' }, text: '', at: Date.now() - 9 * 60_000, run: { status: 'done', endedAt: Date.now() - 8 * 60_000, handed: 'pedido-mudo' } } as Message)
    db.saveDelegation({ id: 'pedido-dela', from: 'clara', to: 'bento', conversationId: 'eng', rootId: 'raiz-bento', originConversationId: 'clientes', originThreadId: rootId, originMessageId: 'clara-pediu', requestedBy: db.ownerId(), text: 'veja o build', state: 'open', createdAt: Date.now() - 9 * 60_000 })
    r.sweepDelegations()
    expect(db.delegation('pedido-mudo')?.state).toBe('open')
  })

  it('leaves a request open while its last good reply is under a minute old', async () => {
    const r = runner()
    const rootId = askedButSilent({ createdAt: Date.now() - 60_000 })
    db.saveMessage({ id: 'resposta-recente', conversationId: 'clientes', threadId: rootId, author: { kind: 'agent', id: 'clara' }, text: 'Respondi.', at: Date.now() - 30_000, run: { status: 'done', endedAt: Date.now() - 10_000 } } as Message)
    r.sweepDelegations()
    await r.idle()
    expect(db.delegation('pedido-mudo')?.state).toBe('open')
  })

  it.each(['waiting_input', 'waiting_approval'] as const)('fails and reports a stale %s with no live decision path', async (status) => {
    const r = runner()
    const rootId = askedButSilent({ createdAt: Date.now() - 9 * 86_400_000 })
    const d = db.delegation('pedido-mudo')!
    db.saveMessage({ id: 'old-wait', conversationId: 'clientes', threadId: rootId, at: Date.now() - 8 * 86_400_000, author: { kind: 'agent', id: 'clara' }, text: 'Pode confirmar?', run: { status, steps: [], handed: d.id } })
    if (status === 'waiting_input') db.saveDelegation({ ...d, asking: 'old-wait', askingTold: true })
    r.sweepDelegations()
    await r.idle()
    const ended = db.delegation(d.id)!
    expect(ended).toMatchObject({ state: 'failed', told: true })
    expect(ended.asking).toBeUndefined()
    expect(db.message(ended.result!)?.run?.error).toBeTruthy()
    expect(codex.turns.at(-1)?.prompt).toContain(db.message(ended.result!)!.text)
  })

  it('rejects close by a member who did not request the work and stops it on cancellation', async () => {
    const r = runner()
    const owner = db.person(db.ownerId())!
    await r.send('dm', 'delegue a clara: demore 1 s e desenhe o mapa')
    await until(() => db.openDelegations().length === 1 && by('clara', dmOf('clara')).some((m) => m.run?.status === 'working'))
    const [d] = db.openDelegations()
    expect(() => r.cancelRequest(d!.id, { ...owner, id: 'other', role: 'member' })).toThrow()
    expect(db.delegation(d!.id)?.state).toBe('open')
    r.cancelRequest(d!.id, { ...owner, role: 'member' })
    await r.idle()
    expect(db.delegation(d!.id)?.state).toBe('cancelled')
    expect(by('clara', dmOf('clara')).at(-1)?.run?.status).toBe('stopped')
  })

  it('keeps an old live approval and expires it without running the tool when cancelled', async () => {
    const r = runner()
    const rootId = askedButSilent({ createdAt: Date.now() - 3 * 86_400_000 })
    const d = db.delegation('pedido-mudo')!
    const since = Date.now() - 2 * 86_400_000
    db.saveMessage({ id: 'approval-held', conversationId: 'clientes', threadId: rootId, at: since, author: { kind: 'agent', id: 'clara' }, text: '', run: { status: 'waiting_approval', steps: [], handed: d.id, approvalId: 'pending-approval' } })
    db.createApproval({ id: 'pending-approval', hash: 'test', agentId: 'clara', conversationId: 'clientes', messageId: 'approval-held', connectorId: 'test', connectorName: 'Test', tool: 'test', args: {}, why: '', state: 'pending', highRisk: false, createdAt: since, expiresAt: Date.now() + 60_000 })
    r.sweepDelegations()
    expect(db.delegation(d.id)?.state).toBe('open')
    expect(db.approval('pending-approval')?.state).toBe('pending')
    const owner = db.person(db.ownerId())!
    r.cancelRequest(d.id, owner)
    await r.idle()
    expect(db.approval('pending-approval')).toMatchObject({ state: 'expired', result: 'not_run' })
    expect(db.message('approval-held')?.run?.status).toBe('stopped')
  })

  it('does not start an old silent request out of the blue: it ends, and whoever asked hears it', async () => {
    const r = runner()
    // Open and silent for two days (the app was closed, or it predates the knock): no turn now.
    const rootId = askedButSilent({ createdAt: Date.now() - 2 * 24 * 60 * 60_000 })
    r.sweepDelegations()
    await r.idle()
    expect(db.delegation('pedido-mudo')).toMatchObject({ state: 'failed', told: true })
    expect(db.delegation('pedido-mudo')?.nudges).toBeUndefined()
    expect(db.messages().some((m) => m.threadId === rootId && m.author.kind === 'agent')).toBe(false)
    expect(codex.turns.at(-1)!.prompt).toMatch(/Clara, #clientes: não terminou/)
  })

  it('gives up on a request nobody answered, and whoever asked hears it', async () => {
    const r = runner()
    const rootId = askedButSilent({ nudges: 1, createdAt: Date.now() - 11 * 60_000 })
    r.sweepDelegations()
    await r.idle()
    expect(db.delegation('pedido-mudo')).toMatchObject({ state: 'failed', told: true })
    expect(codex.turns.at(-1)!.prompt).toMatch(/Clara, #clientes: não terminou/)
    expect(db.messages().some((m) => m.threadId === rootId && m.author.kind === 'agent')).toBe(false)
  })

  it('closes the question that belonged to a cancelled request, so it leaves For you', async () => {
    db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
    const r = runner()
    await r.send('dm', 'delegue a clara em #vendas: decida com a Bia')
    await r.idle()
    const [q] = db.openQuestions()
    expect(q?.askedTo).toBe('bia')
    expect(db.message(q!.id)?.run?.status).toBe('waiting_input')
    const bia = db.person('bia')!
    expect(new People(db).inbox(bia).questions.map((x) => x.id)).toEqual([q!.id])
    const [d] = db.openDelegations().filter((x) => x.to === 'clara')
    events = []
    await r.send('dm', 'cancele o pedido')
    await r.idle()
    expect(db.delegation(d!.id)?.state).toBe('cancelled')
    expect(db.message(q!.id)?.run?.status).toBe('stopped') // the work it was part of was stopped
    expect(db.question(q!.id)?.state).toBe('closed')
    expect(new People(db).inbox(bia).questions).toEqual([])
    expect(events.some((e) => e.type === 'inbox')).toBe(true)
  })

  it('keeps an unrelated question answerable when a request in the same thread is cancelled', async () => {
    const r = runner()
    const at = Date.now() - 5000
    db.saveMessage({ id: 'topic', conversationId: 'vendas', author: { kind: 'person', id: db.ownerId() }, text: 'topic', at })
    db.saveMessage({ id: 'request', conversationId: 'vendas', threadId: 'topic', author: { kind: 'agent', id: 'orion' }, text: 'request', at: at + 1 })
    db.saveDelegation({ id: 'abcdef12', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'request', threadId: 'topic', originConversationId: 'vendas', originThreadId: 'topic', originMessageId: 'topic', requestedBy: db.ownerId(), text: 'request', state: 'open', createdAt: at + 1 })
    await r.send('vendas', '@clara me ajuda a decidir', [], 'topic')
    await r.idle()
    const [q] = db.openQuestions()
    expect(db.message(q!.id)?.run?.handed).toBeUndefined()
    expect(db.message(q!.id)?.run?.status).toBe('waiting_input')
    // Cancelled by hand (Cancelar pedido): from another conversation, the agent no longer reaches it.
    r.cancelRequest('abcdef12', db.owner())
    await r.idle()
    expect(db.delegation('abcdef12')?.state).toBe('cancelled')
    expect(db.question(q!.id)?.state).toBe('open')
    expect(db.message(q!.id)?.run?.status).toBe('waiting_input')
    r.cancelQuestion(q!.id, db.owner())
    expect(db.question(q!.id)?.state).toBe('closed')
  })

  it('answers a direct message in a thread whose delegation was previously cancelled instead of getting stuck in working', async () => {
    const r = runner()
    const at = Date.now() - 5000
    db.saveMessage({ id: 'cancelled-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nfaça X', at })
    db.saveDelegation({ id: 'del-cancelled', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'cancelled-root', originConversationId: 'dm', originMessageId: 'orig-1', requestedBy: db.ownerId(), text: 'faça X', state: 'cancelled', createdAt: at, endedAt: at + 1000, told: true })
    await r.send('vendas', '@clara continue na main', [], 'cancelled-root')
    await r.idle()
    const replies = by('clara', 'vendas').filter((m) => m.threadId === 'cancelled-root')
    expect(replies).toHaveLength(1)
    expect(replies[0]?.run?.status).toBe('done')
    expect(replies[0]?.text.trim().length).toBeGreaterThan(0)
    expect(db.delegation('del-cancelled')?.state).toBe('cancelled')
  })

  it('does not leave a reply stuck in working when an open delegation is cancelled while checking computer availability', async () => {
    db.saveAgent({ ...db.agent('clara')!, computer: true })
    let release!: () => void
    let r!: Runner
    const entered = new Promise<void>((resolve) => {
      const gate = new Promise<void>((done) => { release = done })
      const fake = fakeEngine('claude', { delayMs: 1 })
      claude = counted(fake)
      codex = counted(fakeEngine('codex', { delayMs: 1 }))
      const engines: Record<EngineId, Engine> = { claude, codex, opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
      r = new Runner({
        db,
        engines,
        settings: async () => settings,
        emit: (e) => events.push(e),
        workDir: testDir('ad-work-'),
        gateway,
        computers: {
          call: async () => ({ result: { content: [{ type: 'text', text: 'ok' }] } }),
          unavailable: async () => {
            resolve()
            await gate
            return undefined
          }
        }
      })
    })
    const at = Date.now() - 5000
    db.saveMessage({ id: 'open-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nfaça X', at })
    db.saveDelegation({ id: 'del-race', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'open-root', originConversationId: 'dm', originMessageId: 'orig-2', requestedBy: db.ownerId(), text: 'faça X', state: 'open', createdAt: at + 60_000 })
    const sent = r.send('vendas', '@clara siga com isso', [], 'open-root')
    await entered
    // Cancel the delegation directly while `computers.unavailable` is pending (simulating a race
    // where `stopDelegationWork` skipped the working message, e.g. reopened `createdAt`).
    db.saveDelegation({ ...db.delegation('del-race')!, state: 'cancelled', endedAt: Date.now() })
    release()
    await sent
    await r.idle()
    const replies = by('clara', 'vendas').filter((m) => m.threadId === 'open-root')
    expect(replies).toHaveLength(1)
    expect(replies[0]?.run?.status).toBe('stopped')
    expect(replies[0]?.run?.cancelled).toBe(true)
    expect(replies[0]?.run?.steps.some((s) => s.status === 'running')).toBe(false)
    expect(claude.turns).toHaveLength(0)
  })

  it('stops a reply that is still getting ready, and the request it worked on ends with it', async () => {
    db.saveAgent({ ...db.agent('clara')!, computer: true })
    runner()
    const engines: Record<EngineId, Engine> = { claude, codex, opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    let asked!: () => void
    let release!: () => void
    const asking = new Promise<void>((done) => { asked = done })
    const gate = new Promise<void>((done) => { release = done })
    const r = new Runner({
      db,
      engines,
      settings: async () => settings,
      emit: (e) => events.push(e),
      workDir: testDir('ad-work-'),
      gateway,
      computers: { call: async () => ({ result: textResult('ok') }), unavailable: async () => (asked(), await gate, undefined) } as never
    })
    const at = Date.now() - 5000
    db.saveMessage({ id: 'ready-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nfaça X', at })
    db.saveDelegation({ id: 'del-ready', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'ready-root', originConversationId: 'dm', originMessageId: 'orig-4', requestedBy: db.ownerId(), text: 'faça X', state: 'open', createdAt: at, told: true })
    const sent = r.send('vendas', '@clara siga com isso', [], 'ready-root')
    await asking
    const reply = by('clara', 'vendas').find((m) => m.threadId === 'ready-root')!
    r.stop(reply.id)
    expect(db.message(reply.id)?.run?.status).toBe('stopped')
    release()
    await sent
    await r.idle()
    expect(db.message(reply.id)?.run?.status).toBe('stopped')
    expect(claude.turns.filter((t) => t.system.includes('Você é Clara'))).toHaveLength(0)
    expect(db.delegation('del-ready')?.state).toBe('cancelled')
  })

  it('resumes an interrupted reply in a cancelled delegation thread without leaving it stuck in working', async () => {
    const r = runner()
    const at = Date.now() - 60_000
    db.saveMessage({ id: 'res-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nfaça X', at })
    db.saveDelegation({ id: 'del-res', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'res-root', originConversationId: 'dm', originMessageId: 'orig-3', requestedBy: db.ownerId(), text: 'faça X', state: 'cancelled', createdAt: at, endedAt: at + 1000, told: true })
    db.saveMessage({ id: 'person-ask', conversationId: 'vendas', threadId: 'res-root', author: { kind: 'person', id: db.ownerId() }, text: '@clara continue na main', at: at + 2000 })
    db.saveMessage({
      id: 'stuck-msg',
      conversationId: 'vendas',
      threadId: 'res-root',
      author: { kind: 'agent', id: 'clara' },
      text: '',
      at: at + 2001,
      run: { status: 'working', depth: 1, replyTo: 'person-ask', steps: [{ id: 'st-1', label: 'Pensando', status: 'running', work: 'think' }] }
    })
    const interrupted = db.interruptStaleRuns()
    expect(interrupted).toEqual(['stuck-msg'])
    r.resumeInterrupted(interrupted)
    await until(() => db.message('stuck-msg')?.run?.status === 'done')
    await r.idle()
    const after = db.message('stuck-msg')
    expect(after?.run?.status).toBe('done')
    expect(after?.run?.startedAt).toBeGreaterThan(at + 2001)
    expect(db.messagesWithRun(['working'])).toEqual([])
  })
})

// Work handed on for someone who sees only part of the team stays within that part, however far it goes.
describe('work handed on for a restricted member', () => {
  // Orion is the entry point: Bento heads a sector (Nico), Clara another (Lia).
  async function ask(picked: boolean): Promise<{ bia: string; bento: string }> {
    db.saveAgent({ ...db.agent('orion')!, entry: true })
    db.saveAgent(agent('lia', { reportsTo: 'clara' }))
    const r = runner()
    const people = new People(db)
    const joined = people.join(people.createInvite(db.owner(), { role: 'member' }).code, 'Bia')
    if (!('person' in joined)) throw new Error(joined.error)
    const bia = joined.person.id
    if (picked) db.setPersonAccess(bia, { mode: 'picked', sectors: ['bento'], agents: [], channels: ['eng'] })
    await r.send('eng', '@nico delegue a bento: veja o build', [], undefined, bia)
    await r.idle()
    const turn = claude.turns.find((t) => t.system.includes('Você é Bento'))
    if (!turn) throw new Error('Bento never ran')
    return { bia, bento: `${turn.system}\n${turn.prompt}` }
  }

  it('runs the one asked for the member, not the owner, and brings the answer back as them', async () => {
    const { bia, bento } = await ask(true)
    const [d] = db.liveDelegations(0).filter((x) => x.from === 'nico')
    expect(d).toMatchObject({ to: 'bento', requestedBy: bia, state: 'done', told: true, originThreadId: mine('eng')[0]!.id })
    // Bento, asked in a thread with no person in it, still works for Bia: no other sector, no hidden agent.
    expect(bento).toContain('@nico')
    for (const hidden of ['@clara', '@lia', '@orion']) expect(bento).not.toContain(hidden)
    // Nico closes it in the thread of Bia's message.
    expect(by('nico', 'eng').some((m) => m.threadId === mine('eng')[0]!.id && m.text === 'Pronto: o time terminou o que pedi.')).toBe(true)
  })

  it('leaves a member who sees everything as before', async () => {
    const { bento } = await ask(false)
    expect(bento).toContain('@clara')
  })

  it('runs the answer back for the member who asked, even when someone else wrote there since', async () => {
    db.saveAgent({ ...db.agent('orion')!, entry: true })
    db.saveAgent(agent('lia', { reportsTo: 'clara' }))
    const r = runner()
    const people = new People(db)
    const joined = people.join(people.createInvite(db.owner(), { role: 'member' }).code, 'Bia')
    if (!('person' in joined)) throw new Error(joined.error)
    const bia = joined.person.id
    db.setPersonAccess(bia, { mode: 'picked', sectors: ['bento'], agents: [], channels: ['eng'] })
    const sent = r.send('eng', '@nico delegue a bento: demore 1s e veja o build', [], undefined, bia)
    await until(() => db.liveDelegations(0).some((d) => d.from === 'nico'))
    // The owner writes in the channel while Bento works: the last person there is no longer Bia.
    const hers = db.messages().find((m) => m.conversationId === 'eng' && m.author.kind === 'person')!
    db.saveMessage({ ...hers, id: 'edu-later', author: { kind: 'person', id: db.ownerId() }, text: 'bom dia', at: Date.now() })
    await sent
    await r.idle()
    await until(() => db.liveDelegations(0).find((d) => d.from === 'nico')?.told === true)
    await r.idle()
    const back = claude.turns.filter((t) => t.system.includes('Você é Nico')).at(-1)!
    expect(back.prompt).toMatch(/Voltou do que você pediu/)
    for (const hidden of ['@clara', '@lia', '@orion']) expect(`${back.system}\n${back.prompt}`).not.toContain(hidden)
  })
})

describe('approvals in delegation threads', () => {
  function runnerWithComputer(): Runner {
    const fake = fakeEngine('claude', { delayMs: 1 })
    claude = counted(fake)
    codex = counted(fakeEngine('codex', { delayMs: 1 }))
    const engines: Record<EngineId, Engine> = { claude, codex, opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    return new Runner({
      db,
      engines,
      settings: async () => settings,
      emit: (e) => events.push(e),
      workDir: testDir('ad-work-'),
      gateway,
      computers: { call: async () => ({ result: textResult('ok') }) } as never
    })
  }

  it.each(['done', 'failed', 'cancelled'] as const)(
    'resumes the agent after approving a direct follow-up in a %s delegation thread',
    async (delState) => {
      db.saveAgent({ ...db.agent('clara')!, computer: true })
      const r = runnerWithComputer()
      const t0 = Date.now() - 60_000
      db.saveMessage({ id: 'ap-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nImplemente X', at: t0 })
      db.saveDelegation({ id: 'del-ap-closed', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'ap-root', originConversationId: 'dm', originMessageId: 'orig-ap', requestedBy: db.ownerId(), text: 'Implemente X', state: delState, createdAt: t0, endedAt: t0 + 10_000, told: true })
      db.saveMessage({ id: 'ap-person', conversationId: 'vendas', threadId: 'ap-root', author: { kind: 'person', id: db.ownerId() }, text: '@clara abra o MR', at: t0 + 30_000 })
      db.saveMessage({ id: 'ap-ask', conversationId: 'vendas', threadId: 'ap-root', author: { kind: 'agent', id: 'clara' }, text: 'Aguardando aprovação.', at: t0 + 31_000, run: { status: 'waiting_approval', depth: 1, replyTo: 'ap-person', approvalId: 'ap-1', steps: [] } })
      db.createApproval({ id: 'ap-1', hash: 'h', agentId: 'clara', conversationId: 'vendas', messageId: 'ap-ask', connectorId: COMPUTADOR, connectorName: 'Computador', tool: 'bash', args: { command: 'git push' }, why: 'Push', highRisk: false, state: 'pending', createdAt: t0 + 31_000, expiresAt: Date.now() + 60_000 })

      await r.decide('ap-1', 'approved')
      await r.idle()

      expect(db.approval('ap-1')).toMatchObject({ state: 'approved', result: 'done' })
      expect(claude.turns).toHaveLength(1)
      const replies = by('clara', 'vendas').filter((m) => m.threadId === 'ap-root')
      expect(replies).toHaveLength(2)
      expect(replies[1]?.run?.status).toBe('done')
      expect(replies[1]?.run?.handed).toBeUndefined()
      expect(db.delegation('del-ap-closed')?.state).toBe(delState)
    }
  )

  it('resumes the agent after refusing a direct follow-up in a closed delegation thread', async () => {
    db.saveAgent({ ...db.agent('clara')!, computer: true })
    const r = runnerWithComputer()
    const t0 = Date.now() - 60_000
    db.saveMessage({ id: 'ap-ref-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nImplemente X', at: t0 })
    db.saveDelegation({ id: 'del-ap-ref', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'ap-ref-root', originConversationId: 'dm', originMessageId: 'orig-ref', requestedBy: db.ownerId(), text: 'Implemente X', state: 'done', createdAt: t0, endedAt: t0 + 10_000, told: true })
    db.saveMessage({ id: 'ap-ref-person', conversationId: 'vendas', threadId: 'ap-ref-root', author: { kind: 'person', id: db.ownerId() }, text: '@clara rode o script', at: t0 + 30_000 })
    db.saveMessage({ id: 'ap-ref-ask', conversationId: 'vendas', threadId: 'ap-ref-root', author: { kind: 'agent', id: 'clara' }, text: 'Aguardando aprovação.', at: t0 + 31_000, run: { status: 'waiting_approval', depth: 1, replyTo: 'ap-ref-person', approvalId: 'ap-ref', steps: [] } })
    db.createApproval({ id: 'ap-ref', hash: 'h', agentId: 'clara', conversationId: 'vendas', messageId: 'ap-ref-ask', connectorId: COMPUTADOR, connectorName: 'Computador', tool: 'bash', args: { command: 'rm -rf dist' }, why: 'Limpar', highRisk: false, state: 'pending', createdAt: t0 + 31_000, expiresAt: Date.now() + 60_000 })

    await r.decide('ap-ref', 'refused', 'use clean em vez de rm')
    await r.idle()

    expect(db.approval('ap-ref')).toMatchObject({ state: 'refused', result: 'not_run' })
    expect(claude.turns).toHaveLength(1)
    expect(claude.turns[0]!.prompt).toContain('use clean em vez de rm')
  })

  it('still does not resume an approval belonging to a cancelled delegation', async () => {
    db.saveAgent({ ...db.agent('clara')!, computer: true })
    const r = runnerWithComputer()
    const t0 = Date.now() - 60_000
    db.saveMessage({ id: 'ap-can-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nImplemente X', at: t0 })
    db.saveDelegation({ id: 'del-ap-can', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'ap-can-root', originConversationId: 'dm', originMessageId: 'orig-can', requestedBy: db.ownerId(), text: 'Implemente X', state: 'cancelled', createdAt: t0, endedAt: t0 + 20_000, told: true })
    // Explicit run.handed belonging to the cancelled delegation: must not resume.
    db.saveMessage({ id: 'ap-can-handed', conversationId: 'vendas', threadId: 'ap-can-root', author: { kind: 'agent', id: 'clara' }, text: 'Aguardando aprovação.', at: t0 + 10_000, run: { status: 'waiting_approval', depth: 1, handed: 'del-ap-can', approvalId: 'ap-can-1', steps: [] } })
    db.createApproval({ id: 'ap-can-1', hash: 'h', agentId: 'clara', conversationId: 'vendas', messageId: 'ap-can-handed', connectorId: COMPUTADOR, connectorName: 'Computador', tool: 'bash', args: { command: 'ls' }, why: 'Listar', highRisk: false, state: 'pending', createdAt: t0 + 10_000, expiresAt: Date.now() + 60_000 })
    // Reply without run.handed that started before cancellation (at <= endedAt): also belonged to the delegation.
    db.saveMessage({ id: 'ap-can-before', conversationId: 'vendas', threadId: 'ap-can-root', author: { kind: 'agent', id: 'clara' }, text: 'Aguardando aprovação.', at: t0 + 15_000, run: { status: 'waiting_approval', depth: 1, approvalId: 'ap-can-2', steps: [] } })
    db.createApproval({ id: 'ap-can-2', hash: 'h', agentId: 'clara', conversationId: 'vendas', messageId: 'ap-can-before', connectorId: COMPUTADOR, connectorName: 'Computador', tool: 'bash', args: { command: 'ls' }, why: 'Listar', highRisk: false, state: 'pending', createdAt: t0 + 15_000, expiresAt: Date.now() + 60_000 })

    await r.decide('ap-can-1', 'approved')
    await r.decide('ap-can-2', 'approved')
    await r.idle()

    expect(claude.turns).toHaveLength(0)
  })

  it('keeps passing handed when approving inside an open delegation thread', async () => {
    db.saveAgent({ ...db.agent('clara')!, computer: true })
    const r = runnerWithComputer()
    const t0 = Date.now() - 60_000
    db.saveMessage({ id: 'ap-open-root', conversationId: 'vendas', author: { kind: 'agent', id: 'orion' }, text: '@clara, um pedido:\n\nImplemente X', at: t0 })
    db.saveDelegation({ id: 'del-ap-open', from: 'orion', to: 'clara', conversationId: 'vendas', rootId: 'ap-open-root', originConversationId: 'dm', originMessageId: 'orig-open', requestedBy: db.ownerId(), text: 'Implemente X', state: 'open', createdAt: t0 })
    db.saveMessage({ id: 'ap-open-ask', conversationId: 'vendas', threadId: 'ap-open-root', author: { kind: 'agent', id: 'clara' }, text: 'Aguardando aprovação.', at: t0 + 5_000, run: { status: 'waiting_approval', depth: 1, approvalId: 'ap-open', steps: [] } })
    db.createApproval({ id: 'ap-open', hash: 'h', agentId: 'clara', conversationId: 'vendas', messageId: 'ap-open-ask', connectorId: COMPUTADOR, connectorName: 'Computador', tool: 'bash', args: { command: 'ls' }, why: 'Listar', highRisk: false, state: 'pending', createdAt: t0 + 5_000, expiresAt: Date.now() + 60_000 })

    await r.decide('ap-open', 'approved')
    await r.idle()

    const replies = by('clara', 'vendas').filter((m) => m.threadId === 'ap-open-root')
    expect(replies).toHaveLength(2)
    expect(replies[1]?.run?.status).toBe('done')
    expect(replies[1]?.run?.handed).toBe('del-ap-open')
  })
})

