// The Tuca reads what exists before changing it, and changes it in place instead of making it again:
// the routines (each whole, with its id), one agent (its instructions whole), a routine changed with
// replaces (never a second one next to it), one made off, routines deleted or turned on and off at
// once, agents archived at once and a new @handle, checked against every agent there is.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Agent, Connector, Conversation, Routine, Skill } from '../src/shared/types'
import { setLang } from '../src/shared/lang'
import { cleanHandle, proposalFrom, readAgent, readRoutines, type ProposalCtx, type ReadCtx } from '../src/core/tuca-help'
import { renameMention, splitChange } from '../src/core/tuca-apply'
import { Db } from '../src/core/db'
import { Routines } from '../src/core/routines'

const agent = (id: string, handle: string, extra: Partial<Agent> = {}): Agent => ({ id, name: handle[0]!.toUpperCase() + handle.slice(1), handle, role: '', color: 'sky', instructions: 'Você tria tickets.', modelId: 'sonnet', effort: 'low', limit: 100_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra })
const long = `Leia os tickets novos.\n${'Separe por prioridade e escreva um resumo. '.repeat(200)}\nFIM`
const lia = agent('a1', 'lia', { role: 'Suporte', grants: { 'c-lin': 'read_write' }, instructions: long, fallbackModelId: 'haiku', web: false, computer: true, folders: [{ name: 'site', path: '/Users/edu/site', readOnly: true }], reportsTo: 'a2' })
const theo = agent('a2', 'theo')
const velho = agent('a3', 'velho', { archived: true })
const linear: Connector = { id: 'c-lin', name: 'Linear', kind: 'remote', url: 'https://mcp.linear.app/mcp', auth: 'oauth', status: 'connected', tools: [] }
const conversations: Conversation[] = [
  { id: 'dm1', kind: 'dm', name: 'a1', members: ['a1'] },
  { id: 'dm2', kind: 'dm', name: 'a2', members: ['a2'] },
  { id: 'eng', kind: 'channel', name: 'engenharia', members: ['a1', 'a2'] }
]
const routine = (id: string, extra: Partial<Routine> = {}): Routine => ({ id, name: 'Resumo', agentId: 'a1', conversationId: 'dm1', prompt: 'Resuma os tickets.', schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }, enabled: true, createdAt: 1, ...extra })
const resumo = routine('r1', { prompt: long, schedule: { days: [1, 2, 3, 4, 5], time: '09:00', times: ['09:00', '15:00'] } })
const mensal = routine('r2', { name: 'Fechamento', schedule: { days: [0, 1, 2, 3, 4, 5, 6], time: '18:00', monthDay: 5 }, enabled: false })
const gancho = routine('r3', { name: 'Deploy', agentId: 'a2', conversationId: 'eng', trigger: { kind: 'webhook', token: 't' } })
const doVelho = routine('r4', { name: 'Antiga', agentId: 'a3', conversationId: 'dm1', enabled: false })
const skill = (id: string, name: string, agents: string[]): Skill => ({ id, name, description: 'quando usar', body: 'receita', agents, state: 'active', createdAt: 0, updatedAt: 0 })

const read: ReadCtx = { agents: [lia, theo, velho], routines: [resumo, mensal, gancho, doVelho], conversations, connectors: [linear], skills: [skill('s1', 'triagem', ['a1']), skill('s2', 'tom-da-casa', []), skill('s3', 'outra', ['a2'])] }
const ctx: ProposalCtx = { agents: [lia, theo], conversations, connectors: [linear], usable: (id) => id === 'sonnet' || id === 'haiku', routines: [resumo, mensal, gancho, doVelho], everyone: [lia, theo, velho, agent('t', 'tuca', { kind: 'tuca' })] }
const json = (text: string): unknown => JSON.parse(text.slice(text.indexOf('\n') + 1))

afterEach(() => setLang('pt'))

describe('reading what exists', () => {
  it('lists every routine with its id, the request whole, its rule, where it runs and whether it is on', () => {
    const r = readRoutines({}, read)
    expect(r.error).toBeUndefined()
    const list = json(r.text) as Record<string, unknown>[]
    expect(list.map((x) => x['id'])).toEqual(['r2', 'r1', 'r3', 'r4'])
    const one = list.find((x) => x['id'] === 'r1')!
    expect(one).toMatchObject({ name: 'Resumo', agent: '@lia', agent_name: 'Lia', where: 'dm', enabled: true, days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'] })
    // The request is never cut.
    expect(one['request']).toBe(long)
    expect(list.find((x) => x['id'] === 'r2')).toMatchObject({ day_of_month: 5, time: '18:00', enabled: false })
    expect(list.find((x) => x['id'] === 'r3')).toMatchObject({ gatilho: 'webhook', where: '#engenharia' })
    expect(list.find((x) => x['id'] === 'r4')).toMatchObject({ agent: '@velho', agent_archived: true })
    expect(r.text).toContain('replaces')
  })

  it("lists one agent's routines, and says when there are none or no such agent", () => {
    expect((json(readRoutines({ agent: '@theo' }, read).text) as { id: string }[]).map((x) => x.id)).toEqual(['r3'])
    expect(readRoutines({ agent: 'theo' }, { ...read, routines: [] }).text).toContain('Theo não tem nenhuma rotina')
    expect(readRoutines({ agent: 'nina' }, read)).toMatchObject({ error: true })
  })

  it('reads an agent whole: instructions, handle, model, reserve, skills, connectors with level, access, folders, archived', () => {
    const r = readAgent({ agent: '@lia' }, read)
    const view = json(r.text) as Record<string, unknown>
    expect(view).toMatchObject({
      name: 'Lia',
      handle: '@lia',
      role: 'Suporte',
      archived: false,
      model: 'sonnet',
      reserve_model: 'haiku',
      delegation_limits: { per_reply: 5, open: 12, depth: 5 },
      effort: 'low',
      web: false,
      computer: 'linux',
      browser: false,
      folders: [{ path: '/Users/edu/site', write: false }],
      connectors: [{ connector: 'Linear', level: 'write' }],
      skills: ['triagem'],
      team_wide_skills: ['tom-da-casa'],
      channels: ['#engenharia'],
      reports_to: '@theo',
      routines: 2
    })
    expect(view['instructions']).toBe(long)
    expect((json(readAgent({ agent: 'velho' }, read).text) as { archived: boolean }).archived).toBe(true)
    expect(readAgent({ agent: 'ninguem' }, read)).toMatchObject({ error: true })
  })

  it('reads the effective limits and proposes only the requested change, keeping the rest for human approval', () => {
    const tuned = { ...lia, delegationLimits: { depth: 3, open: 18 } }
    const view = json(readAgent({ agent: 'lia' }, { ...read, agents: [tuned] }).text)
    expect(view).toMatchObject({ delegation_limits: { per_reply: 5, open: 18, depth: 3 } })
    const { proposal } = proposalFrom('propose_agent_change', { agent: 'lia', name: 'Liana', delegation_limits: { open: 12, per_reply: 7 } }, { ...ctx, agents: [tuned] })
    if (proposal?.kind !== 'agent') throw new Error('missing change')
    const { inside, access } = splitChange(proposal)
    expect(inside?.changes).toEqual({ name: 'Liana' })
    expect(access?.changes).toEqual({ delegationLimits: { depth: 3, perReply: 7 } })
    expect(access?.before).toEqual({ delegationLimits: tuned.delegationLimits })
    for (const bad of [null, true, [], { open: 0 }, { depth: 9 }, { per_reply: 21 }, { per_reply: '7' }, { open: 3.5 }, { extra: 1 }]) {
      const r = proposalFrom('propose_agent_change', { agent: 'lia', delegation_limits: bad }, ctx)
      expect(r.proposal).toBeUndefined()
      expect(r.error).toContain('inteiros')
    }
  })

  it('speaks English in an English workspace, with the same keys the proposals take', () => {
    setLang('en')
    expect(readRoutines({}, read).text).toMatch(/^4 routines\. To change one, propose_routine with replaces/)
    expect(readAgent({ agent: 'lia' }, read).text).toMatch(/^To change the instructions, start from "instructions"/)
  })
})

describe('a routine changed in place (replaces)', () => {
  it('changes only the time, keeping the days, the request and where it runs', () => {
    const r = proposalFrom('propose_routine', { replaces: 'r1', time: '11:00' }, ctx)
    expect(r.proposal).toMatchObject({ kind: 'routine', replaces: 'r1', routine: { id: 'r1', name: 'Resumo', agentId: 'a1', conversationId: 'dm1', prompt: long, schedule: { days: [1, 2, 3, 4, 5], time: '11:00' }, enabled: true } })
    expect(r.proposal?.kind === 'routine' && r.proposal.routine.schedule.times).toBeUndefined()
    expect(r.proposal?.kind === 'routine' && r.proposal.was?.schedule).toEqual(resumo.schedule)
  })

  it('changes the days keeping the times, a day of the month keeping its own, and moves it to a channel', () => {
    expect(proposalFrom('propose_routine', { replaces: 'r1', days: [1, 3] }, ctx).proposal).toMatchObject({ routine: { schedule: { days: [1, 3], time: '09:00', times: ['09:00', '15:00'] } } })
    expect(proposalFrom('propose_routine', { replaces: 'r2', day_of_month: 10 }, ctx).proposal).toMatchObject({ routine: { schedule: { monthDay: 10, time: '18:00' }, enabled: false } })
    expect(proposalFrom('propose_routine', { replaces: 'r1', where: '#engenharia' }, ctx).proposal).toMatchObject({ routine: { conversationId: 'eng' } })
    // Found by its name too, when only one has it.
    expect(proposalFrom('propose_routine', { replaces: 'Fechamento', off: false }, ctx).proposal).toMatchObject({ replaces: 'r2', routine: { enabled: true } })
  })

  it('refuses what would change nothing, what is not there, a trigger asked for a time and an agent archived', () => {
    expect(proposalFrom('propose_routine', { replaces: 'r1', time: '09:00', times: ['09:00', '15:00'] }, ctx).error).toContain('Nada mudaria')
    expect(proposalFrom('propose_routine', { replaces: 'nada', time: '10:00' }, ctx).error).toContain('read_routines')
    expect(proposalFrom('propose_routine', { replaces: 'r3', time: '10:00' }, ctx).error).toContain('gatilho')
    // A trigger's request may change: it keeps the trigger.
    expect(proposalFrom('propose_routine', { replaces: 'r3', request: 'Avise no canal.' }, ctx).proposal).toMatchObject({ routine: { prompt: 'Avise no canal.', trigger: { kind: 'webhook' } } })
    expect(proposalFrom('propose_routine', { replaces: 'r4', time: '10:00' }, ctx).error).toContain('arquivado')
  })

  it('refuses a second routine with the same name for the same agent, saying to use replaces', () => {
    const r = proposalFrom('propose_routine', { agent: 'lia', name: 'resumo', request: 'De novo.', days: [1], time: '10:00' }, ctx)
    expect(r.error).toContain('replaces: "r1"')
    // Another agent, or another name: a new one.
    expect(proposalFrom('propose_routine', { agent: 'theo', name: 'Resumo', request: 'p', days: [1], time: '10:00' }, ctx).proposal).toMatchObject({ routine: { agentId: 'a2' } })
  })

  it('makes a new routine off when asked', () => {
    expect(proposalFrom('propose_routine', { agent: 'theo', name: 'Nova', request: 'p', days: [1], time: '10:00', off: true }, ctx).proposal).toMatchObject({ routine: { enabled: false } })
    // Off, a date that passed can be kept; on, it can't.
    expect(proposalFrom('propose_routine', { agent: 'theo', name: 'Passou', request: 'p', date: '2020-01-01T09:00', off: true }, ctx).proposal).toMatchObject({ routine: { enabled: false, schedule: { date: '2020-01-01' } } })
    expect(proposalFrom('propose_routine', { agent: 'theo', name: 'Passou', request: 'p', date: '2020-01-01T09:00' }, ctx).error).toContain('já passou')
  })
})

describe('routines deleted or turned on and off at once', () => {
  it('deletes several by their ids, once each', () => {
    expect(proposalFrom('propose_routine_action', { action: 'delete', routines: ['r1', 'r2', 'r1'] }, ctx).proposal).toEqual({ kind: 'routines', action: 'delete', ids: ['r1', 'r2'], names: ['Resumo', 'Fechamento'] })
  })

  it('turns on or off only the ones that change, and refuses when none would', () => {
    expect(proposalFrom('propose_routine_action', { action: 'disable', routines: ['r1', 'r2'], reason: 'Férias' }, ctx).proposal).toEqual({ kind: 'routines', action: 'disable', ids: ['r1'], names: ['Resumo'], reason: 'Férias' })
    expect(proposalFrom('propose_routine_action', { action: 'enable', routines: ['r1'] }, ctx).error).toContain('Nada mudaria')
    expect(proposalFrom('propose_routine_action', { action: 'enable', routines: ['r4'] }, ctx).error).toContain('arquivado')
    expect(proposalFrom('propose_routine_action', { action: 'pausar', routines: ['r1'] }, ctx).error).toContain('action')
    expect(proposalFrom('propose_routine_action', { action: 'delete', routines: ['zz'] }, ctx).error).toContain('read_routines')
    expect(proposalFrom('propose_routine_action', { action: 'delete', routines: [] }, ctx).error).toContain('quais rotinas')
  })
})

describe('agents archived at once', () => {
  it('archives several by their handles, and refuses one that is not on the team or not made yet', () => {
    expect(proposalFrom('propose_archive', { agents: ['@lia', 'theo', 'Lia'] }, ctx).proposal).toEqual({ kind: 'archive', agentIds: ['a1', 'a2'], names: ['Lia', 'Theo'] })
    expect(proposalFrom('propose_archive', { agents: ['velho'] }, ctx).error).toContain('"velho"')
    expect(proposalFrom('propose_archive', { agents: ['Bia'] }, { ...ctx, pending: ['Bia'] }).error).toContain('ainda não existe')
    expect(proposalFrom('propose_archive', { agents: [] }, ctx).error).toContain('quais agentes')
  })
})

describe('a new @handle', () => {
  it('is made like the agent page takes one', () => {
    expect(cleanHandle(' @Lía Suporte ')).toBe('lia-suporte')
    expect(proposalFrom('propose_agent_change', { agent: 'lia', handle: '@Lía-Suporte' }, ctx).proposal).toEqual({ kind: 'agent', agentId: 'a1', changes: { handle: 'lia-suporte' }, before: { handle: 'lia' } })
    expect(proposalFrom('propose_agent_change', { agent: 'lia', handle: '@x' }, ctx).error).toContain('não serve de @handle')
    expect(proposalFrom('propose_agent_change', { agent: 'lia', handle: 'lia' }, ctx).error).toContain('Nada mudaria')
  })

  it("can't take another agent's, an archived one's or the Tuca's", () => {
    expect(proposalFrom('propose_agent_change', { agent: 'lia', handle: 'theo' }, ctx).error).toContain('Já existe um agente com o @theo')
    expect(proposalFrom('propose_agent_change', { agent: 'lia', handle: 'velho' }, ctx).error).toContain('arquivado: ele guarda o @ dele')
    expect(proposalFrom('propose_agent_change', { agent: 'lia', handle: 'tuca' }, ctx).error).toContain('@tuca')
  })

  it('counts the @ changes proposed earlier in the same reply: one they free is free, one they take is taken', () => {
    // @lia → @lia-2 first: @lia is free for Theo after it, in the same reply.
    expect(proposalFrom('propose_agent_change', { agent: 'theo', handle: 'lia' }, { ...ctx, renames: [{ agentId: 'a1', to: 'lia-2' }] }).proposal).toMatchObject({ changes: { handle: 'lia' } })
    // Taken by an earlier card: refused, though no one has it yet.
    expect(proposalFrom('propose_agent_change', { agent: 'theo', handle: 'novo' }, { ...ctx, renames: [{ agentId: 'a1', to: 'novo' }] }).error).toContain('Já existe um agente com o @novo')
    // A card for the same agent replaces its earlier one: that one doesn't count.
    expect(proposalFrom('propose_agent_change', { agent: 'lia', handle: 'outro' }, { ...ctx, renames: [{ agentId: 'a1', to: 'novo' }] }).proposal).toMatchObject({ changes: { handle: 'outro' } })
  })

  it('refuses two agents trading their @s in one go, saying how to do it', () => {
    // Lia → @theo while Theo still has it (and Theo → @lia would be refused the same way): a cycle.
    const r = proposalFrom('propose_agent_change', { agent: 'lia', handle: 'theo' }, ctx)
    expect(r.error).toContain('Já existe um agente com o @theo')
    expect(r.error).toContain('@ provisório')
    expect(proposalFrom('propose_agent_change', { agent: 'theo', handle: 'lia' }, ctx).error).toContain('Já existe um agente com o @lia')
  })

  it('takes the place of the old one only where it is a whole mention', () => {
    expect(renameMention('@lia, e depois @Lia. Fale com @lia-2, escreva pra x@lia.com.\n@lia', 'lia', 'suporte')).toBe('@suporte, e depois @suporte. Fale com @lia-2, escreva pra x@lia.com.\n@suporte')
  })
})

describe('a routine whose text or state the Tuca puts back', () => {
  const setup = (): { db: Db; routines: Routines; clock: { now: number } } => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-edit-')), 'test.db'))
    db.saveAgent(agent('a1', 'lia'))
    db.createConversation({ id: 'dm1', kind: 'dm', name: 'a1', members: ['a1'] })
    const clock = { now: new Date(2026, 10, 9, 7).getTime() }
    return { db, routines: new Routines({ db, runner: { runRoutine: async () => undefined }, emit: () => {}, now: () => clock.now }), clock }
  }

  it('a new request keeps when it runs next: a run that is due and not taken yet still happens', () => {
    const { db, routines, clock } = setup()
    const r = routines.save({ name: 'Resumo', agentId: 'a1', conversationId: 'dm1', prompt: 'Pergunte a @lia.', schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }, enabled: true })
    const due = r.nextAt!
    clock.now = due + 30_000 // 9:00 passed, the tick hasn't taken it yet
    routines.setPrompt(r.id, 'Pergunte a @lia-suporte.')
    expect(db.routine(r.id)).toMatchObject({ prompt: 'Pergunte a @lia-suporte.', nextAt: due })
  })

  it("comes back off when its agent is archived now, whatever it was", () => {
    const { db, routines } = setup()
    const r = routines.save({ name: 'Resumo', agentId: 'a1', conversationId: 'dm1', prompt: 'p', schedule: { days: [1], time: '09:00' }, enabled: true })
    db.saveAgent({ ...db.agent('a1')!, archived: true })
    expect(routines.restore({ ...r, enabled: true })).toMatchObject({ enabled: false, nextAt: undefined })
    expect(routines.setEnabled(r.id, true)).toMatchObject({ enabled: false })
    db.saveAgent({ ...db.agent('a1')!, archived: false })
    expect(routines.setEnabled(r.id, true)).toMatchObject({ enabled: true, nextAt: expect.any(Number) })
  })
})
