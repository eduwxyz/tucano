// Leve with a team, what belongs to everyone, as the screens draw it: the sheet "Quem entra em <pasta>",
// Ajustes split between "Você" and "Da empresa", and the third tab of O que foi feito. Alone, nothing of it.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { noAccess, type DocFolder } from '../src/shared/docs'
import type { Agent, Message, Person, Routine } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { FolderAccessSheet } = await import('../src/renderer/src/components/leve/team/FolderAccess')
const { ActivityRoutines } = await import('../src/renderer/src/components/leve/team/ActivityRoutines')
const { LeveSettings } = await import('../src/renderer/src/components/leve/LeveSettings')
const { Done } = await import('../src/renderer/src/components/leve/Done')

const agent = (id: string, name: string, extra: Partial<Agent> = {}): Agent => ({ id, name, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent
const agents = [agent('beto', 'Beto', { sectorName: 'Financeiro' }), agent('nico', 'Nico', { reportsTo: 'beto' }), agent('ana', 'Ana')]
const people: Person[] = [
  { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' },
  { id: 'marcos', name: 'Marcos Lima', role: 'admin', about: 'Comercial' },
  { id: 'julia', name: 'Júlia Souza', role: 'member', about: 'Atendimento' }
]
const folder = (id: string, extra: Partial<DocFolder> = {}): DocFolder => ({ id, parentId: null, name: id, rule: '', access: null, privateTo: null, needsApproval: false, createdBy: 'person:renata', createdAt: 0, ...extra })
const as = (you: string, extra: Partial<State> = {}): void => {
  fake = { ...getState(), ready: true, agents, people, you, me: { name: people.find((p) => p.id === you)!.name, initials: 'XX' }, ...extra } as State
}

beforeEach(() => as('renata'))

describe('Quem entra em <pasta>', () => {
  const financeiro = folder('Financeiro', { access: { ...noAccess(), people: { julia: 'view' }, sectors: { beto: 'write' } }, needsApproval: true })
  const html = (f: DocFolder, all: DocFolder[]): string => renderToStaticMarkup(<FolderAccessSheet folder={f} folders={all} onClose={() => {}} />)

  it('has the company, each person who works here and each area, with what holds marked', () => {
    const out = html(financeiro, [financeiro])
    expect(out).toContain('Quem entra em Financeiro')
    expect(out).toContain('Toda a empresa')
    expect(out).toContain('Júlia Souza')
    expect(out).toContain('Colegas, por área')
    expect(out).toContain('Todos os colegas')
    expect(out).toContain('Beto e Nico')
    expect(out).toContain('Pedir aprovação nesta pasta')
    expect(out).toContain('O que um colega guardar aqui espera o seu sim.')
    expect(out).toContain('Quem fica de fora não acha o arquivo, nem pela busca.')
    // Júlia sees, the area reads and keeps: one pressed in each row
    expect(out).toMatch(/aria-label="Júlia Souza">.*?aria-checked="true"[^>]*>Vê</)
    expect(out).toMatch(/aria-label="Colegas de Financeiro">.*?aria-checked="true"[^>]*>Lê e guarda</)
  })

  it('names who always gets in instead of giving them a row, and says when a colleague is in no area', () => {
    const out = html(financeiro, [financeiro])
    expect(out).toContain('entram em toda pasta da empresa: você e Marcos')
    expect(out).not.toContain('aria-label="Marcos Lima"')
    expect(out).toContain('Colega que não está em nenhuma área')
  })

  it('a folder inside another says it follows the one above', () => {
    const notas = folder('Notas', { parentId: 'Financeiro' })
    const out = html(notas, [financeiro, notas])
    expect(out).toContain('Hoje segue a pasta de cima, Financeiro.')
    expect(out).toContain('A pasta de cima já pede')
    expect(out).toMatch(/aria-label="Júlia Souza">.*?aria-checked="true"[^>]*>Vê</)
  })
})

describe('Ajustes with a team', () => {
  const html = (): string => renderToStaticMarkup(<LeveSettings />)

  it('whoever looks after the Tucano gets "Você" and "Da empresa", with no price or plan', () => {
    const out = html()
    for (const text of ['Você', 'Nome', 'Idioma', 'Tema', 'Seus aparelhos', 'Jeito de ver', 'Da empresa', 'Só quem cuida do Tucano', 'Nome da empresa', 'Serviços ligados', 'Logins guardados', 'Mostrar tudo (modo Completo)']) expect(out, text).toContain(text)
    expect(out).not.toMatch(/R\$|Plano/)
  })

  it('whoever works here sees only what is theirs', () => {
    as('julia')
    const out = html()
    for (const text of ['Nome', 'Idioma', 'Seus aparelhos', 'Logins guardados', 'Jeito de ver', 'Quem trabalha aqui vê só o que é seu. O que é da empresa fica com quem cuida do Tucano.']) expect(out, text).toContain(text)
    for (const text of ['Da empresa', 'Nome da empresa', 'Serviços ligados', 'Mostrar tudo (modo Completo)']) expect(out, text).not.toContain(text)
  })

  it('alone, it is the page it was', () => {
    as('renata', { people: [people[0]!] })
    const out = html()
    expect(out).toContain('Como o time te chama')
    expect(out).toContain('Segurança')
    expect(out).not.toContain('Da empresa')
    expect(out).not.toContain('Seus aparelhos')
  })
})

describe('O que foi feito with a team', () => {
  const NOW = Date.now()
  const messages: Record<string, Message[]> = {
    c1: [
      { id: 'm1', conversationId: 'c1', author: { kind: 'person', id: 'julia' }, text: 'Confere a nota?', at: NOW - 3000 },
      { id: 'r1', conversationId: 'c1', author: { kind: 'agent', id: 'beto' }, text: 'Conferi a nota da gráfica.', at: NOW - 2000, run: { status: 'done', steps: [], endedAt: NOW - 2000 } } as Message
    ]
  }
  const html = (tab: 'feito' | 'rotinas' = 'feito'): string => renderToStaticMarkup(<Done tab={tab} />)

  it('filters by who asked and by area, and says who asked under each line', () => {
    as('renata', { messages })
    const out = html()
    for (const text of ['Todos', 'Meus pedidos', 'Financeiro', 'Conferi a nota da gráfica.', 'pedido de Júlia', 'Quem fez o quê']) expect(out, text).toContain(text)
  })

  it('the third tab is only for whoever looks after the Tucano', () => {
    as('julia', { messages })
    const out = html()
    expect(out).toContain('seu pedido')
    expect(out).not.toContain('Quem fez o quê')
  })

  it('alone: one chip per colleague, no one named', () => {
    as('renata', { people: [people[0]!], messages })
    const out = html()
    expect(out).not.toContain('Meus pedidos')
    expect(out).not.toContain('pedido de')
    expect(out).not.toContain('Quem fez o quê')
  })

  it('the routines, by whose they are, with "Me avise" on the groups’', () => {
    const routine = (id: string, name: string, extra: Partial<Routine>): Routine => ({ id, name, agentId: 'beto', conversationId: 'fin', prompt: '', schedule: { days: [1], time: '08:00' }, enabled: true, createdAt: 0, ...extra }) as Routine
    as('renata', {
      routines: [routine('a', 'Me manda o que vence na semana', { owner: 'renata' }), routine('b', 'Cobra os boletos atrasados', { scope: 'channel', watchers: ['renata'] }), routine('c', 'Resumo da Júlia', { owner: 'julia' })],
      conversations: [{ id: 'fin', kind: 'channel', name: 'financeiro', label: 'Financeiro', members: ['beto'] }] as State['conversations']
    })
    const out = renderToStaticMarkup(<ActivityRoutines />)
    expect(out).toContain('Minhas')
    expect(out).toContain('Me manda o que vence na semana')
    expect(out).toContain('Dos grupos')
    expect(out).toContain('grupo Financeiro')
    expect(out).toMatch(/aria-checked="true"[^>]*aria-label="Me avise quando rodar: Cobra os boletos atrasados"/)
    expect(out).not.toContain('Resumo da Júlia')
  })
})
