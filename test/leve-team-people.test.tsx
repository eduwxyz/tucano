// Pessoas, in Leve with a team, as each person reads it: whoever looks after the Tucano gets the list with the
// person picked beside it; whoever works here, the same people read only. And the sheets, as they open.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation, Invite, Person } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
let invites: Invite[] | null = []
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), useInvites: (on = true) => (on ? invites : []) }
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

beforeEach(() => {
  as('renata')
  invites = []
})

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

describe('Pessoas, an invite waiting', () => {
  const NOW = Date.now()
  const invite = (id: string, extra: Partial<Invite> = {}): Invite => ({ id, role: 'member', about: 'cuida do comercial', name: 'Beatriz', createdBy: 'renata', createdAt: NOW - 1000, expiresAt: SOON, ...extra })

  it('is a row of the list: a dashed face, whom for, "ainda não entrou" and the tag', () => {
    invites = [invite('i1'), invite('old', { usedAt: NOW - 10 }), invite('late', { expiresAt: NOW - 1 })]
    const html = page()
    expect(html).toContain('5 pessoas e 1 convite enviado. Cada pessoa tem o próprio Início.')
    expect(html).toContain('lvt-prow lvt-prow--invite')
    expect(html).toContain('lvt-face lvt-face--invite')
    expect(html).toContain('<strong>Beatriz</strong><span>cuida do comercial · ainda não entrou</span>')
    expect(html).toContain('lvt-ptag lvt-ptag--invite">Convite enviado<')
    expect(html.match(/lvt-prow--invite/g)).toHaveLength(1) // used and past ones aren't waiting
    expect(html).not.toContain('lvt-pinv') // the old box over the list is gone
  })

  it('opens beside the list when picked: who made it, what it says, until when, another link and cancel', () => {
    invites = [invite('i1')]
    const html = page('invite:i1')
    expect(html).toContain('aria-label="Beatriz"')
    expect(html).toContain('Convite feito por você hoje')
    expect(html).toContain('Trabalha aqui · cuida do comercial · vê tudo')
    expect(html).toContain(`O link vale até ${day}.`)
    expect(html).toContain('Gerar outro link')
    expect(html).toContain('O link de antes deixa de valer e você manda o novo do mesmo jeito.')
    expect(html).toContain('Cancelar o convite')
    expect(html).not.toContain('Tirar do Tucano')
  })

  it('alone with an invite, the page lists me and it, and opens on the invite', () => {
    fake = { ...fake, people: [people[0]!] }
    invites = [invite('i1', { name: undefined, about: 'Financeiro', access: { mode: 'picked', sectors: [], agents: [], channels: [] } })]
    const html = page()
    expect(html).toContain('1 pessoa e 1 convite enviado.')
    expect(html).toContain('<strong>Financeiro</strong><span>ainda não entrou</span>')
    expect(html).toContain('Trabalha aqui · Financeiro · vê só o que você escolheu')
  })

  it('one someone else made, for whoever looks after the Tucano: says who, and an admin invite is the owner\'s alone', () => {
    as('marcos')
    invites = [invite('i1', { createdBy: 'renata', createdAt: NOW - 3 * 86_400_000 }), invite('i2', { role: 'admin', name: 'Caio' })]
    const one = page('invite:i1')
    const d = new Date(NOW - 3 * 86_400_000)
    expect(one).toContain(`Convite feito por Renata em ${d.getDate()}/${d.getMonth() + 1}`)
    expect(one).toContain('Gerar outro link')
    const admin = page('invite:i2')
    expect(admin).toContain('Cuida do Tucano · cuida do comercial · vê tudo')
    expect(admin).not.toContain('Gerar outro link')
    expect(admin).not.toContain('Cancelar o convite')
  })

  it('an invite back says whom it brings back', () => {
    invites = [invite('i1', { name: 'Paulo Alves', restore: 'paulo' })]
    const html = page('invite:i1')
    expect(html).toContain('Pra Paulo Alves voltar')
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

  it('Chamar alguém: the name and what they do, the role as two cards (the owner picks), what they see folded into Tudo', () => {
    const html = renderToStaticMarkup(<InviteSheet onClose={nothing} onMade={nothing} />)
    expect(html).toContain('Chamar alguém')
    expect(html).toContain('<span>Nome</span>')
    expect(html).toContain('placeholder="Ex.: Júlia"')
    expect(html).toContain('<span>O que faz</span>')
    expect(html).toContain('A pessoa pode mudar ao entrar.')
    expect(html).toContain('lvt-proles lvt-proles--row')
    expect(html).toContain('Cuida do Tucano')
    expect(html).toContain('Tudo: todas as áreas e colegas')
    expect(html).toContain('>Mudar</button>')
    expect(html).not.toContain('Só o que eu escolher') // folded until Mudar
    expect(html).toContain('Criar o convite')
    expect(html).not.toMatch(/R\$|plano|convidad[oa]\b|\bela\b|\bele\b/i)
    as('marcos')
    const keeper = renderToStaticMarkup(<InviteSheet onClose={nothing} onMade={nothing} />)
    expect(keeper).not.toContain('role="radio" aria-checked="false" class="lvt-prole')
    expect(keeper).toContain('Só quem é dono do Tucano chama alguém pra cuidar dele.')
  })

  it('the invite ready: its message to the person, WhatsApp, E-mail, Copiar, and how to get another link', () => {
    fake = { ...fake, settings: { ...fake.settings, workspaceLabel: 'Costa & Lima' } }
    const html = renderToStaticMarkup(<InviteReady link="https://x.tucano.sh/?invite=abc" name="Júlia" summary="Trabalha aqui · Financeiro · vê tudo" onClose={nothing} />)
    expect(html).toContain('Agora é só mandar pra Júlia')
    expect(html).toContain('Trabalha aqui · Financeiro · vê tudo')
    expect(html).toContain('Oi, Júlia! Te chamei pro Tucano da Costa &amp; Lima, onde a gente trabalha junto com o time de IA. Entra por aqui:\nhttps://x.tucano.sh/?invite=abc</textarea>')
    expect(html).toContain('WhatsApp')
    expect(html).toContain('E-mail')
    expect(html).toContain('Copiar')
    expect(html).toContain('Copiar só o link')
    expect(html).toContain('Vale 7 dias e entra uma pessoa só. Até entrar, Júlia aparece em Pessoas com <strong>Gerar outro link</strong>, se esse se perder.')
    expect(html).toContain('Pronto')
    const nameless = renderToStaticMarkup(<InviteReady link="https://x.tucano.sh/?invite=abc" summary="Trabalha aqui · vê tudo" onClose={nothing} />)
    expect(nameless).toContain('Agora é só mandar o convite')
    expect(nameless).toContain('Oi! Te chamei')
    expect(nameless).toContain('Até alguém entrar, o convite aparece em Pessoas')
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
