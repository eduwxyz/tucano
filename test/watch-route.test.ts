// Who a sentence spoken to the watch is for, and what kind of ask an approval is.
import { describe, expect, it } from 'vitest'
import { approvalKind } from '../src/core/watch'
import { addressee } from '../src/server/watch-route'
import { LIGAR_CONTA } from '../src/shared/types'
import { COFRE } from '../src/shared/vault'

const team = [
  { id: 'nina', name: 'Nina', handle: '@nina' },
  { id: 'angela', name: 'Ângela Souza', handle: '@angela' },
  { id: 'lia', name: 'Lia', handle: '@lia' },
  { id: 'liana', name: 'Liana', handle: '@liana' }
]

describe('addressee', () => {
  it('routes to the agent named at the start, with a comma or colon, and strips the name', () => {
    expect(addressee('Nina, revisa o relatório', team)).toEqual({ agentId: 'nina', rest: 'revisa o relatório' })
    expect(addressee('nina: revisa', team)).toEqual({ agentId: 'nina', rest: 'revisa' })
  })

  it('ignores case and accents, by name, first name or handle', () => {
    expect(addressee('ANGELA, oi tudo bem', team).agentId).toBe('angela')
    expect(addressee('Ângela Souza, oi', team)).toEqual({ agentId: 'angela', rest: 'oi' })
    expect(addressee('@angela manda o resumo', team)).toEqual({ agentId: 'angela', rest: 'manda o resumo' })
  })

  it('takes "pra", "para a", "pro" and "to" as how one says who it is for', () => {
    expect(addressee('pra Nina avisa o time', team)).toEqual({ agentId: 'nina', rest: 'avisa o time' })
    expect(addressee('Para a Nina, avisa', team).agentId).toBe('nina')
    expect(addressee('to Nina check this', team).agentId).toBe('nina')
  })

  it('does not route a sentence that merely starts with a name, or has it later', () => {
    expect(addressee('Nina é a melhor revisora', team)).toEqual({ agentId: null, rest: 'Nina é a melhor revisora' })
    expect(addressee('oi, Nina, tudo bem', team).agentId).toBeNull()
  })

  it('does not cut a longer name short: Liana is not Lia', () => {
    expect(addressee('Liana, oi', team).agentId).toBe('liana')
    expect(addressee('Lia, oi', team).agentId).toBe('lia')
    expect(addressee('Lianaa, oi', team).agentId).toBeNull()
  })

  it('is no one when only the name was said, or nobody matches, or two agents share the name', () => {
    expect(addressee('Nina,', team).agentId).toBeNull()
    expect(addressee('Carlos, oi', team).agentId).toBeNull()
    const twins = [{ id: 'a', name: 'Sam', handle: '@sam1' }, { id: 'b', name: 'Sam', handle: '@sam2' }]
    expect(addressee('Sam, oi', twins).agentId).toBeNull()
  })

  it('keeps leading spaces out of the way', () => {
    expect(addressee('   Nina, oi', team)).toEqual({ agentId: 'nina', rest: 'oi' })
  })
})

describe('approvalKind', () => {
  it('sends a key or login to the app, an account to the app, risk to a hold, the rest as normal', () => {
    expect(approvalKind({ connectorId: COFRE, tool: 'x', highRisk: true })).toBe('paste')
    expect(approvalKind({ connectorId: 'google', tool: LIGAR_CONTA, highRisk: false })).toBe('account')
    expect(approvalKind({ connectorId: 'shell', tool: 'bash', highRisk: true })).toBe('risk')
    expect(approvalKind({ connectorId: 'shell', tool: 'bash', highRisk: false })).toBe('normal')
  })
})
