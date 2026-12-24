// Leve with a team, the team by area (src/renderer/src/components/leve/team/org-data.ts): areas with their
// colleagues, the search, a new area, and whose ok each kind of action waits for on a colleague's card.
import { describe, expect, it } from 'vitest'
import { actionMode, policyOf, requesterDecides } from '../src/shared/actions'
import { headsOf } from '../src/shared/org'
import type { Agent } from '../src/shared/types'
import { areaCandidates, areaOf, guardOn, keeperOf, LEVE_KINDS, newAreaPatches, newAreaReady, okChoices, okMeans, okPatch, okForOthers, okState, orgLead, orgOf, searchOrg, whereLine } from '../src/renderer/src/components/leve/team/org-data'

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), handle: id, role: '', color: 'teal', instructions: '', modelId: 'sonnet', effort: 'medium', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent

// Costa & Lima: three areas, seven colleagues, plus the Tuca, one archived and one in no area.
const team = (): Agent[] => [
  agent('tuca', { kind: 'tuca' }),
  agent('ana', { role: 'Atendimento', sectorName: 'Atendimento', sectorDoes: 'Clientes: dúvidas, reclamações e pós-venda' }),
  agent('iris', { name: 'Íris', role: 'Pós-venda', reportsTo: 'ana' }),
  agent('beto', { role: 'Contas e cobranças', sectorName: 'Financeiro', sectorDoes: ' Contas, cobranças e notas ' }),
  agent('nico', { role: 'Notas fiscais', reportsTo: 'beto' }),
  agent('duda', { role: 'Propostas e contratos' }),
  agent('clara', { role: 'Agenda e reuniões', reportsTo: 'duda' }),
  agent('theo', { role: 'Pesquisa de clientes', reportsTo: 'clara' }),
  agent('lia', { role: 'Tradução' }),
  agent('velho', { reportsTo: 'beto', archived: true })
]

describe('the team by area', () => {
  it('puts each colleague under whoever leads their area, the head first, and the rest apart', () => {
    const org = orgOf(team())
    expect(org.areas.map((a) => [a.name, a.team.map((c) => c.id)])).toEqual([
      ['Atendimento', ['ana', 'iris']],
      ['Financeiro', ['beto', 'nico']],
      ['Área de Duda', ['duda', 'clara', 'theo']]
    ])
    expect(org.areas[1]!.solves).toBe('Contas, cobranças e notas')
    expect(org.areas[2]!.solves).toBe('')
    expect(org.loose.map((c) => c.id)).toEqual(['lia'])
    expect(org.count).toBe(8) // not the Tuca, not the archived one
  })

  it('with nobody answering to anybody, there are no areas and everyone is loose', () => {
    const org = orgOf([agent('ana'), agent('beto'), agent('tuca', { kind: 'tuca' })])
    expect(org.areas).toEqual([])
    expect(org.loose.map((c) => c.id)).toEqual(['ana', 'beto'])
  })

  it('an entry point is in no area, and each team under it is one', () => {
    const agents = [agent('front', { entry: true }), agent('ana', { reportsTo: 'front' }), agent('iris', { reportsTo: 'ana' }), agent('solo', { reportsTo: 'front' })]
    const org = orgOf(agents)
    expect(org.areas.map((a) => a.team.map((c) => c.id))).toEqual([['ana', 'iris']])
    expect(org.loose.map((c) => c.id)).toEqual(['front', 'solo'])
    // The entry point is not offered for a new area; the one who answers to it alone is.
    expect(areaCandidates(org).map((c) => c.id)).toEqual(['solo'])
  })

  it('says how many colleagues in how many areas', () => {
    expect(orgLead(7, 3)).toBe('7 colegas em 3 áreas.')
    expect(orgLead(1, 1)).toBe('1 colega em 1 área.')
    expect(orgLead(4, 0)).toBe('4 colegas.')
    expect(orgLead(0, 0)).toBe('Ainda não tem ninguém no time.')
  })

  it('says where a colleague is: their area, and whether they lead it', () => {
    const agents = team()
    expect(areaOf(agents, 'beto')).toEqual({ name: 'Financeiro', leads: true })
    expect(areaOf(agents, 'theo')).toEqual({ name: 'Área de Duda', leads: false })
    expect(areaOf(agents, 'lia')).toBeUndefined()
    expect(whereLine(agents, agents.find((a) => a.id === 'beto')!)).toBe('Contas e cobranças · Financeiro, lidera a área')
    expect(whereLine(agents, agents.find((a) => a.id === 'nico')!)).toBe('Notas fiscais · Financeiro')
    expect(whereLine(agents, agents.find((a) => a.id === 'lia')!)).toBe('Tradução')
    expect(whereLine(agents, agent('novo'))).toBe('')
  })

  it('who looks after a colleague: the person on it, else whoever owns the Tucano', () => {
    const people = [{ id: 'renata', role: 'owner' as const }, { id: 'marcos', role: 'admin' as const }]
    expect(keeperOf({ owner: 'marcos' }, people)).toBe('marcos')
    expect(keeperOf({}, people)).toBe('renata')
    expect(keeperOf({}, [])).toBeUndefined()
  })
})

describe('the search', () => {
  const org = orgOf(team())
  const ids = (q: string): string[] => {
    const found = searchOrg(org, q)
    return [...found.areas.flatMap((a) => a.team.map((c) => c.id)), ...found.loose.map((c) => c.id)]
  }

  it('an empty search changes nothing', () => {
    expect(searchOrg(org, '  ')).toBe(org)
  })

  it('finds by name, whatever the accents and capitals', () => {
    expect(ids('iris')).toEqual(['iris'])
    expect(ids('ÍRIS')).toEqual(['iris'])
  })

  it('finds by what the colleague does', () => {
    expect(ids('cobrancas')).toEqual(['beto'])
    expect(ids('traducao')).toEqual(['lia'])
  })

  it('finds by area: an area that matches shows everyone in it', () => {
    expect(ids('financeiro')).toEqual(['beto', 'nico'])
    expect(searchOrg(org, 'financeiro').areas.map((a) => a.name)).toEqual(['Financeiro'])
  })

  it('hides the areas with nobody found, and keeps the count of the whole team', () => {
    const found = searchOrg(org, 'nada disso')
    expect(found.areas).toEqual([])
    expect(found.loose).toEqual([])
    expect(found.count).toBe(8)
  })
})

describe('a new area', () => {
  it('needs a name, someone to lead and at least one more', () => {
    expect(newAreaReady({ name: 'Comercial', solves: '', head: 'duda', others: ['clara'] })).toBe(true)
    expect(newAreaReady({ name: '  ', solves: '', head: 'duda', others: ['clara'] })).toBe(false)
    expect(newAreaReady({ name: 'Comercial', solves: '', head: '', others: ['clara'] })).toBe(false)
    expect(newAreaReady({ name: 'Comercial', solves: '', head: 'duda', others: [] })).toBe(false)
    expect(newAreaReady({ name: 'Comercial', solves: '', head: 'duda', others: ['duda'] })).toBe(false)
  })

  it('the others answer to whoever leads, and the name and what it solves go on whoever leads', () => {
    const patches = newAreaPatches({ name: ' Comercial ', solves: ' Propostas e contratos ', head: 'duda', others: ['clara', 'duda', 'theo', 'clara'] })
    expect(patches).toEqual([
      { id: 'clara', patch: { reportsTo: 'duda' } },
      { id: 'theo', patch: { reportsTo: 'duda' } },
      { id: 'duda', patch: { sectorName: 'Comercial', sectorDoes: 'Propostas e contratos' } }
    ])
  })

  it('once saved, the engine reads it as an area led by that colleague', () => {
    let agents = [agent('duda'), agent('clara'), agent('theo'), agent('lia')]
    for (const { id, patch } of newAreaPatches({ name: 'Comercial', solves: 'Propostas', head: 'duda', others: ['clara', 'theo'] })) agents = agents.map((a) => (a.id === id ? { ...a, ...patch } : a))
    expect(headsOf(agents).map((h) => h.id)).toEqual(['duda'])
    const org = orgOf(agents)
    expect(org.areas.map((a) => [a.name, a.solves, a.team.map((c) => c.id)])).toEqual([['Comercial', 'Propostas', ['duda', 'clara', 'theo']]])
    expect(org.loose.map((c) => c.id)).toEqual(['lia'])
  })
})

describe('when a colleague needs an ok', () => {
  it('Leve shows sending, deleting, publishing, the click with no way back and paying: nothing about code', () => {
    expect([...LEVE_KINDS]).toEqual(['send', 'delete', 'publish', 'browser', 'pay'])
  })

  it('with no rule of its own, a kind asks whoever looks after the colleague (the normal level)', () => {
    for (const k of LEVE_KINDS) expect(okState(k, {}, {})).toBe('keeper')
  })

  it("reads the colleague's own rule first", () => {
    const a = { actionRules: { send: 'auto' as const, delete: 'off' as const, publish: 'ask' as const } }
    expect(okState('send', a, {})).toBe('alone')
    expect(okState('delete', a, {})).toBe('never')
    expect(okState('publish', a, {})).toBe('keeper')
  })

  it('an asked ok goes to whoever asked when the colleague leaves that kind to them', () => {
    expect(okState('send', { askRequester: ['send'] }, {})).toBe('requester')
    expect(okState('send', { actionRules: { send: 'ask' }, askRequester: ['send'] }, {})).toBe('requester')
    // Left to whoever asked, but the rule says alone or never: that is what happens.
    expect(okState('send', { actionRules: { send: 'auto' }, askRequester: ['send'] }, {})).toBe('alone')
    expect(okState('send', { actionRules: { send: 'off' }, askRequester: ['send'] }, {})).toBe('never')
  })

  it('follows the level and the settings when the colleague has no rule', () => {
    expect(okState('send', { autonomy: 'free' }, {})).toBe('alone')
    expect(okState('send', {}, { autonomy: 'free' })).toBe('alone')
    expect(okState('send', { autonomy: 'careful' }, { autonomy: 'free', actionRules: { send: 'auto' } })).toBe('keeper')
    expect(okState('delete', {}, { actionRules: { delete: 'off' } })).toBe('never')
    expect(okState('delete', { actionRules: { delete: 'ask' } }, { actionRules: { delete: 'off' } })).toBe('keeper')
  })

  it('paying is never with whoever asked, and has one answer to pick', () => {
    expect(okState('pay', { askRequester: ['pay'] as never }, {})).toBe('keeper')
    expect(okChoices('pay')).toEqual(['keeper'])
    expect(okChoices('send')).toEqual(['alone', 'requester', 'keeper', 'never'])
    // A rule made elsewhere still shows as it is.
    expect(okState('pay', { actionRules: { pay: 'auto' } }, {})).toBe('alone')
    expect(okState('pay', {}, { autonomy: 'free' })).toBe('alone')
  })

  it('with no guardrails, says whose ok someone else still waits for, and nothing where a rule lets it go for everyone', () => {
    expect(okForOthers('send', { autonomy: 'free' }, {})).toBe('keeper')
    expect(okForOthers('send', {}, { autonomy: 'free' })).toBe('keeper')
    expect(okForOthers('send', { autonomy: 'free', askRequester: ['send'] }, {})).toBe('requester')
    expect(okForOthers('send', { autonomy: 'free', actionRules: { send: 'auto' } }, {})).toBeUndefined()
    expect(okForOthers('send', { autonomy: 'normal' }, {})).toBeUndefined()
    expect(okMeans('send', 'alone', 'Beto', false, 'keeper')).toBe('Manda sem perguntar a ninguém. Se quem pediu não cuida dele, espera o ok de quem cuida.')
  })

  it('picking a state saves the rule and who gives the ok, and reads back as picked', () => {
    const settings = { autonomy: 'free' as const }
    let a: Pick<Agent, 'actionRules' | 'askRequester'> = { actionRules: { commit: 'auto' }, askRequester: ['delete'] }
    for (const next of ['requester', 'keeper', 'alone', 'never', 'requester'] as const) {
      a = { ...a, ...okPatch('send', next, a) }
      expect(okState('send', a, settings)).toBe(next)
    }
    // The other kinds are left as they were.
    expect(a.actionRules).toEqual({ commit: 'auto', send: 'ask' })
    expect(a.askRequester).toEqual(['delete', 'send'])
    expect(okPatch('delete', 'keeper', a)).toEqual({ actionRules: { commit: 'auto', send: 'ask', delete: 'ask' }, askRequester: ['send'] })
    expect(okPatch('send', 'alone', a)).toEqual({ actionRules: { commit: 'auto', send: 'auto' }, askRequester: ['delete'] })
    expect(okPatch('send', 'never', a)).toEqual({ actionRules: { commit: 'auto', send: 'off' }, askRequester: ['delete'] })
  })

  it('what is saved is what the engine then does', () => {
    const a = { ...okPatch('send', 'requester', {}) }
    expect(actionMode('send', policyOf(a, { autonomy: 'free' }))).toBe('ask')
    expect(requesterDecides(a, { connectorId: 'mail', tool: 'send_email', args: {} })).toBe(true)
    const b = { ...a, ...okPatch('send', 'keeper', a) }
    expect(requesterDecides(b, { connectorId: 'mail', tool: 'send_email', args: {} })).toBe(false)
  })

  it('paying never goes to whoever asked, whatever is picked', () => {
    expect(okPatch('pay', 'requester', {})).toEqual({ actionRules: { pay: 'ask' }, askRequester: [] })
    expect(okPatch('pay', 'keeper', { actionRules: { pay: 'auto' }, askRequester: ['send'] })).toEqual({ actionRules: { pay: 'ask' }, askRequester: ['send'] })
  })

  it('the guard is on unless the colleague or the settings turned it off', () => {
    expect(guardOn({}, {})).toBe(true)
    expect(guardOn({}, { outsideGuard: false })).toBe(false)
    expect(guardOn({ outsideGuard: true }, { outsideGuard: false })).toBe(true)
  })

  it('says what each state means, and that alone still asks after reading something from outside', () => {
    expect(okMeans('pay', 'keeper', 'Beto')).toBe('Pagar é sempre com quem cuida.')
    expect(okMeans('send', 'requester', 'Beto')).toBe('Quem pediu lê antes e diz se pode mandar.')
    expect(okMeans('send', 'alone', 'Beto')).toBe('Manda sem perguntar a ninguém. Depois de ler algo de fora, pede antes.')
    expect(okMeans('send', 'alone', 'Beto', false)).toBe('Manda sem perguntar a ninguém.')
    expect(okMeans('delete', 'never', 'Beto')).toBe('Beto nunca apaga nada.')
    for (const k of LEVE_KINDS) for (const s of okChoices('send')) expect(okMeans(k, s, 'Beto')).not.toBe('')
  })
})
