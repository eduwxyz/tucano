// Pessoas, in Leve with a team, as each person reads it: whoever looks after the Tucano gets the list with the
// person picked beside it; whoever works here, the same people read only. And the sheets, as they open.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { PeoplePage } = await import('../src/renderer/src/components/leve/team/People')
const { FirstInviteSheet, InviteReady, InviteSheet } = await import('../src/renderer/src/components/leve/team/InviteSheets')
const { RemoveSheet } = await import('../src/renderer/src/components/leve/team/PeopleRemove')

const SOON = Date.now() + 5 * 86_400_000
const day = `${new Date(SOON).getDate()}/${new Date(SOON).getMonth() + 1}`
const people: Person[] = [
  { id: 'renata', name: 'Renata Costa', role: 'owner', about: '' },
  { id: 'marcos', name: 'Marcos Lima', role: 'admin', about: 'Comercial' },
  { id: 'julia', name: 'Júlia Souza', role: 'member', about: 'Atendimento', access: { mode: 'picked', sectors: ['ana'], agents: [], channels: ['clientes'] } },
  { id: 'carla', name: 'Carla Dias', role: 'member', about: 'Atendimento' },
  { id: 'fabio', name: 'Fábio Teles', role: 'member', about: 'Atendimento', delegateTo: 'carla', delegateUntil: SOON }
]
const agent = (id: string, name: string, extra: Partial<Agent> = {}): Agent => ({ id, name, handle: id, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 0, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, ...extra }) as Agent
const agents = [agent('ana', 'Ana', { sectorName: 'Atendimento', owner: 'julia' }), agent('iris', 'Íris', { reportsTo: 'ana', owner: 'julia' }), agent('theo', 'Theo', { owner: 'marcos' })]
const conversations = [
  { id: 'clientes', kind: 'channel', name: 'clientes', label: 'Clientes', members: [] },
  { id: 'feira', kind: 'channel', name: 'feira', label: 'Feira de dezembro', members: [], people: [{ id: 'renata', since: 1 }] }
] as unknown as Conversation[]

const as = (you: string): void => {
  fake = { ...getState(), ready: true, people, agents, conversations, you, me: { ...getState().me, name: people.find((p) => p.id === you)!.name } }
}
const page = (id?: string): string => renderToStaticMarkup(<PeoplePage id={id} />)

beforeEach(() => as('renata'))

describe('Pessoas, for whoever looks after the Tucano', () => {
  it('counts the people, offers to invite, and filters by the area people share', () => {
    const html = page()
    expect(html).toContain('5 pessoas. Cada uma tem o próprio Início.')
    expect(html).toContain('Chamar alguém')
    expect(html).toContain('>Todas</button>')
    expect(html).toContain('>Atendimento</button>')
    expect(html).not.toContain('>Comercial</button>')
  })

  it('opens on the first person that is not me, with the role as three choices and Dono never one', () => {
    const html = page()
    expect(html).toContain('aria-label="Marcos Lima"')
    const roles = [...html.matchAll(/<button type="button" role="radio" aria-checked="(true|false)"( disabled="")? class="lvt-prole[^"]*"><strong>([^<]+)<\/strong>/g)].map((m) => [m[3], m[1], !!m[2]])
    expect(roles).toEqual([
      ['Dono', 'false', true],
      ['Cuida do Tucano', 'true', true],
      ['Trabalha aqui', 'false', false]
    ])
    expect(html).toContain('Quem cuida do Tucano sempre vê todas as áreas e todos os colegas.')
    expect(html).toContain('Tirar do Tucano')
  })

  it('opens on the person asked for: what they see as pills, whom they look after, who answers for them', () => {
    const html = page('julia')
    expect(html).toContain('aria-label="Júlia Souza"')
    expect(html).toContain('O que Júlia vê')
    expect(html).toContain('Só o que eu escolher')
    expect(html).toMatch(/aria-pressed="true" class="lvt-pchip is-on">Atendimento</)
    expect(html).toMatch(/aria-pressed="true" class="lvt-pchip is-on">Clientes</)
    expect(html).toContain('Colegas de outras áreas')
    expect(html).not.toContain('Feira de dezembro') // a closed group is never a pill
    expect(html).toContain('Grupos fechados e conversas: só os que a pessoa participa.')
    expect(html).toContain('Os oks desses colegas chegam pra Júlia.')
    expect(html).toContain('Quem responde por Júlia')
    expect(html).toContain('>Ninguém<')
  })

  it('shows who answers for someone, read only, in the list and in the detail', () => {
    const html = page('fabio')
    expect(html).toContain(`Atendimento · Carla responde até ${day}`)
    expect(html).toContain(`Carla Dias, até ${day}`)
    expect(html).toContain('Só Fábio escolhe isso')
  })

  it('shows the owner fixed, and no way out for them or for me', () => {
    as('marcos')
    const owner = page('renata')
    expect(owner).toContain('O Tucano tem um Dono só.')
    expect(owner).not.toContain('Tirar do Tucano')
    expect(owner).toContain('Quem é dono sempre vê todas as áreas e todos os colegas.')
    const mine = page('marcos')
    expect(mine).not.toContain('Tirar do Tucano')
    expect(mine).toContain('O seu papel, quem muda é quem é dono do Tucano.')
    // Only the owner makes someone look after the Tucano.
    expect(page('carla')).toContain('Só quem é dono do Tucano põe alguém pra cuidar dele.')
  })

  it('keeps what is mine in my own line of the list, with no card on top', () => {
    expect(page()).not.toContain('aria-label="Você"')
    const mine = page('renata')
    expect(mine).toContain('Quem responde por mim')
    expect(mine).toContain('Vai ficar fora?')
    expect(mine).toContain('Até quando')
  })

  it('never says agente, canal, admin or membro', () => {
    for (const html of [page(), page('julia'), page('renata')]) expect(html).not.toMatch(/agente|canal|canais|\badmin|membro/i)
  })
})

describe('Pessoas, for whoever works here', () => {
  it('is read only: no invite, no detail, a way to talk to each one', () => {
    as('carla')
    const html = page()
    expect(html).toContain('Quem trabalha com você aqui.')
    expect(html).not.toContain('Chamar alguém')
    expect(html).not.toContain('Tirar do Tucano')
    expect(html).not.toContain('lvt-pdetail')
    expect(html).toContain('Todo mundo')
    expect(html.match(/>Conversar</g)).toHaveLength(4) // everyone but me
    expect(html).toContain('Pra falar com alguém daqui, abra uma conversa com a pessoa em Conversas, ou chame com @ num grupo.')
    expect(html).toContain(`você responde por Fábio até ${day}`)
    expect(html).toContain('Quem muda isso é quem cuida do Tucano: Renata e Marcos.')
  })

  it('says what I see in words, and offers who may answer for me', () => {
    as('julia')
    const html = page()
    expect(html).toContain('Área: Atendimento · Grupo: Clientes.')
    expect(html).toContain('Ana e Íris. Os oks chegam pra você.')
    expect(html).toContain('Escolha uma pessoa e até quando.')
    expect(html).toContain('type="date"')
  })

  it('once someone answers for me, says who and until when, with Voltei', () => {
    as('fabio')
    const html = page()
    expect(html).toContain(`Carla responde por você até ${day}.`)
    expect(html).toContain('As perguntas e os oks vão pra Carla.')
    expect(html).toContain('Voltei')
    expect(html).not.toContain('type="date"')
  })
})

describe('the sheets', () => {
  const nothing = (): void => {}

  it('Chamar alguém: what the person does, the role (the owner picks), what they see', () => {
    const html = renderToStaticMarkup(<InviteSheet onClose={nothing} onMade={nothing} />)
    expect(html).toContain('Chamar alguém')
    expect(html).toContain('O que a pessoa faz')
    expect(html).toContain('Cuida do Tucano')
    expect(html).toContain('Só o que eu escolher')
    expect(html).toContain('Criar o convite')
    expect(html).not.toMatch(/R\$|plano/i)
    as('marcos')
    const keeper = renderToStaticMarkup(<InviteSheet onClose={nothing} onMade={nothing} />)
    expect(keeper).not.toContain('role="radio" aria-checked="false" class="lvt-prole')
    expect(keeper).toContain('Só quem é dono do Tucano chama alguém pra cuidar dele.')
  })

  it('O convite está pronto: the link, once, and how long it is good', () => {
    const html = renderToStaticMarkup(<InviteReady link="https://x.tucano.sh/?invite=abc" summary="Financeiro · Trabalha aqui · vê tudo" onClose={nothing} />)
    expect(html).toContain('O convite está pronto')
    expect(html).toContain('value="https://x.tucano.sh/?invite=abc"')
    expect(html).toContain('Vale uma vez, por 7 dias. A pessoa abre, diz o nome e entra.')
    expect(html).toContain('Mandar por e-mail')
    expect(html).toContain('Pronto')
  })

  it('before the first invite: on a server, the three things and Continuar; on a computer alone, it ends at the server', () => {
    const server = renderToStaticMarkup(<FirstInviteSheet server onClose={nothing} onContinue={nothing} />)
    expect(server).toContain('Antes de chamar a primeira pessoa')
    expect(server).toContain('Suas conversas continuam só suas')
    expect(server).toContain('ficam guardadas só com você, até você liberar cada uma pro time')
    expect(server).toContain('Continuar')
    const desktop = renderToStaticMarkup(<FirstInviteSheet server={false} onClose={nothing} onContinue={nothing} />)
    expect(desktop).toContain('Um time precisa do Tucano num servidor')
    expect(desktop).toContain('O Tucano do computador é de uma pessoa só.')
    expect(desktop).not.toContain('Continuar')
    expect(desktop).not.toContain('O que o time sabe')
    for (const html of [server, desktop]) expect(html).not.toMatch(/R\$|plano/i)
  })

  it('Tirar alguém: the four lines and the name on the red button', () => {
    const html = renderToStaticMarkup(<RemoveSheet person={people[2]!} onClose={nothing} onDone={nothing} />)
    expect(html).toContain('Tirar Júlia do Tucano?')
    expect(html.match(/class="lvt-point"/g)).toHaveLength(4)
    expect(html).toContain('Hoje Júlia cuida de Ana e Íris.')
    expect(html).toMatch(/class="lv-btn lv-btn--tall lvt-pbad">Tirar Júlia</)
  })
})
