// Leve with a team, drawn: "Todo o time" by area, and a colleague's card saying who looks after them and
// whose ok each kind of action waits for. With one person alone the card is the one Leve always had.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { TeamPage } = await import('../src/renderer/src/components/leve/team/Team')
const { Colleague } = await import('../src/renderer/src/components/leve/Colleague')

const agent = (id: string, extra: Partial<Agent> = {}): Agent => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), handle: id, role: '', color: 'teal', instructions: '', modelId: 'sonnet', effort: 'medium', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent
const person = (id: string, name: string, role: Person['role'], about = ''): Person => ({ id, name, role, about })

const agents = [
  agent('beto', { role: 'Contas e cobranças', sectorName: 'Financeiro', sectorDoes: 'Contas, cobranças e notas', owner: 'renata', actionRules: { delete: 'off' }, askRequester: ['send'], autoApprove: ['mail:send_report'] }),
  agent('nico', { role: 'Notas fiscais', reportsTo: 'beto', owner: 'livia' }),
  agent('lia', { role: 'Tradução', owner: 'marcos' })
]
const people = [person('renata', 'Renata Costa', 'owner'), person('marcos', 'Marcos Lima', 'admin', 'Comercial'), person('livia', 'Lívia Martins', 'member', 'Financeiro')]

const as = (you: string): void => {
  const me = people.find((p) => p.id === you)!
  fake = { ...getState(), ready: true, agents, people, you, me: { ...getState().me, name: me.name } }
}
const page = (): string => renderToStaticMarkup(<TeamPage />)
const card = (id = 'beto'): string => renderToStaticMarkup(<Colleague id={id} />)

beforeEach(() => as('renata'))

describe('Todo o time', () => {
  it('counts the colleagues and the areas, and draws a card per area with who leads it', () => {
    const html = page()
    expect(html).toContain('Todo o time')
    expect(html).toContain('3 colegas em 1 área.')
    expect(html).toContain('aria-label="Financeiro"')
    expect(html).toContain('Contas, cobranças e notas')
    expect(html).toMatch(/lidera:.*<strong>Beto<\/strong>/)
  })

  it('each colleague has what they do, who looks after them and what they are doing now', () => {
    const html = page()
    expect(html).toContain('Notas fiscais')
    expect(html).toMatch(/quem cuida:.*<strong>Lívia<\/strong>/)
    expect(html).toContain('Livre')
  })

  it('the colleagues in no area come in a card of their own', () => {
    const html = page()
    const loose = html.slice(html.indexOf('lvt-area--loose'))
    expect(loose).toContain('Colegas sem área')
    expect(loose).toContain('Tradução')
    expect(loose).not.toContain('Notas fiscais')
  })

  it('only whoever looks after the Tucano gets "Nova área"; anyone gets "Alguém novo"', () => {
    expect(page()).toContain('Nova área')
    as('livia')
    const html = page()
    expect(html).not.toContain('Nova área')
    expect(html).toContain('Alguém novo')
  })
})

describe("a colleague's card, with a team", () => {
  it('goes back to the whole team and says the area the colleague leads', () => {
    const html = card()
    expect(html).toContain('Todo o time')
    expect(html).toContain('Contas e cobranças · Financeiro, lidera a área')
  })

  it('says who looks after the colleague, and lets whoever looks after the Tucano change it', () => {
    const html = card()
    expect(html).toContain('Quem cuida')
    expect(html).toContain('Renata Costa')
    expect(html).toContain('Você · Dono')
    expect(html).toContain('Quem cuida recebe os oks de Beto.')
    expect(html).toContain('Trocar')
    as('livia')
    expect(card()).not.toContain('Trocar')
  })

  it('has a row per kind of action with its real state, and paying locked', () => {
    const html = card()
    expect(html).toContain('Quando precisa de um ok')
    for (const row of ['Mandar e-mail e mensagem', 'Apagar', 'Publicar ou colocar no ar', 'Clique sem volta no navegador', 'Pagar ou transferir']) expect(html).toContain(row)
    expect(html).not.toMatch(/commit|pull request|merge/i)
    expect(html).toMatch(/lvt-ok__pill is-requester is-pick">Pede a quem pediu/) // send: left to whoever asked
    expect(html).toMatch(/lvt-ok__pill is-never is-pick">Nunca/) // delete: its own rule
    expect(html).toContain('Beto nunca apaga nada.')
    expect(html).toContain('Pagar é sempre com quem cuida.')
    expect(html).toMatch(/lvt-ok__pill is-keeper is-locked">.*Pede a quem cuida/)
    // Four answers to pick for a kind; none for paying.
    expect(html.match(/<select/g)).toHaveLength(4)
  })

  it('takes the place of the two lists, and keeps what was allowed for good with its way back', () => {
    const html = card()
    expect(html).not.toContain('Sempre pede pra você')
    expect(html).not.toContain('Mudar as regras')
    expect(html).toContain('Faz sem pedir')
    expect(html).toContain('Voltar a pedir')
  })

  it('whoever only works here reads the same rows as text', () => {
    as('livia')
    const html = card()
    expect(html).toContain('Pede a quem pediu')
    expect(html).not.toContain('<select')
    expect(html).not.toContain('Só quem cuida do Tucano muda isto.')
  })

  it('whoever looks after the colleague without looking after the Tucano reads them too, and is told who changes them', () => {
    as('livia')
    const html = card('nico')
    expect(html).toContain('Você · Trabalha aqui')
    expect(html).not.toContain('<select')
    expect(html).toContain('Só quem cuida do Tucano muda isto.')
  })
})

describe("a colleague's card, for one person alone", () => {
  it('is the card Leve always had: the way back home, the two lists, nothing about who looks after', () => {
    fake = { ...fake, people: [people[0]!] }
    const html = card()
    expect(html).toContain('Início')
    expect(html).not.toContain('Todo o time')
    expect(html).toContain('Sempre pede pra você')
    expect(html).toContain('Faz sem pedir')
    expect(html).toContain('você liberou')
    expect(html).toContain('Mudar as regras')
    expect(html).not.toContain('Quem cuida')
    expect(html).not.toContain('Quando precisa de um ok')
    expect(html).not.toContain('lidera a área')
    expect(html).not.toContain('lvt-')
  })
})
