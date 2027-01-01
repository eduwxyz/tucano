// Leve with a team, what belongs to everyone (src/renderer/src/components/leve/team/shared-data.ts): who
// asked for a piece of work, the history's filters, whose each routine is, a folder's access as the rows
// of "Quem entra" (and back), who sees a folder in a few words, and the team's log in Leve's words.
import { describe, expect, it } from 'vitest'
import { noAccess, type DocFolder, type FolderAccess } from '../src/shared/docs'
import type { ActivityEntry, Agent, Message, Person, Routine, Run } from '../src/shared/types'
import { accessRows, activityWords, areasOf, askedLine, askersIn, askersOf, filterDone, folderWho, pickAccess, routineLists, sameAccess, watching } from '../src/renderer/src/components/leve/team/shared-data'

const run = (extra: Partial<Run> = {}): Run => ({ status: 'done', steps: [], ...extra }) as Run
const said = (id: string, person: string, at: number, extra: Partial<Message> = {}): Message => ({ id, conversationId: 'c1', author: { kind: 'person', id: person }, text: 'Faz isso?', at, ...extra })
const ran = (id: string, routine: string, at: number): Message => ({ id, conversationId: 'c1', author: { kind: 'routine', id: routine }, text: 'Rotina', at })
const reply = (id: string, agent: string, at: number, extra: Partial<Run> = {}, more: Partial<Message> = {}): Message => ({ id, conversationId: 'c1', author: { kind: 'agent', id: agent }, text: 'Feito.', at, run: run(extra), ...more })

const agent = (id: string, name: string, extra: Partial<Agent> = {}): Agent => ({ id, name, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent
// Two areas (Financeiro: Beto leads Nico; Comercial: Duda leads Clara), one colleague in none, and the Tuca.
const team: Agent[] = [
  agent('beto', 'Beto', { sectorName: 'Financeiro' }),
  agent('nico', 'Nico', { reportsTo: 'beto' }),
  agent('duda', 'Duda'),
  agent('clara', 'Clara', { reportsTo: 'duda' }),
  agent('ana', 'Ana'),
  agent('tuca', 'Tuca', { kind: 'tuca' })
]
const people: Person[] = [
  { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' },
  { id: 'marcos', name: 'Marcos Lima', role: 'admin', about: 'Comercial' },
  { id: 'julia', name: 'Júlia Souza', role: 'member', about: 'Atendimento' },
  { id: 'livia', name: 'Lívia Martins', role: 'member', about: 'Financeiro' }
]
const folder = (id: string, extra: Partial<DocFolder> = {}): DocFolder => ({ id, parentId: null, name: id, rule: '', access: null, privateTo: null, needsApproval: false, createdBy: 'person:renata', createdAt: 0, ...extra })
const access = (extra: Partial<FolderAccess> = {}): FolderAccess => ({ ...noAccess(), ...extra })

describe('who asked for a piece of work', () => {
  it('is the last person or routine that spoke before the reply', () => {
    const who = askersIn([said('m1', 'julia', 1), reply('r1', 'beto', 2), ran('m2', 'rot', 3), reply('r2', 'beto', 4), reply('r3', 'nico', 5)])
    expect(who.get('r1')).toEqual({ kind: 'person', id: 'julia' })
    expect(who.get('r2')).toEqual({ kind: 'routine', id: 'rot' })
    expect(who.get('r3')).toEqual({ kind: 'routine', id: 'rot' })
  })

  it('goes by the message the reply answers, when it says which', () => {
    const who = askersIn([said('m1', 'julia', 1), said('m2', 'marcos', 2), reply('r1', 'beto', 3, { replyTo: 'm1' })])
    expect(who.get('r1')).toEqual({ kind: 'person', id: 'julia' })
  })

  it('in a thread, is whoever spoke last in that thread', () => {
    const who = askersIn([said('m1', 'julia', 1), said('m2', 'marcos', 2), reply('r1', 'beto', 3, {}, { threadId: 'm1' }), said('m3', 'livia', 4, { threadId: 'm1' }), reply('r2', 'beto', 5, {}, { threadId: 'm1' })])
    expect(who.get('r1')).toEqual({ kind: 'person', id: 'julia' })
    expect(who.get('r2')).toEqual({ kind: 'person', id: 'livia' })
  })

  it('is no one when nobody spoke before, and reads every conversation', () => {
    expect(askersIn([reply('r1', 'beto', 1)]).has('r1')).toBe(false)
    const all = new Map(askersOf({ c1: [said('m1', 'julia', 1), reply('r1', 'beto', 2)], c2: [said('m2', 'marcos', 1), reply('r2', 'duda', 2)] }))
    expect([...all.keys()].sort()).toEqual(['r1', 'r2'])
  })

  it('says it in a line: mine, someone’s, a group’s routine or a person’s', () => {
    const routines: Pick<Routine, 'id' | 'scope' | 'owner' | 'conversationId'>[] = [
      { id: 'g', scope: 'channel', conversationId: 'fin' },
      { id: 'p', scope: 'me', owner: 'julia', conversationId: 'd1' },
      { id: 'mine', owner: 'renata', conversationId: 'd2' },
      { id: 'lost', scope: 'channel', conversationId: 'gone' }
    ]
    const ctx = { you: 'renata', name: (id: string) => people.find((p) => p.id === id)?.name ?? 'Alguém', routines, group: (c: string) => (c === 'fin' ? 'Financeiro' : undefined) }
    expect(askedLine({ kind: 'person', id: 'renata' }, ctx)).toEqual({ text: 'seu pedido', person: true })
    expect(askedLine({ kind: 'person', id: 'julia' }, ctx)).toEqual({ text: 'pedido de Júlia', person: true })
    expect(askedLine({ kind: 'routine', id: 'g' }, ctx)).toEqual({ text: 'rotina do grupo Financeiro', person: false })
    expect(askedLine({ kind: 'routine', id: 'p' }, ctx)).toEqual({ text: 'rotina de Júlia', person: false })
    expect(askedLine({ kind: 'routine', id: 'mine' }, ctx)?.text).toBe('sua rotina')
    expect(askedLine({ kind: 'routine', id: 'lost' }, ctx)?.text).toBe('rotina de um grupo')
    expect(askedLine({ kind: 'routine', id: 'deleted' }, ctx)?.text).toBe('uma rotina')
    expect(askedLine(undefined, ctx)).toBeUndefined()
  })
})

describe('the history’s filters', () => {
  const areas = areasOf(team)
  const done = [
    { id: 'r1', agentId: 'beto' },
    { id: 'r2', agentId: 'nico' },
    { id: 'r3', agentId: 'clara' },
    { id: 'r4', agentId: 'ana' }
  ]
  const askers = new Map(askersOf({ c1: [said('m1', 'renata', 1), reply('r1', 'beto', 2), said('m2', 'julia', 3), reply('r2', 'nico', 4), ran('m3', 'rot', 5), reply('r3', 'clara', 6)] }))
  const ctx = { you: 'renata', askers, areas }

  it('the areas are the engine’s sectors: who leads, by the name given or "Área de"', () => {
    expect(areas.map((a) => [a.id, a.name, a.members.map((m) => m.name)])).toEqual([
      ['beto', 'Financeiro', ['Beto', 'Nico']],
      ['duda', 'Área de Duda', ['Duda', 'Clara']]
    ])
  })

  it('Todos, Meus pedidos, an area and one colleague', () => {
    expect(filterDone(done, 'todos', ctx)).toHaveLength(4)
    expect(filterDone(done, 'meus', ctx).map((d) => d.id)).toEqual(['r1'])
    expect(filterDone(done, 'area:beto', ctx).map((d) => d.id)).toEqual(['r1', 'r2'])
    expect(filterDone(done, 'area:duda', ctx).map((d) => d.id)).toEqual(['r3'])
    expect(filterDone(done, 'colega:ana', ctx).map((d) => d.id)).toEqual(['r4'])
    expect(filterDone(done, 'area:gone', ctx)).toEqual([])
  })
})

describe('the routines, by whose they are', () => {
  const routine = (id: string, extra: Partial<Routine>): Routine => ({ id, name: id, agentId: 'beto', conversationId: 'c', prompt: '', schedule: { days: [1], time: '08:00' }, enabled: true, createdAt: 0, ...extra }) as Routine
  const routines = [routine('b-mine', { owner: 'renata' }), routine('a-mine', { scope: 'me', owner: 'renata' }), routine('hers', { scope: 'me', owner: 'julia' }), routine('group', { scope: 'channel', owner: 'marcos', watchers: ['renata'] }), routine('quiet', { scope: 'channel' })]

  it('mine are the ones I own that are not a group’s; the groups’ are everyone’s', () => {
    const { mine, groups } = routineLists(routines, 'renata')
    expect(mine.map((r) => r.id)).toEqual(['a-mine', 'b-mine'])
    expect(groups.map((r) => r.id)).toEqual(['group', 'quiet'])
  })

  it('"Me avise" is on when I am among who watches', () => {
    expect(watching(routines[3]!, 'renata')).toBe(true)
    expect(watching(routines[3]!, 'julia')).toBe(false)
    expect(watching(routines[4]!, 'renata')).toBe(false)
  })
})

describe('a folder’s access, as the rows of "Quem entra"', () => {
  const areas = areasOf(team)

  it('lists whoever works here and each area, with what the row above already gives', () => {
    const rows = accessRows(access({ everyone: 'view', people: { livia: 'edit' }, allAgents: 'read', sectors: { beto: 'write' } }), people, areas)
    expect(rows.everyone).toBe(1)
    expect(rows.people).toEqual([
      { id: 'julia', step: 1, floor: 1 },
      { id: 'livia', step: 2, floor: 1 }
    ])
    expect(rows.allAgents).toBe(1)
    expect(rows.areas).toEqual([
      { id: 'beto', step: 2, floor: 1 },
      { id: 'duda', step: 1, floor: 1 }
    ])
  })

  it('a click on a row makes the access it means, and "no" takes the entry out', () => {
    let a = access()
    a = pickAccess(a, { row: 'person', id: 'julia', step: 1 })
    a = pickAccess(a, { row: 'person', id: 'livia', step: 2 })
    a = pickAccess(a, { row: 'area', id: 'beto', step: 2 })
    a = pickAccess(a, { row: 'area', id: 'duda', step: 1 })
    a = pickAccess(a, { row: 'everyone', step: 1 })
    a = pickAccess(a, { row: 'allAgents', step: 2 })
    expect(a).toEqual({ everyone: 'view', allAgents: 'write', people: { julia: 'view', livia: 'edit' }, sectors: { beto: 'write', duda: 'read' }, agents: {} })
    a = pickAccess(a, { row: 'person', id: 'julia', step: 0 })
    a = pickAccess(a, { row: 'area', id: 'duda', step: 0 })
    a = pickAccess(a, { row: 'everyone', step: 0 })
    a = pickAccess(a, { row: 'allAgents', step: 0 })
    expect(a).toEqual({ people: { livia: 'edit' }, sectors: { beto: 'write' }, agents: {} })
  })

  it('keeps what the sheet does not show (a colleague picked alone), and never changes what it was given', () => {
    const before = access({ agents: { ana: 'read' } })
    const after = pickAccess(before, { row: 'person', id: 'julia', step: 2 })
    expect(after.agents).toEqual({ ana: 'read' })
    expect(before).toEqual(access({ agents: { ana: 'read' } }))
  })

  it('rows and back: what the rows show is what was picked', () => {
    const a = pickAccess(pickAccess(access(), { row: 'person', id: 'julia', step: 2 }), { row: 'area', id: 'duda', step: 1 })
    const rows = accessRows(a, people, areas)
    expect(rows.people.find((r) => r.id === 'julia')?.step).toBe(2)
    expect(rows.areas.find((r) => r.id === 'duda')?.step).toBe(1)
    expect(rows.everyone).toBe(0)
  })

  it('knows the same access however its keys were written', () => {
    expect(sameAccess(access({ people: { a: 'view', b: 'edit' } }), access({ people: { b: 'edit', a: 'view' } }))).toBe(true)
    expect(sameAccess(access(), null)).toBe(false)
    expect(sameAccess(null, null)).toBe(true)
    expect(sameAccess(access({ everyone: 'view' }), access({ everyone: 'edit' }))).toBe(false)
  })
})

describe('who sees a folder, in a few words', () => {
  const areas = areasOf(team)
  const ctx = { me: 'renata', people, areas }
  const folders = [
    folder('meus', { privateTo: 'renata' }),
    folder('geral', { access: access({ everyone: 'view' }) }),
    folder('financeiro', { access: access({ sectors: { beto: 'write' } }), needsApproval: true }),
    folder('notas', { parentId: 'financeiro' }),
    folder('clientes', { access: access({ sectors: { beto: 'read', duda: 'read' }, people: { julia: 'view', livia: 'edit' } }) }),
    folder('vazia'),
    folder('contratos', { access: access({ people: { julia: 'edit', renata: 'edit' } }) })
  ]

  it('a personal folder is only mine, and never asks for approval', () => {
    expect(folderWho(folders, 'meus', ctx)).toEqual({ text: 'Só você', open: false, own: true, approval: false })
  })

  it('the whole company, an area and me, a few names, or only who looks after the Tucano', () => {
    expect(folderWho(folders, 'geral', ctx)).toMatchObject({ text: 'Toda a empresa', open: true })
    expect(folderWho(folders, 'financeiro', ctx)).toMatchObject({ text: 'Financeiro e você', open: false, approval: true })
    expect(folderWho(folders, 'clientes', ctx).text).toBe('Financeiro, Área de Duda e mais 2')
    expect(folderWho(folders, 'vazia', ctx).text).toBe('Só quem cuida do Tucano')
    expect(folderWho(folders, 'contratos', ctx).text).toBe('Júlia e você')
  })

  it('a folder inside another follows it: who sees, and the approval it asks for', () => {
    expect(folderWho(folders, 'notas', ctx)).toMatchObject({ text: 'Financeiro e você', approval: true })
  })
})

describe('the team’s log, in Leve’s words', () => {
  const ctx = { person: (id: string) => people.find((p) => p.id === id)?.name, agent: (id: string) => team.find((a) => a.id === id)?.name, date: () => '4/12' }
  const entry = (kind: string, extra: Partial<ActivityEntry> = {}): ActivityEntry => ({ id: kind, at: 0, kind, ...extra })

  it('says people, colleagues and groups the way Leve does', () => {
    expect(activityWords(entry('person.joined', { detail: { role: 'member' } }), ctx)).toBe('entrou pra trabalhar aqui')
    expect(activityWords(entry('person.role', { target: 'julia', detail: { to: 'admin' } }), ctx)).toBe('mudou o papel de Júlia Souza: agora cuida do Tucano')
    expect(activityWords(entry('invite.created', { detail: { role: 'admin' } }), ctx)).toBe('chamou alguém pra cuidar do Tucano')
    expect(activityWords(entry('person.delegation', { detail: { to: 'julia', until: 1 } }), ctx)).toBe('escolheu Júlia Souza pra responder em seu lugar até 4/12')
    expect(activityWords(entry('approval.decided', { detail: { decision: 'approved', agentId: 'beto', connector: 'Gmail' } }), ctx)).toBe('aprovou uma ação de Beto (Gmail)')
    expect(activityWords(entry('agent.owner', { detail: { name: 'Clara', to: 'Marcos Lima' } }), ctx)).toBe('pôs Marcos Lima pra cuidar de Clara')
    expect(activityWords(entry('document.folder_access', { detail: { name: 'Financeiro' } }), ctx)).toBe('mudou quem vê a pasta Financeiro')
    expect(activityWords(entry('agent.updated', { detail: { name: 'Clara' } }), ctx)).toBe('mudou o colega Clara')
    expect(activityWords(entry('channel.deleted', { detail: { name: 'Feira' } }), ctx)).toBe('apagou o grupo Feira')
  })

  it('never says the words Leve does not use, and leaves a kind it does not know to the caller', () => {
    const kinds = ['person.joined', 'person.restored', 'person.removed', 'person.role', 'person.access', 'person.delegation', 'person.purged', 'invite.created', 'invite.revoked', 'approval.decided', 'approval.always', 'proposal.forwarded', 'team.imported', 'wiki.source_removed', 'channel.deleted', 'channel.created', 'channel.summary_edited', 'agent.owner', 'document.to_personal', 'document.folder_access', 'document.deleted', 'dm.deleted', 'agent.created', 'connector.removed', 'routine.updated', 'channel.archived', 'vault_login.created']
    for (const kind of kinds) {
      const text = activityWords(entry(kind, { target: 'julia', detail: { role: 'admin', to: 'member' } }), ctx)
      expect(text, kind).toBeTruthy()
      expect(text, kind).not.toMatch(/agente|canal|admin|membro|conector/i)
    }
    expect(activityWords(entry('vault_key.imported', { detail: { count: 3 } }), ctx)).toBeUndefined()
    expect(activityWords(entry('skill.created'), ctx)).toBeUndefined()
  })
})
