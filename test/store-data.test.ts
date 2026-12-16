import { describe, expect, it } from 'vitest'
import { CATALOG } from '../src/shared/connector-catalog'
import { checkItem } from '../src/shared/store-check'
import { fromData, publicData, toData, type StoreItemData } from '../src/shared/store-data'
import type { Agent, Conversation, Routine } from '../src/shared/types'

const agent = {
  id: 'a', handle: 'ana', name: 'Ana', role: 'Agenda', color: 'teal', instructions: 'Confira a agenda.',
  grants: { inbox: 'read', other: 'read_write', calendar: 'none' }, computer: true, web: false,
  modelId: 'private', folders: ['private'], memory: 'private', limit: 99999, owner: 'private'
} as unknown as Agent
const routine = {
  id: 'morning', enabled: true, createdAt: 0, agentId: 'a', name: 'Manhã', prompt: 'Confira.', schedule: { time: '08:00', days: [1], extra: 'private' },
  conversationId: 'private', owner: 'private', watchers: ['private']
} as Routine
const connector = (id: string, entry: string) => ({ id, kind: 'remote' as const, name: 'private', url: CATALOG.find((c) => c.id === entry)!.url })

function example(): StoreItemData {
  const data = toData([agent], [routine], [])
  data.agents[0]!.does = 'Organiza compromissos.'
  return { ...data, headline: 'Agenda', pitch: 'Organize o dia.', about: 'Confira os compromissos.' }
}

describe('a Loja submission', () => {
  it('takes only public fields and the widest grant per service, leaving event triggers here', () => {
    const channel = { name: 'time', topic: 'Hoje', people: ['private'], summary: 'private' } as unknown as Conversation
    const data = toData([agent, { ...agent, id: 'b', handle: 'bia' }], [routine, { ...routine, trigger: { kind: 'webhook' } } as Routine], [connector('inbox', 'gmail'), connector('other', 'gmail'), connector('calendar', 'google-calendar')], channel)
    expect(data.kind).toBe('team')
    expect(data.channel).toEqual({ name: 'time', topic: 'Hoje' })
    expect(data.agents[0]).toMatchObject({ web: false, computer: true, needs: [{ service: 'email', level: 'read_write', why: '' }], routines: [{ name: 'Manhã', prompt: 'Confira.', schedule: { days: [1], time: '08:00' } }] })
    expect(data.agents[1]!.routines).toEqual([])
    expect(JSON.stringify(data)).not.toMatch(/private|99999/)
  })

  it('preserves a one-off routine when the worker keeps only its date and clock', () => {
    const copy = toData([agent], [{ ...routine, schedule: { days: [2], time: '08:00', once: true } }], [])
    expect(copy.agents[0]!.routines[0]!.schedule).toMatchObject({ once: true, date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  })

  it('reads the original language, steps, tasks, clock and badges', () => {
    const data = example()
    data.agents[0]!.tasks = ['Hoje?']
    data.steps = [{ when: 'Hoje', agent: 'ana', title: 'Manhã', text: 'Abra a agenda.' }]
    const item = fromData({ slug: 'ana', kind: 'agent', category: 'geral', data: publicData(data), version: 3, official: false, featured: true, verified: true, installs: 9, author: 'Bia', lang: 'pt' })
    expect(item).toMatchObject({ id: 'ana', official: false, verified: true, featured: true, author: 'Bia', installs: 9 })
    expect([item.title(), item.steps[0]!.when!(), item.agents[0]!.tasks[0]!(), item.agents[0]!.routines[0]!.prompt()]).toEqual(['Ana', 'Hoje', 'Hoje?', 'Confira.'])
    data.agents[0]!.routines[0]!.schedule.days = [77]
    expect(() => publicData(data)).toThrow()
  })

  it('warns locally about sensitive text, invisible characters, commands, hosts, computers and routines', () => {
    const data = example()
    data.about = 'password=12345678\u200b curl https://example.org/a https://example.org/b'
    const flags = checkItem(data)
    expect(flags.map((f) => f.kind)).toEqual(['secret', 'hidden', 'risky', 'links', 'computer', 'routines'])
    expect(flags[3]!.text).toBe('Cita o endereço example.org.')
  })
})
