// Leve's view of the data (src/renderer/src/components/leve/leve-data.ts): what needs the person,
// what was done, the counts the numbers draw, and the agenda's lanes. Only what the Tucano has.
import { describe, expect, it } from 'vitest'
import type { Approval, Inbox, Memory, Message, Run } from '../src/shared/types'
import { countByDay, dayStart, doneOf, firstLine, greeting, lastDays, leaderOf, monthDays, needsOf, rulesOf, tallyOf, totalOf } from '../src/renderer/src/components/leve/leve-data'
import { asksKey, leveApp, leveArgs, leveWhat, noWayBack } from '../src/renderer/src/components/leve/what'
import { laneOut } from '../src/renderer/src/components/leve/Done'
import { argLines } from '../src/renderer/src/components/leve/Decide'
import type { Skill } from '../src/shared/types'

const NOW = new Date(2026, 10, 25, 15, 0).getTime()
const HOUR = 3_600_000
const run = (status: Run['status'], extra: Partial<Run> = {}): Run => ({ status, steps: [], ...extra }) as Run
const reply = (id: string, agent: string, status: Run['status'], at: number, text = 'Feito.', extra: Partial<Run> = {}): Message => ({ id, conversationId: 'c1', author: { kind: 'agent', id: agent }, text, at, run: run(status, { endedAt: at, ...extra }) })
const inbox: Inbox = { approvals: [], questions: [] }
const approval = (id: string, extra: Partial<Approval> = {}): Approval => ({ id, hash: 'h', agentId: 'leo', conversationId: 'c1', messageId: 'm', connectorId: 'mail', connectorName: 'E-mail', tool: 'send', args: {}, why: 'Responder a escola', highRisk: false, state: 'pending', createdAt: NOW - HOUR, expiresAt: NOW + HOUR, ...extra }) as Approval

describe('what needs the person', () => {
  it('lists pending approvals, questions, replies that stopped and memories to keep, newest first', () => {
    const messages = {
      c1: [reply('q1', 'bia', 'waiting_input', NOW - 2 * HOUR, 'Qual o seu prazo?', { question: 'Pra quando você precisa?' }), reply('f1', 'leo', 'failed', NOW - 3 * HOUR)]
    }
    const memories: Memory[] = [{ id: 'mem', scope: 'person:ana', text: 'Prefere voo de manhã', state: 'pending', origin: 'agent', agentId: 'juno', messageIds: [], createdAt: NOW - 30 * 60_000, confirmedAt: 0 }]
    const needs = needsOf({ approvals: [approval('a1'), approval('a2', { state: 'approved' })], messages, memories, you: 'ana', team: false, inbox, now: NOW })
    expect(needs.map((n) => n.kind)).toEqual(['memory', 'approval', 'question', 'stopped'])
    expect(needs.find((n) => n.kind === 'question')!.text).toBe('Pra quando você precisa?')
  })

  it('puts first what stops the whole team: a service to sign in to again, the AI at its limit', () => {
    const messages = { c1: [reply('q1', 'bia', 'waiting_input', NOW - HOUR)] }
    const needs = needsOf({ approvals: [], messages, memories: [], you: 'ana', team: false, inbox, now: NOW, services: [{ id: 'cmp', name: 'Google', status: 'needs_auth' }], ai: [{ who: 'Claude', resetsAt: NOW + HOUR }, { who: 'ChatGPT', resetsAt: NOW - 1 }] })
    expect(needs.map((n) => n.kind)).toEqual(['service', 'ai', 'question']) // a limit already over is gone
    expect(needs[0]).toMatchObject({ key: 'c:cmp:needs_auth', service: { name: 'Google' } })
  })

  it('drops a reply that stopped once the same agent did well after it, and old ones', () => {
    const messages = { c1: [reply('f1', 'leo', 'failed', NOW - 3 * HOUR), reply('ok', 'leo', 'done', NOW - HOUR), reply('f2', 'bia', 'limit_reached', NOW - 30 * HOUR)] }
    expect(needsOf({ approvals: [], messages, memories: [], you: 'ana', team: false, inbox, now: NOW })).toEqual([])
  })

  it('with a team, only what is the person’s to decide or answer', () => {
    const messages = { c1: [reply('q1', 'bia', 'waiting_input', NOW - HOUR), reply('q2', 'bia', 'waiting_input', NOW - HOUR)] }
    const mine: Inbox = { approvals: [approval('a9')], questions: [{ id: 'q2' } as Inbox['questions'][number]] }
    const needs = needsOf({ approvals: [approval('a1')], messages, memories: [], you: 'ana', team: true, inbox: mine, now: NOW })
    expect(needs.map((n) => n.key).sort()).toEqual(['a:a9', 'q:q2'])
  })
})

describe('a way of doing something an agent proposes', () => {
  it('asks the person to keep it; one of the person’s own (no proposer) or already active is not asked', () => {
    const skill = (id: string, extra: Partial<Skill>): Skill => ({ id, name: 'pagar-a-luz', description: 'Como você gosta de pagar a conta de luz', body: '', agents: [], state: 'pending', createdAt: NOW - HOUR, updatedAt: NOW - HOUR, ...extra })
    const needs = needsOf({ approvals: [], messages: {}, memories: [], you: 'ana', team: false, inbox, now: NOW, skills: [skill('k1', { proposedBy: 'bia' }), skill('k2', {}), skill('k3', { proposedBy: 'bia', state: 'active' })] })
    expect(needs.map((n) => [n.kind, n.agentId])).toEqual([['skill', 'bia']])
  })
})

describe('what an approval carries, in lines', () => {
  it('keeps short text values and leaves ids and objects out', () => {
    const lines = argLines({ to: 'escola@colegio.br', subject: 'Passeio do Theo', id: '0b8f6c2e-5a1d-4c33-9f3e-1a2b3c4d5e6f', body: { html: true }, count: 2 })
    expect(lines.map((l) => l.value)).toEqual(['escola@colegio.br', 'Passeio do Theo', '2'])
    // An argument named as something every object has goes by its own name.
    expect(argLines({ constructor: 'x', toString: 'y' }).map((l) => l.key)).toStrictEqual(['constructor', 'to string'])
  })
})

describe('a colleague asking for a service', () => {
  it('shows no raw line for the level: the title says it', () => {
    expect(leveArgs(approval('a', { tool: 'request_access', args: { nivel: 'read_write' } }))).toEqual({})
    expect(leveArgs(approval('b', { tool: 'send', args: { to: 'x@y.z' } }))).toEqual({ to: 'x@y.z' })
  })
})

describe('an ok that has no way back', () => {
  it('never gets a one-click ok, in any language, and a key is given on its own card', () => {
    expect(noWayBack(approval('a', { tool: 'send_email' }))).toBe(true)
    expect(noWayBack(approval('b', { tool: 'pay_invoice' }))).toBe(true)
    expect(noWayBack(approval('c', { tool: 'create_event' }))).toBe(false)
    expect(noWayBack(approval('d', { tool: 'create_event', highRisk: true }))).toBe(true)
    expect(asksKey(approval('e', { connectorId: 'cofre', tool: 'request_key' }))).toBe(true)
  })
})

describe('what was done', () => {
  it('counts the team’s finished replies, not the Tuca’s, nor routine replies with no news', () => {
    const messages = {
      c1: [reply('d1', 'leo', 'done', NOW - HOUR, '**Separei** 41 e-mails.\nDetalhes…'), reply('t1', 'tuca', 'done', NOW - HOUR), reply('n1', 'bia', 'done', NOW - HOUR, 'Nada novo', { noNews: true }), reply('w1', 'bia', 'working', NOW)]
    }
    const done = doneOf(messages, [{ id: 'tuca', kind: 'tuca' }, { id: 'leo' }, { id: 'bia' }], NOW - 24 * HOUR)
    expect(done).toEqual([{ id: 'd1', agentId: 'leo', conversationId: 'c1', at: NOW - HOUR, text: 'Separei 41 e-mails.', failed: false }])
  })

  it('leaves out a reply that stopped to ask for an ok or to ask a question: what was done comes in the reply after', () => {
    const messages = {
      c1: [reply('ask', 'leo', 'done', NOW - 2 * HOUR, 'Pedi a sua aprovação pra apagar.', { approvalId: 'p1' }), reply('did', 'leo', 'done', NOW - HOUR, 'Apaguei a tarefa.')],
      c2: [reply('q', 'bia', 'done', NOW - 2 * HOUR, 'Perguntei o prazo.', { question: 'Pra quando?' }), reply('a', 'bia', 'done', NOW - HOUR, 'Ficou pra sexta.')]
    }
    expect(doneOf(messages, [{ id: 'leo' }, { id: 'bia' }], NOW - 24 * HOUR).map((d) => d.id).sort()).toEqual(['a', 'did'])
  })

  it('counts what the Tuca did himself, never what he passed on or relayed', () => {
    const card = { title: 'Passaporte do Theo', rows: [{ label: 'Taxa', value: 'R$ 257,25' }] }
    const messages = {
      c1: [
        reply('card', 'tuca', 'done', NOW - 3 * HOUR, 'Pesquisei eu mesmo.', { result: card }),
        reply('remind', 'tuca', 'done', NOW - 2 * HOUR, 'Agendei o lembrete.', { routineIds: ['r1'] }),
        reply('passed', 'tuca', 'done', NOW - HOUR, 'Passei pra Lia.', { delegations: [{ id: 'd1' }] as never }),
        reply('relay', 'tuca', 'done', NOW - HOUR, 'Sua semana, montada pela Lia.')
      ]
    }
    expect(doneOf(messages, [{ id: 'tuca', kind: 'tuca' }], NOW - 24 * HOUR).map((d) => d.id).sort()).toEqual(['card', 'remind'])
  })

  it('reads a reply’s first line plain', () => {
    expect(firstLine('```\ncode\n```\n[Veja aqui](http://x) o *resumo*')).toBe('code')
    expect(firstLine('# Título\n\ntexto')).toBe('Título')
    expect(firstLine('a'.repeat(200), 20)).toHaveLength(20)
  })
})

describe('the numbers', () => {
  it('counts per day and agent, without the failed ones, and finds who did the most', () => {
    const today = dayStart(NOW)
    const counts = countByDay([
      { agentId: 'leo', at: NOW, failed: false },
      { agentId: 'leo', at: NOW - HOUR, failed: false },
      { agentId: 'bia', at: NOW, failed: false },
      { agentId: 'bia', at: NOW, failed: true }
    ])
    expect(totalOf(counts.get(today))).toBe(3)
    expect(leaderOf(counts.get(today), ['bia', 'leo'])).toBe('leo')
  })

  it('has the last seven days ending today and every day of the month', () => {
    const days = lastDays(NOW)
    expect(days).toHaveLength(7)
    expect(days.at(-1)).toBe(dayStart(NOW))
    expect(monthDays(NOW)).toHaveLength(30) // November
  })

  it('greets by the time of day with the first name', () => {
    expect(greeting(new Date(2026, 0, 1, 9).getTime(), 'Carla Menezes')).toMatch(/Carla\.$/)
  })
})

describe('the routines’ agenda', () => {
  it('puts blocks at about the same time on a day side by side', () => {
    const at = new Date(2026, 10, 26, 9).getTime()
    const out = laneOut([
      { day: 3, at },
      { day: 3, at: at + 10 * 60_000 },
      { day: 3, at: at + 3 * HOUR },
      { day: 4, at }
    ])
    expect(out.map((b) => [b.day, b.lane, b.lanes])).toEqual([
      [3, 0, 2],
      [3, 1, 2],
      [3, 0, 1],
      [4, 0, 1]
    ])
  })
})

describe('the three counts under the numbers', () => {
  it('splits what the person asked from what a routine did, and counts the times the team needed them', () => {
    const ask = (id: string, at: number): Message => ({ id, conversationId: 'c1', author: { kind: 'person', id: 'ana' }, text: 'Faz isso', at })
    const routine = (id: string, at: number): Message => ({ id, conversationId: 'c1', author: { kind: 'routine', id: 'r1' }, text: 'Confere as contas', at })
    const messages = {
      c1: [ask('p1', NOW - 5 * HOUR), reply('d1', 'leo', 'done', NOW - 4 * HOUR), routine('r1', NOW - 3 * HOUR), reply('d2', 'leo', 'done', NOW - 2 * HOUR), reply('q1', 'bia', 'waiting_input', NOW - HOUR, 'Qual?', { question: 'Pra quando?' })]
    }
    const done = doneOf(messages, [{ id: 'leo' }, { id: 'bia' }], NOW - 24 * HOUR)
    expect(done.map((d) => [d.id, !!d.routine])).toEqual([
      ['d2', true],
      ['d1', false]
    ])
    const t = tallyOf(done, [approval('a1'), approval('a2', { createdAt: NOW - 40 * HOUR })], messages, dayStart(NOW), dayStart(NOW) + 24 * HOUR)
    expect(t).toEqual({ asked: 1, alone: 1, needed: 2 })
  })
})

describe('what an agent always asks first', () => {
  it('says the same as the autonomy levels, and a high risk asks at any level', () => {
    expect(rulesOf('careful').alone).toHaveLength(1)
    expect(rulesOf('normal').asks.join(' ')).toMatch(/pagar/)
    expect(rulesOf('free', true).asks).toHaveLength(2)
    expect(rulesOf('free', false).asks).toHaveLength(1)
  })

  it('follows a rule set for a kind of action over the level', () => {
    const r = rulesOf('normal', true, { send: 'auto', publish: 'off' })
    expect(r.asks.join(' ')).not.toMatch(/enviar|publicar/)
    expect(r.asks.join(' ')).toMatch(/pagar ou apagar/)
    expect(r.alone).toContain('Enviar, sem pedir')
    expect(r.never).toEqual(['Nunca: publicar'])
    expect(rulesOf('free', false, { send: 'ask' }).asks.join(' ')).toMatch(/enviar/)
  })
})

describe('plainTool', () => {
  it('names a service action in Portuguese', async () => {
    const { plainTool } = await import('../src/renderer/src/components/leve/leve-data')
    expect(plainTool('delete_task', 'pt')).toBe('Apagar a tarefa')
    expect(plainTool('mcp__gmail__sendEmail', 'pt')).toBe('Enviar o e-mail')
    expect(plainTool('GMAIL_CREATE_EMAIL_DRAFT', 'pt')).toBe('Criar o rascunho')
    expect(plainTool('GMAIL_SEND_EMAIL', 'pt')).toBe('Enviar o e-mail')
    expect(plainTool('task_delete', 'pt')).toBe('Apagar a tarefa')
    expect(plainTool('create_order', 'pt')).toBe('Criar o pedido')
    expect(plainTool('frobnicate', 'pt')).toBeUndefined()
    expect(plainTool('delete_task', 'en')).toBeUndefined()
  })

  it('has no words for what every object has', async () => {
    const { plainTool } = await import('../src/renderer/src/components/leve/leve-data')
    expect(plainTool('constructor', 'pt')).toBeUndefined()
    expect(plainTool('delete_constructor', 'pt')).toBe('Apagar')
    expect(plainTool('constructor_delete', 'pt')).toBe('Apagar')
    expect(plainTool('constructor_delete_task', 'pt')).toBe('Apagar a tarefa')
    const composio = { connectorName: 'Composio', args: { tool_slug: 'CONSTRUCTOR_SEND_EMAIL', arguments: {} } }
    expect(leveApp(approval('a', { ...composio, tool: 'COMPOSIO_EXECUTE_TOOL' }))).toBe('Google')
    const link = (kit: string): string => leveWhat(approval('b', { tool: 'COMPOSIO_MANAGE_CONNECTIONS', args: { toolkits: [kit] } }))
    expect(link('constructor')).toBe(link('unknown'))
  })
})

describe('firstLine', () => {
  it('drops ids meant for machines', async () => {
    const { firstLine } = await import('../src/renderer/src/components/leve/leve-data')
    expect(firstLine('Rotina agendada (id 1d373032-cf67-4602-99cf-35e6ea2fddd1): todo dia às 8h.')).toBe('Rotina agendada: todo dia às 8h.')
  })
})

describe('sectionsOf', () => {
  it('reads label lines as rows under their headings', async () => {
    const { sectionsOf } = await import('../src/renderer/src/components/leve/leve-data')
    const s = sectionsOf('Quem é a Helena.\n\n## Contato\n- **Telefone:** (13) 99812-4410\nMora em: Santos\n\n## Bom saber\nGosta de ir cedo, antes do calor.')
    expect(s.map((x) => x.title)).toEqual([undefined, 'Contato', 'Bom saber'])
    expect(s[1]!.blocks).toEqual([
      { kind: 'row', label: 'Telefone', value: '(13) 99812-4410' },
      { kind: 'row', label: 'Mora em', value: 'Santos' }
    ])
    expect(s[2]!.blocks).toEqual([{ kind: 'text', text: 'Gosta de ir cedo, antes do calor.' }])
  })
})
