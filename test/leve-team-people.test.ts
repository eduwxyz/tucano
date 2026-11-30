// Pessoas, in Leve with a team (src/renderer/src/components/leve/team/people-data.ts): who shows in the list,
// what a person sees in words, who answers for whom, who may change what, and what a removal hands over.
import { describe, expect, it } from 'vitest'
import type { Agent, Conversation, Invite, Person, PersonAccess, Routine } from '../src/shared/types'
import { can } from '../src/core/policy-people'
import {
  accessOf,
  areasOf,
  canRevoke,
  caredBy,
  coverChoices,
  coverLine,
  coverOf,
  coveredBy,
  dateInput,
  dayWords,
  endOfDay,
  findPeople,
  flipArea,
  flipColleague,
  flipGroup,
  handOverOf,
  inviteMail,
  inviteWords,
  keptDays,
  looseColleagues,
  manages,
  openGroups,
  orderPeople,
  removalLines,
  rowLine,
  sameAccess,
  seesWords,
  teamAreas,
  tidyAccess,
  waitingInvites
} from '../src/renderer/src/components/leve/team/people-data'

const NOW = new Date(2026, 10, 28, 15, 0).getTime()
const DAY = 86_400_000
const DEC4 = new Date(2026, 11, 4, 23, 59, 59).getTime()

const person = (id: string, name: string, role: Person['role'] = 'member', about = '', extra: Partial<Person> = {}): Person => ({ id, name, role, about, ...extra })
const picked = (extra: Partial<PersonAccess> = {}): PersonAccess => ({ mode: 'picked', sectors: [], agents: [], channels: [], ...extra })
const renata = person('renata', 'Renata Costa', 'owner')
const marcos = person('marcos', 'Marcos Lima', 'admin', 'Comercial')
const julia = person('julia', 'Júlia Souza', 'member', 'Atendimento')
const carla = person('carla', 'Carla Dias', 'member', 'atendimento')
const fabio = person('fabio', 'Fábio Teles', 'member', 'Atendimento', { delegateTo: 'julia', delegateUntil: DEC4 })
const livia = person('livia', 'Lívia Martins', 'member', 'Financeiro', { access: picked({ sectors: ['beto'] }) })
const people = [julia, livia, renata, fabio, marcos, carla]

const agent = (id: string, name: string, extra: Partial<Agent> = {}): Agent => ({ id, name, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent
// Two areas (Atendimento: Ana leads Íris; Financeiro: Beto leads Nico), one colleague alone (Theo), and the Tuca.
const agents = [
  agent('ana', 'Ana', { sectorName: 'Atendimento', owner: 'julia' }),
  agent('iris', 'Íris', { reportsTo: 'ana', owner: 'julia' }),
  agent('beto', 'Beto', { sectorName: 'Financeiro' }),
  agent('nico', 'Nico', { reportsTo: 'beto', owner: 'renata' }),
  agent('theo', 'Theo', { owner: 'marcos' }),
  agent('tuca', 'Tuca', { kind: 'tuca' }),
  agent('old', 'Velho', { archived: true, owner: 'julia' })
]
const channel = (id: string, label: string, extra: Partial<Conversation> = {}): Conversation => ({ id, kind: 'channel', name: id, label, members: [], ...extra }) as Conversation
const conversations = [
  channel('clientes', 'Clientes'),
  channel('feira', 'Feira de dezembro', { people: [{ id: 'renata', since: 1 }] }),
  channel('par', '', { people: [{ id: 'renata', since: 1 }, { id: 'julia', since: 1 }], pair: true }),
  channel('velho', 'Guardado', { archived: true }),
  { id: 'dm1', kind: 'dm', name: 'ana', members: ['ana'] } as Conversation
]

describe('the list of people', () => {
  it('offers a filter only for an area more than one person has, whatever the case and the accents', () => {
    expect(areasOf(people)).toEqual(['Atendimento'])
    expect(areasOf([julia, livia])).toEqual([])
  })

  it('puts the owner first, then whoever looks after the Tucano, then the rest by name', () => {
    expect(orderPeople(people).map((p) => p.id)).toEqual(['renata', 'marcos', 'carla', 'fabio', 'julia', 'livia'])
  })

  it('finds by name or by what the person does, and keeps to the area picked', () => {
    expect(findPeople(people, 'julia').map((p) => p.id)).toEqual(['julia'])
    expect(findPeople(people, ' FINANC ').map((p) => p.id)).toEqual(['livia'])
    expect(findPeople(people, '', 'Atendimento').map((p) => p.id)).toEqual(['julia', 'fabio', 'carla'])
    expect(findPeople(people, 'carla', 'Atendimento').map((p) => p.id)).toEqual(['carla'])
    expect(findPeople(people, 'zé')).toEqual([])
  })

  it('says under a name that it is me, what they do, and who answers for whom', () => {
    expect(rowLine(julia, { you: 'julia', people }, NOW)).toBe('Você · Atendimento')
    expect(rowLine(renata, { you: 'julia', people }, NOW)).toBe('Todas as áreas')
    expect(rowLine(fabio, { you: 'renata', people }, NOW)).toBe('Atendimento · Júlia responde até 4/12')
    expect(rowLine(fabio, { you: 'julia', people }, NOW)).toBe('Atendimento · você responde por Fábio até 4/12')
    expect(rowLine(person('x', 'Xis'), { you: 'julia', people }, NOW)).toBe('')
  })
})

describe('who may change what', () => {
  it('follows the same rule as the core, for every pair of people and every role', () => {
    const all = [renata, marcos, person('outro', 'Outro Admin', 'admin'), julia]
    for (const me of all)
      for (const p of all)
        for (const role of [undefined, 'admin', 'member'] as const) expect(manages(me, p, role), `${me.id} → ${p.id} (${role ?? 'remove'})`).toBe(can(me, { kind: 'person', target: p, ...(role ? { role } : {}) }))
  })

  it('knows the cases by name', () => {
    expect(manages(renata, marcos, 'member')).toBe(true) // the owner changes who looks after it
    expect(manages(marcos, julia, 'admin')).toBe(false) // only the owner makes one
    expect(manages(marcos, julia)).toBe(true) // whoever looks after it removes who works here
    expect(manages(marcos, renata)).toBe(false) // no one, the owner
    expect(manages(marcos, marcos)).toBe(false) // nor themselves
    expect(manages(undefined, julia)).toBe(false)
  })

  it('leaves an invite for someone who would look after the Tucano to the owner', () => {
    expect(canRevoke({ role: 'admin' }, marcos)).toBe(false)
    expect(canRevoke({ role: 'member' }, marcos)).toBe(true)
    expect(canRevoke({ role: 'admin' }, renata)).toBe(true)
    expect(canRevoke({ role: 'member' }, julia)).toBe(false)
  })
})

describe('what a person sees', () => {
  it('reads the areas off the team: each head with everyone below, never the Tuca or someone archived', () => {
    expect(teamAreas(agents).map((a) => [a.name, a.members.map((m) => m.id)])).toEqual([
      ['Atendimento', ['ana', 'iris']],
      ['Financeiro', ['beto', 'nico']]
    ])
    expect(teamAreas([agent('leo', 'Leo'), agent('bia', 'Bia', { reportsTo: 'leo' })])[0]!.name).toBe('Área de Leo')
  })

  it('offers only the groups open to the whole company', () => {
    expect(openGroups(conversations).map((c) => c.id)).toEqual(['clientes'])
  })

  it('an area on brings its colleagues, who stop being picked one by one', () => {
    const [atendimento] = teamAreas(agents)
    const on = flipArea(picked({ agents: ['iris', 'theo'] }), atendimento!)
    expect(on).toEqual(picked({ sectors: ['ana'], agents: ['theo'] }))
    expect(looseColleagues(agents, on).map((a) => a.id)).toEqual(['beto', 'nico', 'theo'])
    expect(flipArea(on, atendimento!)).toEqual(picked({ agents: ['theo'] }))
    expect(looseColleagues(agents, picked()).map((a) => a.id)).toEqual(['ana', 'iris', 'beto', 'nico', 'theo'])
  })

  it('turns a colleague and a group on and off', () => {
    expect(flipColleague(picked(), 'theo').agents).toEqual(['theo'])
    expect(flipColleague(picked({ agents: ['theo'] }), 'theo').agents).toEqual([])
    expect(flipGroup(picked(), 'clientes').channels).toEqual(['clientes'])
    expect(flipGroup(picked({ channels: ['clientes'] }), 'clientes').channels).toEqual([])
  })

  it('"Tudo" is one thing, whatever was marked before', () => {
    expect(tidyAccess({ mode: 'all', sectors: ['ana'], agents: [], channels: [] })).toEqual({ mode: 'all', sectors: [], agents: [], channels: [] })
    expect(sameAccess({ mode: 'all', sectors: ['ana'], agents: [], channels: [] }, { mode: 'all', sectors: [], agents: [], channels: [] })).toBe(true)
    expect(sameAccess(picked({ agents: ['a', 'b'] }), picked({ agents: ['b', 'a'] }))).toBe(true)
    expect(sameAccess(picked({ agents: ['a'] }), picked())).toBe(false)
    expect(sameAccess(picked(), { mode: 'all', sectors: [], agents: [], channels: [] })).toBe(false)
  })

  it('drops from what is stored what no longer exists', () => {
    expect(accessOf({}, agents, conversations).mode).toBe('all')
    expect(accessOf({ access: picked({ sectors: ['ana', 'gone'], agents: ['theo', 'gone'], channels: ['clientes', 'dm1', 'gone'] }) }, agents, conversations)).toEqual(picked({ sectors: ['ana'], agents: ['theo'], channels: ['clientes'] }))
  })

  it('says it in words, with no "agente" or "canal"', () => {
    expect(seesWords(renata, agents, conversations)).toBe('Tudo: todas as áreas e todos os colegas.')
    expect(seesWords(julia, agents, conversations)).toBe('Tudo: todas as áreas, todos os colegas e os grupos abertos a toda a empresa.')
    expect(seesWords({ role: 'member', access: picked({ sectors: ['ana'], agents: ['theo', 'iris'], channels: ['clientes', 'feira'] }) }, agents, conversations)).toBe('Área: Atendimento · Colega: Theo · Grupo: Clientes.')
    expect(seesWords({ role: 'member', access: picked({ sectors: ['ana', 'beto'], agents: [] }) }, agents, conversations)).toBe('Áreas: Atendimento e Financeiro.')
    expect(seesWords({ role: 'member', access: picked() }, agents, conversations)).toBe('Nenhum colega nem grupo aberto por enquanto.')
    // Marked as an area, but heads none now: that colleague alone.
    expect(seesWords({ role: 'member', access: picked({ sectors: ['theo'], agents: ['nico'] }) }, agents, conversations)).toBe('Colegas: Nico e Theo.')
    // Whoever looks after the Tucano sees everything, whatever is stored.
    expect(seesWords({ role: 'admin', access: picked() }, agents, conversations)).toBe('Tudo: todas as áreas e todos os colegas.')
  })

  it('lists the colleagues a person looks after; one from before people existed is the owner\'s', () => {
    expect(caredBy(agents, people, 'julia').map((a) => a.id)).toEqual(['ana', 'iris'])
    expect(caredBy(agents, people, 'renata').map((a) => a.id)).toEqual(['beto', 'nico'])
    expect(caredBy(agents, people, 'carla')).toEqual([])
  })
})

describe('who answers for whom', () => {
  it('knows who answers for a person now, and stops when the day passes', () => {
    expect(coverOf(fabio, people, NOW)?.by.id).toBe('julia')
    expect(coverOf(fabio, people, NOW)?.until).toBe(DEC4)
    expect(coverOf(fabio, people, DEC4 + 1)).toBeUndefined()
    expect(coverOf(julia, people, NOW)).toBeUndefined()
    expect(coverOf({ delegateTo: 'gone', delegateUntil: DEC4 }, people, NOW)).toBeUndefined()
  })

  it('never someone who sees only a part of the team', () => {
    expect(coverOf({ delegateTo: 'livia', delegateUntil: DEC4 }, people, NOW)).toBeUndefined()
    expect(coverChoices(julia, people).map((p) => p.id)).toEqual(['carla', 'fabio', 'marcos', 'renata'])
    expect(coverChoices(renata, people).map((p) => p.id)).toEqual(['carla', 'fabio', 'julia', 'marcos'])
  })

  it('lists whom I answer for, and writes the line under a name', () => {
    expect(coveredBy('julia', people, NOW).map((p) => p.id)).toEqual(['fabio'])
    expect(coveredBy('carla', people, NOW)).toEqual([])
    expect(coverLine(fabio, people, NOW)).toBe('Júlia responde até 4/12')
    expect(coverLine(julia, people, NOW)).toBe('')
  })

  it('reads a date field as the end of that day', () => {
    expect(dateInput(NOW)).toBe('2026-11-28')
    expect(endOfDay('2026-12-04')).toBe(DEC4)
    expect(dayWords(endOfDay('2026-12-04'))).toBe('4/12')
    expect(Number.isNaN(endOfDay(''))).toBe(true)
    expect(endOfDay('2026-11-27') > NOW).toBe(false)
  })
})

describe('removing someone', () => {
  const routines = [
    { scope: 'channel', owner: 'julia' },
    { scope: 'me', owner: 'julia' },
    { scope: 'channel', owner: 'marcos' }
  ] as Pick<Routine, 'scope' | 'owner'>[]

  it('hands their colleagues and their group routines to the owner', () => {
    const out = handOverOf(julia, { agents, routines, people })
    expect(out.colleagues.map((a) => a.id)).toEqual(['ana', 'iris'])
    expect(out.routines).toBe(1)
    expect(out.to?.id).toBe('renata')
    expect(handOverOf(carla, { agents, routines, people })).toMatchObject({ colleagues: [], routines: 0 })
  })

  it('says the four things, with the name and no "ele" or "ela"', () => {
    const lines = removalLines(julia, { agents, routines, people, you: 'renata' })
    expect(lines.map((l) => l.title)).toEqual([
      'O acesso de Júlia acaba agora.',
      'As conversas de Júlia ficam guardadas por 30 dias.',
      'Os colegas e as rotinas de grupo de Júlia passam pra você.',
      'Os grupos fechados de que Júlia cuidava passam pra quem está há mais tempo em cada um.'
    ])
    expect(lines[2]!.text).toContain('Hoje Júlia cuida de Ana e Íris. E tem 1 rotina de grupo.')
    expect(lines[3]!.text).toContain('Ninguém mais começa a ler esses grupos.')
    for (const l of lines) expect(`${l.title} ${l.text}`).not.toMatch(/\b(ele|ela|dele|dela|dona)\b/i)
  })

  it('names the owner when it is someone else removing', () => {
    const lines = removalLines(carla, { agents, routines, people, you: 'marcos' })
    expect(lines[2]!.title).toBe('Os colegas e as rotinas de grupo de Carla passam pra Renata.')
    expect(lines[2]!.text).toContain('Hoje Carla não cuida de nenhum colega.')
    expect(lines[2]!.text).toContain('Renata passa a cuidar')
  })

  it('counts the days what was kept still lasts', () => {
    expect(keptDays(NOW, NOW)).toBe(30)
    expect(keptDays(NOW - 29 * DAY - 1000, NOW)).toBe(1)
    expect(keptDays(NOW - 40 * DAY, NOW)).toBe(0)
  })
})

describe('an invite', () => {
  const invite = (id: string, extra: Partial<Invite> = {}): Invite => ({ id, role: 'member', about: 'Financeiro', createdBy: 'renata', createdAt: NOW - DAY, expiresAt: NOW + 5 * DAY, ...extra })

  it('waits while no one used it and it is still good, the newest first', () => {
    const list = [invite('a'), invite('used', { usedAt: NOW - 10 }), invite('late', { expiresAt: NOW - 1 }), invite('b', { createdAt: NOW - 10 })]
    expect(waitingInvites(list, NOW).map((i) => i.id)).toEqual(['b', 'a'])
  })

  it('says what the person does, or who it brings back, and until when', () => {
    expect(inviteWords(invite('a'))).toEqual({ what: 'Financeiro', until: '3/12' })
    expect(inviteWords(invite('a', { about: ' ' })).what).toBe('Sem função dita')
    expect(inviteWords(invite('a', { restore: 'paulo' }), [{ id: 'paulo', name: 'Paulo Alves' }]).what).toBe('Pra Paulo Alves voltar')
    expect(inviteWords(invite('a', { restore: 'gone' })).what).toBe('Pra alguém voltar')
  })

  it('becomes an e-mail with the link in the body', () => {
    const url = inviteMail('https://x.tucano.sh/?invite=abc%2B1', 'Costa & Lima')
    expect(url.startsWith('mailto:?subject=')).toBe(true)
    expect(decodeURIComponent(url)).toContain('Convite pro Tucano de Costa & Lima')
    expect(decodeURIComponent(url.split('&body=')[1]!)).toContain('https://x.tucano.sh/?invite=abc%2B1')
    expect(decodeURIComponent(inviteMail('https://x/?invite=a'))).toContain('subject=Convite pro Tucano&body=')
  })
})
