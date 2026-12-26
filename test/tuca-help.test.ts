import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_PROPOSALS, type Agent, type Connector, type EngineId, type Routine, type Settings, type Skill } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { GUIDE, guideIndex, readGuide, type GuidePage } from '../src/core/guide'
import { Runner } from '../src/core/runs'
import { builderGuide, teamFrom, tucaAgent, tucaInstructions, tucaUpToDate } from '../src/core/tuca'
import { setLang } from '../src/shared/lang'
import { proposalFrom, workspaceState } from '../src/core/tuca-help'
import { screenOf } from '../src/shared/screens'

const ready = { installed: true, loggedIn: true }
const settings: Settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: { installed: true, loggedIn: false }, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
const linear: Connector = { id: 'c-lin', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'oauth', status: 'needs_auth', error: 'O Linear pediu pra entrar de novo.', tools: [] }
const agent = (id: string, handle: string, extra: Partial<Agent> = {}): Agent => ({ id, name: handle[0]!.toUpperCase() + handle.slice(1), handle, role: '', color: 'sky', instructions: 'Você tria tickets.', modelId: 'sonnet', effort: 'low', limit: 100_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const lia = agent('a1', 'lia', { grants: { 'c-lin': 'read' } })
const theo = agent('a2', 'theo')
const ctx = {
  agents: [lia, theo],
  conversations: [
    { id: 'dm1', kind: 'dm' as const, name: 'a1', members: ['a1'] },
    { id: 'eng', kind: 'channel' as const, name: 'engenharia', members: ['a1'] }
  ],
  connectors: [linear],
  usable: (id: string) => id === 'sonnet' || id === 'haiku'
}

describe("the Tuca's proposals for what exists", () => {
  it('keeps proposed instructions over the recommendation exactly as provided', () => {
    const instructions = ` ${'x'.repeat(32_000)} END\n`
    const result = proposalFrom('propose_agent_change', { agent: 'lia', instructions: instructions }, ctx)
    expect(result.proposal?.kind === 'agent' && result.proposal.changes.instructions).toBe(instructions)
  })

  it('proposes only what changes in an agent, checked like the screens check it', () => {
    const r = proposalFrom('propose_agent_change', { agent: '@lia', model: 'haiku', effort: 'low', instructions: 'Você tria tickets.', connectors: [{ connector: 'linear', level: 'write' }], limit: 200000, reason: 'Mais barato' }, ctx)
    expect(r.proposal).toEqual({ kind: 'agent', agentId: 'a1', changes: { modelId: 'haiku', grants: { 'c-lin': 'read_write' }, limit: 200000 }, before: { modelId: 'sonnet', grants: { 'c-lin': 'read' }, limit: 100000 }, reason: 'Mais barato' })
    expect(proposalFrom('propose_agent_change', { agent: 'lia', effort: 'low' }, ctx).error).toContain('Nada mudaria')
    expect(proposalFrom('propose_agent_change', { agent: 'nina', web: false }, ctx).error).toContain('"nina"')
    expect(proposalFrom('propose_agent_change', { agent: 'lia', model: 'gpt-5.5' }, ctx).error).toContain('não dá pra usar')
    expect(proposalFrom('propose_agent_change', { agent: 'lia', connectors: [{ connector: 'Jira' }] }, ctx).error).toContain('"Jira"')
    // An empty list takes every connector away.
    expect(proposalFrom('propose_agent_change', { agent: 'lia', connectors: [] }, ctx).proposal).toMatchObject({ changes: { grants: {} } })
  })

  it('proposes a routine in the DM or a channel the agent is in', () => {
    const dm = proposalFrom('propose_routine', { agent: 'lia', name: 'Resumo', request: 'Resuma os tickets do dia.', days: [1, 2, 3, 4, 5, 5, 9], time: '09:00' }, ctx)
    expect(dm.proposal).toEqual({ kind: 'routine', routine: { name: 'Resumo', agentId: 'a1', conversationId: 'dm1', prompt: 'Resuma os tickets do dia.', schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }, enabled: true } })
    expect(proposalFrom('propose_routine', { agent: 'lia', name: 'R', request: 'p', days: [1], time: '9h', where: '#engenharia' }, ctx).error).toContain('HH:MM')
    expect(proposalFrom('propose_routine', { agent: 'lia', name: 'R', request: 'p', days: [1], time: '09:30', where: '#engenharia', once: true }, ctx).proposal).toMatchObject({ routine: { conversationId: 'eng', schedule: { once: true } } })
    expect(proposalFrom('propose_routine', { agent: 'theo', name: 'R', request: 'p', days: [1], time: '09:30', where: 'engenharia' }, ctx).error).toContain('não está em #engenharia')
    // Theo has no DM yet: it opens when the routine is applied.
    expect(proposalFrom('propose_routine', { agent: 'theo', name: 'R', request: 'p', days: [0], time: '18:00' }, ctx).proposal).toMatchObject({ routine: { conversationId: '' } })
  })

  it('proposes a channel with agents that exist and a name that is free', () => {
    expect(proposalFrom('propose_channel', { name: 'Suporte VIP', agents: ['lia', '@theo', 'lia'], topic: 'Clientes grandes' }, ctx).proposal).toEqual({ kind: 'channel', name: 'suporte-vip', members: ['a1', 'a2'], topic: 'Clientes grandes' })
    expect(proposalFrom('propose_channel', { name: 'Engenharia', agents: ['lia'] }, ctx).error).toContain('Já existe')
    expect(proposalFrom('propose_channel', { name: 'novo', agents: [] }, ctx).error).toContain('quais agentes')
  })

  it('proposes a color change, and only when it differs', () => {
    const r = proposalFrom('propose_agent_change', { agent: 'lia', color: 'rose' }, ctx)
    expect(r.proposal).toEqual({ kind: 'agent', agentId: 'a1', changes: { color: 'rose' }, before: { color: 'sky' } })
    expect(proposalFrom('propose_agent_change', { agent: 'lia', color: 'sky' }, ctx).error).toContain('Nada mudaria')
    expect(proposalFrom('propose_agent_change', { agent: 'lia', color: 'dourado' }, ctx).error).toContain('Nada mudaria')
  })

  it('proposes skills the agent starts or stops following, by name', () => {
    const skill = (id: string, name: string, agents: string[] = []): Skill => ({ id, name, description: 'quando usar', body: 'receita', agents, state: 'active', createdAt: 0, updatedAt: 0 })
    const sctx = { ...ctx, skills: [skill('s1', 'testes-do-core', ['a2'])] }
    const r = proposalFrom('propose_agent_change', { agent: 'lia', skills: [{ skill: 'testes-do-core', on: true }] }, sctx)
    expect(r.proposal).toEqual({ kind: 'agent', agentId: 'a1', changes: {}, before: {}, skills: [{ skillId: 's1', on: true }] })
    // A name the library doesn't have is refused, not silently ignored.
    expect(proposalFrom('propose_agent_change', { agent: 'lia', skills: [{ skill: 'nao-existe', on: true }] }, sctx).error).toContain('nao-existe')
    // The only one who follows a skill can't be taken off it: an empty list is everyone.
    const alone = { ...ctx, skills: [skill('s3', 'so-dela', ['a1'])] }
    expect(proposalFrom('propose_agent_change', { agent: 'lia', skills: [{ skill: 'so-dela', on: false }] }, alone).error).toContain('arquive a skill')
    // Following a skill that everyone already follows changes nothing.
    const everyone = { ...ctx, skills: [skill('s2', 'geral')] }
    expect(proposalFrom('propose_agent_change', { agent: 'lia', skills: [{ skill: 'geral', on: true }] }, everyone).error).toContain('Nada mudaria')
  })

  it('refuses to take the whole team off a skill for all, as the agent page does', () => {
    const skill = (id: string, name: string, agents: string[] = []): Skill => ({ id, name, description: 'quando usar', body: 'receita', agents, state: 'active', createdAt: 0, updatedAt: 0 })
    // Lia is the whole team: "everyone but Lia" is empty, and an empty list is everyone again.
    const whole = { ...ctx, agents: [lia], skills: [skill('s2', 'geral')] }
    expect(proposalFrom('propose_agent_change', { agent: 'lia', skills: [{ skill: 'geral', on: false }] }, whole).error).toContain('arquive a skill')
    // With someone else on the team, the same request is a real change.
    const two = { ...ctx, skills: [skill('s2', 'geral')] }
    expect(proposalFrom('propose_agent_change', { agent: 'lia', skills: [{ skill: 'geral', on: false }] }, two).proposal).toMatchObject({ skills: [{ skillId: 's2', on: false }] })
  })
})

describe('a team, proposed at once', () => {
  const each = (nome: string, extra: Record<string, unknown> = {}) => ({ name: nome, role: 'Pesquisa', instructions: `Você é ${nome}.`, ...extra })
  const tctx = { usable: (id: string) => id === 'sonnet', fallbackModel: 'sonnet', connectors: [linear], channels: ['geral'] }

  it('makes each agent like propose_agent, and the channel they share', () => {
    const r = teamFrom({ agents: [each('Rafa', { connectors: [{ connector: 'Linear' }] }), each('Bia', { model: 'opus' })], channel: { name: 'Lançamento', topic: 'O lançamento do app' }, reason: 'Dividir o trabalho' }, tctx)
    expect(r.proposal).toMatchObject({ kind: 'team', channel: { name: 'lancamento', topic: 'O lançamento do app' }, reason: 'Dividir o trabalho' })
    const team = r.proposal as Extract<typeof r.proposal, { kind: 'team' }>
    expect(team.agents.map((a) => [a.name, a.modelId, a.grants])).toEqual([['Rafa', 'sonnet', { 'c-lin': 'read' }], ['Bia', 'sonnet', {}]])
  })

  it('says what to fix', () => {
    expect(teamFrom({ agents: [each('Rafa')] }, tctx).error).toContain('de 2 a 8')
    expect(teamFrom({ agents: [each('Rafa'), each('rafa')] }, tctx).error).toContain('Dois agentes')
    expect(teamFrom({ agents: [each('Rafa'), { name: 'Bia' }] }, tctx).error).toContain('Agente 2')
    expect(teamFrom({ agents: [each('Rafa'), each('Bia')], channel: { name: 'Geral' } }, tctx).error).toContain('#geral')
    expect(teamFrom({ agents: [each('Rafa'), each('Bia')] }, tctx).proposal).not.toHaveProperty('channel') // a team without a channel
  })
})

describe('what the Tuca sees of the workspace', () => {
  const routine: Routine = { id: 'r1', name: 'Bom dia', agentId: 'a1', conversationId: 'eng', prompt: 'p', schedule: { days: [1], time: '09:00' }, enabled: true, nextAt: Date.UTC(2026, 10, 10, 12), lastAt: Date.UTC(2026, 10, 3, 12), lastMessageId: 'm9', createdAt: 1 }
  const state = (area?: string): string =>
    workspaceState(area, {
      settings: { ...settings, paused: true },
      connectors: [linear],
      agents: [lia, { ...theo, used: 120_000 }],
      conversations: ctx.conversations,
      routines: [routine],
      approvals: [],
      failures: [{ agentId: 'a1', conversationId: 'eng', at: Date.UTC(2026, 10, 5, 12), status: 'failed', error: 'O Linear pediu pra entrar de novo.' }],
      lastRun: () => ({ status: 'failed', error: 'Sem acesso ao Linear.' }),
      now: Date.UTC(2026, 10, 5, 13)
    })

  it('says what is wrong: sign-ins, connector errors, used-up limits, failed routines and replies', () => {
    const all = state()
    expect(all).toContain('PAUSADO')
    expect(all).toContain('Codex: instalado, sem login')
    expect(all).toContain('Linear: pede login · O Linear pediu pra entrar de novo.')
    expect(all).toContain('Theo (@theo): Claude Code · Sonnet')
    expect(all).toContain('(ESGOTADO)')
    expect(all).toContain('Bom dia (Lia, #engenharia): ligada')
    expect(all).toContain('(failed: Sem acesso ao Linear.)')
    expect(all).toContain('Lia · #engenharia · failed: O Linear pediu pra entrar de novo.')
  })

  it('shows one area when asked', () => {
    const only = state('conectores')
    expect(only).toContain('## Conectores')
    expect(only).not.toContain('## Agentes')
    expect(only).not.toContain('## Motores')
  })
})

describe('the guide and the screen links', () => {
  const pages: GuidePage[] = [{ slug: 'rotinas', title: 'Rotinas', summary: 'Pedidos que rodam sozinhos.', body: 'Em **Rotinas**…' }]
  it('lists the pages and reads one, or says which exist', () => {
    expect(guideIndex(pages)).toBe('- rotinas: Rotinas. Pedidos que rodam sozinhos.')
    expect(readGuide('Rotinas', pages)).toEqual({ text: '# Rotinas\n\nEm **Rotinas**…' })
    expect(readGuide('nada', pages)).toMatchObject({ error: true, text: expect.stringContaining('rotinas') })
    for (const p of GUIDE) expect(p.title && p.summary && p.body).toBeTruthy()
  })

  it('turns #abrir/ links into screens, and nothing else', () => {
    expect(screenOf('#abrir/conectores')?.screen?.view).toBe('connectors') // the id of before, still a link
    expect(screenOf('#abrir/connectors')?.screen?.view).toBe('connectors')
    expect(screenOf('#abrir/settings/models')?.screen).toMatchObject({ view: 'settings', tab: 'modelos' })
    expect(screenOf('#abrir/configuracoes/modelos')?.screen).toMatchObject({ view: 'settings', tab: 'modelos' })
    expect(screenOf('#abrir/agent/lia')).toEqual({ agentHandle: 'lia' })
    expect(screenOf('#abrir/configuracoes/modelos')?.screen).toMatchObject({ view: 'settings', tab: 'modelos' })
    expect(screenOf('#abrir/agente/lia')).toEqual({ agentHandle: 'lia' })
    expect(screenOf('#abrir/nada')).toBeUndefined()
    expect(screenOf('https://example.com')).toBeUndefined()
    expect(screenOf('#wiki/Pessoas')).toBeUndefined()
  })
})

it('brings a Tuca made before up to date, unless his instructions were rewritten', () => {
  const old = { ...tucaAgent('sonnet', [], 1000), role: 'Monta agentes', instructions: 'Você é o Tuca, quem monta os agentes deste time. A pessoa te conta…' }
  expect(tucaUpToDate(old)).toMatchObject({ role: 'Recebe seus pedidos e cuida do time', instructions: tucaInstructions() })
  // The role he had while he only helped with the app is old too.
  expect(tucaUpToDate({ ...tucaAgent('sonnet', []), role: 'Te ajuda com o Tucano' })?.role).toBe('Recebe seus pedidos e cuida do time')
  expect(tucaUpToDate({ ...old, role: 'Meu ajudante', instructions: 'Outra coisa.' })).toBeUndefined()
  expect(tucaUpToDate(tucaAgent('sonnet', [], 1000))).toBeUndefined() // already current
})

it('finds the replies that failed lately, with their error and nothing they said', () => {
  const db = new Db(':memory:')
  db.createConversation({ id: 'c', kind: 'channel', name: 'c', members: [] })
  const now = Date.now()
  db.saveMessage({ id: 'ok', conversationId: 'c', author: { kind: 'agent', id: 'a1' }, text: 'tudo certo', at: now - 1000, run: { status: 'done', steps: [] } })
  db.saveMessage({ id: 'bad', conversationId: 'c', author: { kind: 'agent', id: 'a1' }, text: 'SEGREDO DA CONVERSA', at: now - 500, run: { status: 'failed', steps: [], error: 'O motor caiu.' } })
  db.saveMessage({ id: 'old', conversationId: 'c', author: { kind: 'agent', id: 'a1' }, text: 'x', at: now - 10 * 86_400_000, run: { status: 'failed', steps: [], error: 'Antigo.' } })
  expect(db.recentFailures(now - 7 * 86_400_000)).toEqual([{ agentId: 'a1', conversationId: 'c', at: now - 500, status: 'failed', error: 'O motor caiu.' }])
})

describe('the Tuca helping, in a conversation', () => {
  let db: Db
  let gateway: Gateway
  let runner: Runner
  const turns: Turn[] = []
  const results: unknown[] = []
  let calls: { tool: string; args: Record<string, unknown> }[] = []

  // Calls each planned tool through the gateway, as a model would.
  const scripted: Engine = {
    id: 'claude',
    async *run(turn) {
      turns.push(turn)
      if (turn.mcpUrl && calls.length) {
        const client = new Client({ name: 'scripted', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
        for (const c of calls) results.push(await client.callTool({ name: c.tool, arguments: c.args }))
        await client.close()
      }
      yield { type: 'done', text: 'pronto', usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 } }
    }
  }

  beforeEach(async () => {
    db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-db-')), 'test.db'))
    gateway = new Gateway()
    await gateway.start()
    turns.length = 0
    results.length = 0
    calls = []
    const engines: Record<EngineId, Engine> = { claude: scripted, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-work-')), gateway, connectors: { list: () => [linear], call: async () => ({ content: [] }) } })
    db.saveAgent(lia)
    const tuca = tucaAgent('sonnet', ['lia'], 1000)
    db.saveAgent(tuca)
    db.createConversation({ id: 'd1', kind: 'dm', name: tuca.id, members: [tuca.id] })
  })

  afterEach(async () => {
    await gateway.stop()
  })

  it('has the guide, the screens and the team with handles in his prompt, and reads the guide and the workspace', async () => {
    calls = [
      { tool: 'read_guide', args: { page: GUIDE[0]?.slug ?? 'nada' } },
      { tool: 'workspace_state', args: { area: 'conectores' } }
    ]
    await runner.send('d1', 'por que a Lia não responde?')
    await runner.idle()
    expect(turns[0]!.system).toContain('## O guia do Tucano')
    expect(turns[0]!.system).toContain('(#abrir/connectors)')
    expect(turns[0]!.prompt).toContain('Lia (@lia)')
    const texts = results.map((r) => (r as { content: { text: string }[] }).content[0]!.text)
    if (GUIDE.length) expect(texts[0]).toContain(`# ${GUIDE[0]!.title}`)
    expect(texts[1]).toContain('Linear: pede login')
    const reply = db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')!
    expect(reply.run?.steps.map((s) => s.label)).toEqual(expect.arrayContaining(['Olhou o workspace']))
  })

  it('proposes a change as a card, and nothing changes', async () => {
    calls = [{ tool: 'propose_agent_change', args: { agent: 'lia', model: 'haiku', reason: 'Mais barato pra triagem' } }]
    await runner.send('d1', 'a Lia está cara')
    await runner.idle()
    const reply = db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')!
    expect(reply.run?.proposals).toEqual([{ id: expect.any(String), kind: 'agent', agentId: 'a1', changes: { modelId: 'haiku' }, before: { modelId: 'sonnet' }, reason: 'Mais barato pra triagem' }])
    expect(db.agent('a1')?.modelId).toBe('sonnet')
  })

  it('writes feedback for the people who make Tucano as a card, and sends nothing himself', async () => {
    const sent: unknown[] = []
    const engines: Record<EngineId, Engine> = { claude: scripted, codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    runner = new Runner({ db, engines, settings: async () => settings, emit: (e) => sent.push(e), workDir: mkdtempSync(join(tmpdir(), 'ad-work-')), gateway, feedbackOn: () => true })
    calls = [{ tool: 'propose_feedback', args: { kind: 'bug', text: '  A rotina das 9h não roda depois que o Mac acorda.  ' } }]
    await runner.send('d1', 'a rotina das 9h nunca roda quando eu abro o Mac, isso é bug?')
    await runner.idle()
    expect(turns[0]!.system).toContain('propose_feedback')
    expect((results[0] as { isError?: boolean }).isError).toBeFalsy()
    const reply = db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')!
    expect(reply.run?.feedbackDraft).toEqual({ kind: 'bug', message: 'A rotina das 9h não roda depois que o Mac acorda.' })
    expect(reply.run?.steps.map((s) => s.label)).toEqual(expect.arrayContaining(['Escreveu um feedback']))
  })

  it("has no feedback tool where sending feedback is off, and says what's missing in an empty one", async () => {
    calls = [{ tool: 'propose_feedback', args: { kind: 'idea', text: 'Um modo escuro mais escuro.' } }]
    await runner.send('d1', 'queria um modo escuro mais escuro')
    await runner.idle()
    expect((results[0] as { isError?: boolean }).isError).toBe(true)
    expect(db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')?.run?.feedbackDraft).toBeUndefined()
    const { feedbackFrom } = await import('../src/core/tuca-help')
    expect(feedbackFrom({ kind: 'idea', text: '   ' }).error).toBeTruthy()
    expect(feedbackFrom({ kind: 'whatever', text: 'x' }).draft).toEqual({ kind: 'bug', message: 'x' })
  })

  it('lets any agent propose, but only the Tuca reads the guide and the workspace', async () => {
    db.createConversation({ id: 'd2', kind: 'dm', name: 'a1', members: ['a1'] })
    calls = [
      { tool: 'workspace_state', args: {} },
      { tool: 'read_guide', args: { page: 'rotinas' } },
      { tool: 'propose_channel', args: { name: 'suporte', agents: ['lia'] } }
    ]
    await runner.send('d2', 'cria um canal de suporte comigo')
    await runner.idle()
    expect(turns[0]!.system).not.toContain('## O guia do Tucano')
    expect(results.slice(0, 2).map((r) => (r as { isError?: boolean }).isError)).toEqual([true, true])
    const reply = db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')!
    expect(reply.run?.proposals?.[0]).toMatchObject({ kind: 'channel', name: 'suporte', members: ['a1'] })
  })

  it('puts several proposals in one reply, each its own card, and none of them happens yet', async () => {
    db.saveAgent(theo)
    calls = [
      { tool: 'propose_agent_change', args: { agent: 'lia', model: 'haiku' } },
      { tool: 'propose_agent_change', args: { agent: 'theo', effort: 'high' } },
      { tool: 'propose_routine', args: { agent: 'lia', name: 'Resumo', request: 'Resuma.', days: [1], time: '09:00' } },
      { tool: 'propose_channel', args: { name: 'suporte', agents: ['lia', 'theo'] } },
      // The same agent again: replaces the first card about Lia, in place.
      { tool: 'propose_agent_change', args: { agent: 'lia', model: 'haiku', web: false } }
    ]
    await runner.send('d1', 'migra todo mundo')
    await runner.idle()
    const reply = db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')!
    expect(reply.run?.proposal).toBeUndefined()
    expect(reply.run?.proposals?.map((p) => p.kind)).toEqual(['agent', 'agent', 'routine', 'channel'])
    expect(reply.run?.proposals?.[0]).toMatchObject({ agentId: 'a1', changes: { modelId: 'haiku', web: false } })
    expect(reply.run?.steps.filter((s) => s.label.startsWith('Propôs')).length).toBe(5)
    // What the tool tells the model: send the rest now, not one per reply.
    const told = results.map((r) => (r as { content: { text: string }[] }).content[0]!.text)
    expect(told[0]).toContain('nesta mesma resposta')
    expect(told.join('\n')).not.toMatch(/Uma proposta por resposta|a próxima troca esta/)
    expect(db.agent('a1')?.modelId).toBe('sonnet')
    expect(db.conversations().some((c) => c.name === 'suporte')).toBe(false)
  })

  it('lets a routine and a channel name an agent proposed earlier in the same reply', async () => {
    calls = [
      { tool: 'propose_routine', args: { agent: 'Bia', name: 'Cedo', request: 'Bom dia.', days: [1], time: '08:00' } }, // no Bia yet
      { tool: 'propose_agent', args: { name: 'Bia', role: 'Agenda', instructions: 'Você organiza a agenda.' } },
      { tool: 'propose_routine', args: { agent: 'Bia', name: 'Cedo', request: 'Bom dia.', days: [1], time: '08:00' } },
      { tool: 'propose_routine', args: { agent: 'bia', name: 'Canal', request: 'x', days: [1], time: '08:00', where: 'engenharia' } },
      { tool: 'propose_channel', args: { name: 'agenda', agents: ['lia', 'Bia'] } },
      { tool: 'propose_agent_change', args: { agent: 'Bia', web: false } }
    ]
    await runner.send('d1', 'quero a Bia com uma rotina e um canal')
    await runner.idle()
    const errs = results.map((r) => (r as { isError?: boolean }).isError ?? false)
    expect(errs).toEqual([true, false, false, true, false, true])
    const reply = db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')!
    expect(reply.run?.agentDraft?.name).toBe('Bia')
    expect(reply.run?.proposals).toEqual([
      expect.objectContaining({ kind: 'routine', routine: expect.objectContaining({ agentId: '', conversationId: '' }), needs: ['Bia'] }),
      expect.objectContaining({ kind: 'channel', name: 'agenda', members: ['a1'], needs: ['Bia'] })
    ])
  })

  it('stops at the most cards one reply holds', async () => {
    calls = Array.from({ length: MAX_PROPOSALS + 1 }, (_, i) => ({ tool: 'propose_channel', args: { name: `c${i}`, agents: ['lia'] } }))
    await runner.send('d1', 'muitos canais')
    await runner.idle()
    const reply = db.messages().find((m) => m.author.kind === 'agent' && m.text === 'pronto')!
    expect(reply.run?.proposals?.length).toBe(MAX_PROPOSALS)
    expect((results.at(-1) as { isError?: boolean }).isError).toBe(true)
  })
})

describe("the Tuca's prompt, for several changes", () => {
  it('sends them all at once instead of one per message, in both languages', () => {
    for (const lang of ['pt', 'en'] as const) {
      setLang(lang)
      const text = tucaInstructions()
      expect(text).not.toMatch(/uma (proposta|card)[^.]*por (vez|mensagem|resposta)|one (proposal|card)[^.]*(at a time|per (message|reply))/i)
      expect(text).toMatch(lang === 'pt' ? /todas as propostas de uma vez, na mesma resposta/ : /all the proposals at once, in the same reply/)
      expect(text).toMatch(lang === 'pt' ? /Nunca uma por mensagem/ : /Never one per message/)
      expect(builderGuide({ me: 'Edu' })).toMatch(lang === 'pt' ? /não uma por mensagem/ : /not one per message/)
    }
    setLang('pt')
  })

  it('brings a Tuca still on the instructions from before up to date, and leaves hand-written ones alone', () => {
    // Last came how his proposals go in (at once, with Desfazer): before it, every card waited for a click.
    const CLICK: Record<'pt' | 'en', [string, string][]> = {
      pt: [
        ['a pessoa desfaz ou ajusta pedindo.', 'a pessoa ajusta no card ou pedindo.'],
        ['com um canal pra eles. Depois, sugira', 'com um canal pra eles. Depois que a pessoa criar, sugira'],
        ['- Cada proposta vira um card. Como ela entra (na hora, com Desfazer, ou esperando a pessoa confirmar) está em "Como suas propostas entram". Não pergunte "posso aplicar?" nem "quer que eu crie?": proponha direto.', '- Cada proposta vira um card com Aplicar e Descartar: é a pessoa quem confirma.'],
        ['Elas aparecem juntas, num grupo. Nunca uma por mensagem esperando a pessoa.', 'Elas aparecem juntas, num grupo com "Aplicar todos". Nunca uma por mensagem esperando a pessoa aplicar.'],
        ['- Depois de propor, uma frase curta basta: o que você fez, ou o que falta ela confirmar.', '- Depois de propor, uma frase curta basta.']
      ],
      en: [
        ['the person undoes it or asks for a change.', 'the person adjusts it on the card or by asking.'],
        ['with a channel for them. Then suggest', 'with a channel for them. Once the person creates it, suggest'],
        ['- Each proposal becomes a card. How it goes in (right away, with Undo, or waiting for the person to confirm) is in "How your proposals go in". Don\'t ask "can I apply it?" or "want me to create it?": just propose.', '- Each proposal becomes a card with Apply and Discard: the person confirms.'],
        ['They show up together, in a group. Never one per message waiting for the person.', 'They show up together, in a group with "Apply all". Never one per message waiting for the person to apply it.'],
        ['- After proposing, one short sentence is enough: what you did, or what is left for them to confirm.', '- After proposing, one short sentence is enough.']
      ]
    }
    // Last of all he came to take the person's requests and pass them on to the team: before it he only
    // helped with the app, and his instructions opened straight on "Faça, não ensine".
    const HELPER: Record<'pt' | 'en', { opening: string; from: string; saw: [string, string] }> = {
      pt: {
        opening: 'Você é o Tuca, quem ajuda a pessoa com o Tucano: faz por ela o que dá (monta agentes e times, ajusta os agentes que existem, cria rotinas e canais), descobre por que algo não está funcionando e explica o resto.',
        from: 'Faça, não ensine:',
        saw: ['- Com ver_estado você vê configurações', '- Você vê configurações']
      },
      en: {
        opening: "You are Tuca, the one who helps the person with Tucano: you do for them what you can (build agents and teams, change the agents there are, make routines and channels), find out why something isn't working and explain the rest.",
        from: "Do it, don't teach it:",
        saw: ['- With ver_estado you see settings', '- You see settings']
      }
    }
    // Last of all the tools and their arguments moved to English: before, he was taught pedir, substitui,
    // instrucoes and the Portuguese tool names. Every version before has them.
    const RENAMED: [string, string][] = [
      ['do_it_myself', 'fazer_eu_mesmo'],
      ['propose_agent_change', 'propor_ajuste'],
      ['propose_routine_action', 'propor_rotinas'],
      ['propose_agent', 'propor_agente'],
      ['propose_team', 'propor_time'],
      ['read_guide', 'ler_guia'],
      ['workspace_state', 'ver_estado'],
      ['propose_feedback', 'propor_feedback'],
      ['propose_routine', 'propor_rotina'],
      ['propose_channel', 'propor_canal'],
      ['read_routines', 'ler_rotinas'],
      ['read_agent', 'ler_agente'],
      ['propose_archive', 'propor_arquivar'],
      ['(instead_of)', '(no_lugar_de)']
    ]
    const RENAMED_WORDS: Record<'pt' | 'en', [string, string][]> = {
      pt: [['com delegate,', 'com pedir,'], ['com replaces e', 'com substitui e'], ['em instructions o', 'em instrucoes o']],
      en: [['with delegate,', 'with pedir,'], ['with replaces and', 'with substitui and'], ['in instructions, with', 'in instrucoes, with']]
    }
    const renamed = (lang: 'pt' | 'en'): string => {
      setLang(lang)
      return [...RENAMED, ...RENAMED_WORDS[lang]].reduce((t, [now, then]) => (expect(t).toContain(now), t.replaceAll(now, then)), tucaInstructions())
    }
    // Before that he came to read what exists before changing it (ler_rotinas, ler_agente, substitui):
    // every version before lacks those two lines.
    const unread = (lang: 'pt' | 'en'): string => {
      const now = renamed(lang)
      for (const line of [/\n- (?:Antes de mexer no que existe|Before touching what exists)[^\n]*/, /\n- (?:Mudar as instruções de um agente|Changing an agent's instructions)[^\n]*/]) expect(now).toMatch(line)
      return now.replace(/\n- (?:Antes de mexer no que existe|Before touching what exists)[^\n]*/, '').replace(/\n- (?:Mudar as instruções de um agente|Changing an agent's instructions)[^\n]*/, '')
    }
    const helper = (lang: 'pt' | 'en'): string => {
      const now = unread(lang)
      const h = HELPER[lang]
      expect(now).toContain(h.from)
      expect(now).toContain(h.saw[0])
      return `${h.opening}\n\n${now.slice(now.indexOf(h.from))}`.replace(h.saw[0], h.saw[1])
    }
    // Before that came the feedback rule (propose_feedback): every version before lacks it.
    const unfed = (lang: 'pt' | 'en'): string => helper(lang).replace(/\n- (?:Se for um bug do Tucano|If it's a bug in Tucano)[^\n]*/, '')
    const clicked = (lang: 'pt' | 'en'): string => CLICK[lang].reduce((t, [now, then]) => (expect(t).toContain(now), t.replace(now, then)), unfed(lang))
    // Before that, the rule on several new agents in one reply: every version before lacks it.
    const lastRule = (lang: 'pt' | 'en'): string => clicked(lang).replace(/\n- (?:Mais de um agente novo|More than one new agent)[^\n]*/, '')
    const before = (lang: 'pt' | 'en'): string => {
      setLang(lang)
      // The lines that changed, as they were: the links he is taught, which carried a Portuguese
      // id (#abrir/conectores) before the screen ids lost the language.
      return lastRule(lang).replace(/#abrir\/connectors/g, '#abrir/conectores').replace('#abrir/agent/<handle>', '#abrir/agente/<handle>')
    }
    for (const lang of ['pt', 'en'] as const) {
      const old = { ...tucaAgent('sonnet', [], 1000), instructions: before(lang) }
      setLang(lang)
      expect(clicked(lang)).not.toBe(tucaInstructions())
      expect(unfed(lang)).not.toBe(tucaInstructions())
      expect(helper(lang)).not.toBe(tucaInstructions())
      expect(unread(lang)).not.toBe(tucaInstructions())
      expect(renamed(lang)).not.toBe(tucaInstructions())
      expect(tucaUpToDate({ ...old, instructions: renamed(lang) })?.instructions).toBe(tucaInstructions())
      expect(tucaUpToDate({ ...old, instructions: unread(lang) })?.instructions).toBe(tucaInstructions())
      expect(tucaUpToDate({ ...old, instructions: helper(lang) })?.instructions).toBe(tucaInstructions())
      expect(tucaUpToDate({ ...old, instructions: unfed(lang) })?.instructions).toBe(tucaInstructions())
      expect(tucaUpToDate({ ...old, instructions: clicked(lang) })?.instructions).toBe(tucaInstructions())
      expect(tucaUpToDate({ ...old, instructions: lastRule(lang) })?.instructions).toBe(tucaInstructions())
      expect(tucaUpToDate(old)?.instructions).toBe(tucaInstructions())
      expect(tucaUpToDate({ ...old, instructions: `${old.instructions}\nMinha regra.` })).toBeUndefined()
      expect(tucaUpToDate({ ...old, instructions: tucaInstructions() })).toBeUndefined()
    }
    setLang('pt')
  })
})

describe("the Tuca's skill ticks with the Tuca on the team (#791)", () => {
  const tuca: Agent = { ...agent('t0', 'Tuca'), kind: 'tuca' }
  const skill = (id: string, name: string, agents: string[] = []): Skill => ({ id, name, description: 'quando usar', body: 'receita', agents, state: 'active', createdAt: 0, updatedAt: 0 })

  it('proposes taking Lia off a skill for all when the Tuca is the other one who follows it', () => {
    const sctx = { ...ctx, agents: [lia], everyone: [lia, tuca], skills: [skill('s2', 'geral')] }
    const r = proposalFrom('propose_agent_change', { agent: 'lia', skills: [{ skill: 'geral', on: false }] }, sctx)
    expect(r.error).toBeUndefined()
    expect(r.proposal).toMatchObject({ skills: [{ skillId: 's2', on: false }] })
  })
})
