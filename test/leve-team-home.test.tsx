// Leve's day to day with a team, as it renders: Início for whoever looks after the team and for whoever
// works there, deciding what someone else asked for, waiting on someone else's ok, and a colleague's
// question. And alone, Início with nothing of a team in it.
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Approval, Conversation, Inbox, Invite, Message, Person, Run } from '../src/shared/types'
import type { InboxDoc } from '../src/shared/docs'
import type { State } from '../src/renderer/src/store'

let fake: State
let inviting = false // on a server, where inviting is
let invites: Invite[] | null = []
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake), canInvite: (s: State) => inviting && real.amAdmin(s), useInvites: (on = true) => (on ? invites : []) }
})
const { getState } = await import('../src/renderer/src/store')
const { Home } = await import('../src/renderer/src/components/leve/Home')
const { Decide } = await import('../src/renderer/src/components/leve/Decide')
const { WaitingPage } = await import('../src/renderer/src/components/leve/team/Waiting')
const { QuestionPage } = await import('../src/renderer/src/components/leve/team/Question')

const NOW = new Date(2026, 10, 28, 15, 0).getTime() // Saturday, 15:00
const at = (h: number, m = 0): number => new Date(2026, 10, 28, h, m).getTime()
const HOUR = 3_600_000

const person = (id: string, name: string, role: Person['role'] = 'member', extra: Partial<Person> = {}): Person => ({ id, name, role, about: '', ...extra })
const renata = person('renata', 'Renata Costa', 'owner')
const marcos = person('marcos', 'Marcos Lima', 'admin')
const julia = person('julia', 'Júlia Souza')
const fabio = person('fabio', 'Fábio Teles', 'member', { delegateTo: 'julia', delegateUntil: new Date(2026, 11, 4, 18, 0).getTime() })
const people = [renata, marcos, julia, fabio]

const agent = (id: string, name: string, owner: string, role = ''): Agent => ({ id, name, handle: id, role, color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'auto', computer: false, archived: false, owner }) as Agent
const agents = [agent('beto', 'Beto', 'renata', 'Financeiro'), agent('ana', 'Ana', 'julia', 'Atendimento'), agent('duda', 'Duda', 'renata', 'Comercial')]

const run = (status: Run['status'], extra: Partial<Run> = {}): Run => ({ status, steps: [], ...extra }) as Run
const said = (id: string, by: string, when: number, text: string, conversationId: string): Message => ({ id, conversationId, author: { kind: 'person', id: by }, text, at: when })
const messages: Record<string, Message[]> = {
  fin: [
    said('p0', 'julia', at(9, 0), 'Ana, responde os clientes do fim de semana', 'fin'),
    { id: 'd0', conversationId: 'fin', author: { kind: 'agent', id: 'ana' }, text: 'Respondi 6 clientes do fim de semana.', at: at(9, 12), run: run('done', { endedAt: at(9, 12), replyTo: 'p0' }) },
    said('p1', 'julia', at(13, 2), 'Beto, paga a gráfica do material da feira? A nota chegou hoje.', 'fin'),
    { id: 'm1', conversationId: 'fin', author: { kind: 'agent', id: 'beto' }, text: '', at: at(13, 3), run: run('waiting_approval', { replyTo: 'p1', approvalId: 'a1' }) }
  ],
  feira: [said('c1', 'marcos', at(9, 40), '@renata, fechamos o estande de 9 m² ou o de 12?', 'feira')]
}
const group = (id: string, label: string, extra: Partial<Conversation> = {}): Conversation => ({ id, kind: 'channel', name: id, label, members: [], ...extra })
const pay: Approval = {
  id: 'a1',
  hash: 'h',
  agentId: 'beto',
  conversationId: 'fin',
  messageId: 'm1',
  connectorId: 'banco',
  connectorName: 'Banco',
  tool: 'create_payment',
  args: { amount: 4800, to: 'Gráfica Pontual' },
  why: 'O material da feira.',
  highRisk: false,
  state: 'pending',
  createdAt: at(13, 10),
  expiresAt: NOW + 24 * HOUR,
  requestedBy: 'julia',
  checked: 'A nota bate com o orçamento: mesmo valor.',
  sources: [{ name: 'Nota fiscal 1.284' }]
}
const file = { doc: { id: 'doc1', name: 'Tabela de preços 2027.xlsx', kind: 'sheet', summary: '', updatedAt: at(10, 15), updatedBy: 'agent:duda', folderId: 'f1' }, folderPath: ['Comercial'] } as unknown as InboxDoc
const question: Inbox['questions'][number] = {
  id: 'q1',
  agentId: 'duda',
  text: 'Qual desconto vocês combinaram com a Bom Grão?',
  askedTo: 'marcos',
  requestedBy: 'julia',
  state: 'open',
  deadlineAt: at(19, 0),
  createdAt: at(14, 50),
  decisions: [{ question: 'Qual desconto vocês combinaram com a Bom Grão?', kind: 'single', options: [{ label: '5%', description: 'O que está no e-mail do dia 20' }, { label: '10%' }] }]
}

// The same company, seen by one of its people: what the core sends them.
const as = (you: Person, extra: Partial<State> = {}): State => ({
  ...getState(),
  ready: true,
  agents,
  people,
  you: you.id,
  me: { ...getState().me, name: you.name },
  messages,
  conversations: [group('fin', 'Financeiro'), group('feira', 'Feira de dezembro', you.id === 'renata' ? { unread: 1 } : {})],
  approvals: [pay],
  inbox: { approvals: [], questions: [] },
  ...extra
})

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterAll(() => vi.useRealTimers())
beforeEach(() => {
  fake = as(renata)
  inviting = false
  invites = []
})

describe('Início for whoever looks after the team', () => {
  it('says whose request each thing is, who called, what file waits, and what the company did', () => {
    fake = as(renata, { inbox: { approvals: [pay], questions: [], documents: [file] } })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('<span class="lvt-h-from">pedido de Júlia</span>')
    expect(html).toContain('Pagar é com quem cuida de Beto')
    expect(html).toContain('Ver e decidir')
    expect(html).toContain('Perguntar pra Júlia')
    expect(html).toContain('Grupo Feira de dezembro')
    expect(html).toContain('Marcos chamou você')
    expect(html).toContain('“@renata, fechamos o estande de 9 m² ou o de 12?”')
    expect(html).toContain('Abrir o grupo')
    expect(html).toContain('Duda · Arquivos · pasta Comercial')
    expect(html).toContain('Tabela de preços 2027.xlsx')
    expect(html).toContain('Abrir o arquivo')
    expect(html).toContain('Feito hoje na empresa')
    expect(html).toContain('Meus pedidos')
    expect(html).toContain('<span class="lvt-h-done__for">pedido de Júlia</span>')
    expect(html).toContain('Ver todo o time')
    expect(html).toContain('3 colegas')
    expect(html).toContain('Quem pediu hoje')
    expect(html).toContain('2 pedidos')
    expect(html).toContain('4 pessoas')
    expect(html).not.toContain('Esperando outra pessoa')
    expect(html).not.toContain('Você responde por')
  })
})

describe('Início for whoever works there', () => {
  it('says what waits on someone else, what was done for them, and who they answer for', () => {
    fake = as(julia)
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('Esperando outra pessoa')
    expect(html).toContain('<span class="lvt-h-from">com Renata</span>, desde 13:10.')
    expect(html).toContain('Feito hoje pra você')
    expect(html).toContain('Respondi 6 clientes do fim de semana.')
    expect(html).toContain('Você responde por Fábio até sexta, 4/12')
    expect(html).toContain('As perguntas e os oks de Fábio chegam aqui.')
    expect(html).toContain('Esperando Renata')
    expect(html).not.toContain('Quem pediu hoje')
    expect(html).not.toContain('Meus pedidos')
    expect(html).not.toContain('lvt-h-done__for') // all of it is theirs: no need to say whose
  })

  it('shows what someone else decided today on their request', () => {
    fake = as(julia, { approvals: [{ ...pay, state: 'approved', decidedBy: 'renata', decidedAt: at(13, 20) }] })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('Decidido hoje nos seus pedidos')
    expect(html).toContain('Renata deu o ok')
    expect(html).not.toContain('Esperando outra pessoa')
  })
})

describe('alone', () => {
  it('Início has nothing of a team in it', () => {
    fake = as(renata, { people: [renata], inbox: { approvals: [], questions: [] }, approvals: [{ ...pay, requestedBy: 'renata' }] })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('Precisa de você')
    expect(html).toContain('>Feito hoje<')
    expect(html).not.toContain('lvt-h-')
    expect(html).not.toContain('pedido de')
    expect(html).not.toContain('Ver todo o time')
    expect(html).not.toContain('chamou você')
  })

  it('deciding says nothing of who asked', () => {
    fake = as(renata, { people: [renata], approvals: [{ ...pay, requestedBy: 'renata' }] })
    const html = renderToStaticMarkup(<Decide id="a1" />)
    expect(html).not.toContain('lvt-h-')
    expect(html).not.toContain('Perguntar pra')
  })
})

describe('deciding what someone else asked for', () => {
  it('shows their words, why it waits for me, and a way to ask them', () => {
    fake = as(renata, { inbox: { approvals: [pay], questions: [] } })
    const html = renderToStaticMarkup(<Decide id="a1" />)
    expect(html).toContain('<strong>Júlia</strong> pediu, hoje às 13:02')
    expect(html).toContain('Beto, paga a gráfica do material da feira? A nota chegou hoje.')
    expect(html).toContain('pagar é sempre com quem cuida do colega, e quem cuida de Beto é você.')
    expect(html).toContain('De onde tirei:')
    expect(html).toContain('Perguntar pra Júlia')
    expect(html).toContain('Júlia vê no Início o que você decidir. Quem cuida do Tucano também pode decidir.')
  })

  it('for whoever looks after the Tucano, says whose colleague it is', () => {
    fake = as(marcos, { inbox: { approvals: [pay], questions: [] } })
    const html = renderToStaticMarkup(<Decide id="a1" />)
    expect(html).toContain('quem cuida de Beto é Renata. Você cuida do Tucano, então também pode decidir.')
    expect(html).toContain('Renata, que cuida de Beto, também pode decidir.')
  })
})

describe('waiting on someone', () => {
  it('says who it is with, the steps so far, and what I can do', () => {
    fake = as(julia)
    const html = renderToStaticMarkup(<WaitingPage id="a1" />)
    expect(html).toContain('Esperando Renata')
    expect(html).toContain('Você pediu, Beto deixou pronto. Pagar é com quem cuida de Beto.')
    expect(html).toContain('<strong>Você pediu</strong>')
    expect(html).toContain('13:02')
    expect(html).toContain('<strong>Beto deixou pronto</strong>')
    expect(html).toContain('A nota bate com o orçamento: mesmo valor.')
    expect(html).toContain('<strong>Com Renata</strong>')
    expect(html).toContain('desde 13:10')
    expect(html).toContain('De onde Beto tirou:')
    expect(html).toContain('Nota fiscal 1.284')
    expect(html).toContain('Falar com Renata')
    expect(html).toContain('Cancelar o pedido')
    expect(html).toContain('Se Renata não puder, quem cuida do Tucano também decide.')
  })

  it('once decided, says what was decided and by whom', () => {
    fake = as(julia, { approvals: [{ ...pay, state: 'refused', decidedBy: 'renata', decidedAt: at(13, 20), reason: 'Falta a nota.' }] })
    const html = renderToStaticMarkup(<WaitingPage id="a1" />)
    expect(html).toContain('Renata não deu o ok')
    expect(html).toContain('Falta a nota.')
    expect(html).toContain('Ver na conversa')
    expect(html).not.toContain('Cancelar o pedido')
  })

  it('says so when the request is gone', () => {
    fake = as(julia, { approvals: [] })
    expect(renderToStaticMarkup(<WaitingPage id="a1" />)).toContain('Esse pedido não está mais aqui.')
  })
})

describe('a colleague’s question', () => {
  it('shows the question with its choices, for whose request, and what happens with no answer', () => {
    fake = as(marcos, { inbox: { approvals: [], questions: [question] } })
    const html = renderToStaticMarkup(<QuestionPage id="q1" />)
    expect(html).toContain('Duda precisa de uma resposta sua')
    expect(html).toContain('<span class="lvt-h-from">pedido de Júlia</span>')
    expect(html).toContain('Qual desconto vocês combinaram com a Bom Grão?')
    expect(html).toContain('<strong>5%</strong><span>O que está no e-mail do dia 20</span>')
    expect(html).toContain('Outra resposta')
    expect(html).toContain('Responder')
    expect(html).toContain('Sem resposta até hoje às 19:00, Júlia recebe um aviso e pode responder.')
    expect(html).toContain('Vai ficar fora? Escolha quem responde por você em ')
  })

  it('with no choices, asks for the answer in a field', () => {
    const { decisions: _d, ...plain } = question
    fake = as(marcos, { inbox: { approvals: [], questions: [plain] } })
    const html = renderToStaticMarkup(<QuestionPage id="q1" />)
    expect(html).toContain('<textarea')
    expect(html).not.toContain('lvt-h-option')
  })

  it('says who I answer for when the question was for them', () => {
    fake = as(julia, { inbox: { approvals: [], questions: [{ ...question, askedTo: 'fabio', requestedBy: 'marcos' }] } })
    const html = renderToStaticMarkup(<QuestionPage id="q1" />)
    expect(html).toContain('Você responde por Fábio')
    expect(html).toContain('até sexta, 4/12.')
    expect(html).not.toContain('Vai ficar fora?')
  })

  it('says so when it is gone or already answered', () => {
    fake = as(marcos)
    expect(renderToStaticMarkup(<QuestionPage id="q1" />)).toContain('Essa pergunta não está mais aqui')
    fake = as(marcos, { inbox: { approvals: [], questions: [], answered: [{ ...question, state: 'answered', answeredBy: 'renata' }] } })
    expect(renderToStaticMarkup(<QuestionPage id="q1" />)).toContain('Essa pergunta já foi respondida por Renata.')
  })
})

describe('people coming in', () => {
  const lone = (extra: Partial<State> = {}): State => as(renata, { people: [renata], messages: {}, approvals: [], conversations: [], ...extra })

  it('alone on a server, Início calls the team in, asking the company name while it has none', () => {
    inviting = true
    fake = lone({ settings: { ...getState().settings, workspaceLabel: '' } })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('Trabalhe com o seu time aqui')
    expect(html).toContain('Chame quem trabalha com você. Cada pessoa tem o próprio Início, pede do jeito dela e vê o que você deixar.')
    expect(html).toContain('Nome da empresa')
    expect(html).toContain('placeholder="Ex.: Costa &amp; Lima"')
    expect(html).toContain('Chamar alguém')
    expect(html).toContain('Agora não')
    expect(html).not.toContain('Convite enviado:')
  })

  it('put away with Agora não, the card stays away', () => {
    inviting = true
    fake = lone({ settings: { ...getState().settings, onboarding: { done: true, loneCardHidden: true } } })
    expect(renderToStaticMarkup(<Home />)).not.toContain('Trabalhe com o seu time aqui')
  })

  it('once the company has a name, only Chamar alguém; with an invite waiting, says for whom', () => {
    inviting = true
    invites = [{ id: 'i1', role: 'member', about: 'Financeiro', name: 'Beatriz', createdBy: 'renata', createdAt: NOW - HOUR, expiresAt: NOW + 6 * 24 * HOUR }]
    fake = lone({ settings: { ...getState().settings, workspaceLabel: 'Costa & Lima' } })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('Trabalhe com o seu time aqui')
    expect(html).not.toContain('Nome da empresa')
    expect(html).toContain('Convite enviado: Beatriz')
  })

  it('no card on a computer alone, with a team, or for whoever works there', () => {
    fake = lone()
    expect(renderToStaticMarkup(<Home />)).not.toContain('Trabalhe com o seu time aqui')
    inviting = true
    fake = as(renata)
    expect(renderToStaticMarkup(<Home />)).not.toContain('Trabalhe com o seu time aqui')
    fake = as(julia, { people: [julia] })
    expect(renderToStaticMarkup(<Home />)).not.toContain('Trabalhe com o seu time aqui')
  })

  it('"<Nome> entrou no time" for whoever invited them, with Ver em Pessoas and Dar oi', () => {
    fake = as(renata, { inbox: { approvals: [], questions: [], joined: [{ personId: 'julia', at: NOW - HOUR }, { personId: 'fabio', at: NOW - 2 * HOUR, restored: true }, { personId: 'gone', at: NOW }] } })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('Júlia Souza entrou no time')
    expect(html).toContain('Fábio Teles voltou pro time')
    expect(html).toContain('Trabalha aqui · vê tudo')
    expect(html.match(/>Ver em Pessoas</g)).toHaveLength(2)
    expect(html.match(/>Dar oi</g)).toHaveLength(2)
    expect(html.indexOf('Júlia Souza entrou')).toBeLessThan(html.indexOf('Fábio Teles voltou')) // the newest first
    expect(html).not.toMatch(/\b(a|o) Júlia|convidad[oa]|nova\b/)
    fake = as(renata)
    expect(renderToStaticMarkup(<Home />)).not.toContain('entrou no time')
  })

  it('the first day of whoever just came in: who called them and for what, who is here, three ways to start', () => {
    const guest = { by: 'Renata Costa', byId: 'renata', about: 'cuida do comercial', at: NOW - HOUR, landed: true as const }
    fake = as(julia, { messages: {}, approvals: [], settings: { ...getState().settings, onboarding: { done: true, guest } } })
    const html = renderToStaticMarkup(<Home />)
    expect(html).toContain('· seu primeiro dia')
    expect(html).toContain('Boas-vindas, Júlia.')
    expect(html).toContain('Renata te chamou pra cá · cuida do comercial')
    expect(html).toContain('Aqui você pede e o time faz.')
    expect(html).toContain('O que você pede direto a um colega só você lê.')
    expect(html).toContain('Quem está aqui')
    expect(html).toContain('<strong>Renata Costa</strong> · Dono')
    expect(html).toContain('<strong>Fábio Teles</strong> · Trabalha aqui')
    expect(html).toContain('<strong>3 colegas</strong> · Beto, Ana, Duda')
    expect(html).toContain('Pra começar no time')
    expect(html).toContain('Me apresenta o time')
    expect(html).toContain('O que tem aberto na minha área?')
    expect(html).toContain('Pelo que você faz aqui: cuida do comercial.')
    expect(html).toContain('Ligar o meu e-mail e a agenda')
    expect(html).not.toContain('Comece por uma destas')
    expect(html).not.toContain('acabou de chegar')
    expect(html).not.toMatch(/agente|canal|convidad[oa]/i)
  })

  it('days after coming in (or an invite from before the first day existed), no first day again', () => {
    for (const guest of [{ by: 'Renata Costa', byId: 'renata', at: NOW - 4 * 24 * HOUR }, { by: 'Renata Costa' }]) {
      fake = as(julia, { messages: {}, approvals: [], settings: { ...getState().settings, onboarding: { done: true, guest } } })
      expect(renderToStaticMarkup(<Home />)).not.toContain('Pra começar no time')
    }
  })

  it('once they asked for something, Início is the day to day again', () => {
    const guest = { by: 'Renata Costa', byId: 'renata', at: NOW - HOUR }
    fake = as(julia, { settings: { ...getState().settings, onboarding: { done: true, guest } } })
    const html = renderToStaticMarkup(<Home />)
    expect(html).not.toContain('seu primeiro dia')
    expect(html).not.toContain('Pra começar no time')
    expect(html).toContain('Feito hoje pra você')
  })
})
