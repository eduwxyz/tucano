// What an agent hands over as a person reads it: a result card at the end of the work (deliver_result),
// and on an approval, what it checked and where it got that from.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Agent, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { approvalContext, parseResult, withoutContext } from '../src/core/result-card'
import { Runner } from '../src/core/runs'

const ready = { installed: true, loggedIn: true }
const base = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' } as unknown as Settings
const lia: Agent = { id: 'lia-0001', name: 'Lia', handle: 'lia', role: '', color: 'rose', instructions: '', modelId: 'opus', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false }
const others = { codex: fakeEngine('codex'), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }

const consulta = {
  title: '  Consulta   marcada ',
  badge: 'já está na sua agenda',
  rows: [
    { label: 'Quando', value: 'quinta, 3/12, às 14h' },
    { label: 'Onde', value: '' },
    { label: 'Com quem', value: 'Dr. Paulo Mendes' }
  ],
  actions: ['Avisar minha mãe no WhatsApp', 'Trocar o horário', 'Avisar minha mãe no WhatsApp', 'Cancelar', 'Mais uma']
}

describe('what deliver_result takes', () => {
  it('keeps the title, the badge, the lines with a value, and three actions at most, none twice', () => {
    expect(parseResult(consulta)).toEqual({
      title: 'Consulta marcada',
      badge: 'já está na sua agenda',
      rows: [
        { label: 'Quando', value: 'quinta, 3/12, às 14h' },
        { label: 'Com quem', value: 'Dr. Paulo Mendes' }
      ],
      actions: ['Avisar minha mãe no WhatsApp', 'Trocar o horário', 'Cancelar']
    })
  })

  it('refuses a card with no title or no line', () => {
    expect(parseResult({ rows: [{ label: 'a', value: 'b' }] })).toMatchObject({ error: expect.any(String) })
    expect(parseResult({ title: 'Pronto', rows: [] })).toMatchObject({ error: expect.any(String) })
    expect(parseResult({ title: 'Pronto', rows: [{ label: 'a' }] })).toMatchObject({ error: expect.any(String) })
  })
})

describe('what an approval keeps beyond the call', () => {
  it('a note and named sources; a link only when it is a page or could be a document', () => {
    expect(approvalContext({ _checked: '  Veio 12% acima. ', _sources: ['E-mail da Enel', { name: 'A conta', link: 'abc123def' }, { name: 'Site', link: 'javascript:alert(1)' }, { link: 'https://x.com' }] })).toEqual({
      checked: 'Veio 12% acima.',
      sources: [{ name: 'E-mail da Enel' }, { name: 'A conta', link: 'abc123def' }, { name: 'Site' }]
    })
    expect(approvalContext({})).toEqual({})
  })

  it('the call itself goes without them', () => {
    expect(withoutContext({ id: 2, _reason: 'x', _checked: 'y', _sources: [] }, '_reason')).toEqual({ id: 2 })
  })

  it('the database keeps them', () => {
    const db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-result-')), 'test.db'))
    db.createApproval({ id: 'ap1', hash: 'h', agentId: 'a', conversationId: 'c', messageId: 'm', connectorId: 'x', connectorName: 'X', tool: 't', args: {}, why: '', highRisk: false, state: 'pending', createdAt: 1, expiresAt: 2, checked: 'conferi', sources: [{ name: 'A', link: 'https://a.com/' }] })
    db.createApproval({ id: 'ap2', hash: 'h2', agentId: 'a', conversationId: 'c', messageId: 'm', connectorId: 'x', connectorName: 'X', tool: 't', args: {}, why: '', highRisk: false, state: 'pending', createdAt: 1, expiresAt: 2 })
    expect(db.approval('ap1')).toMatchObject({ checked: 'conferi', sources: [{ name: 'A', link: 'https://a.com/' }] })
    expect(db.approval('ap2')).not.toHaveProperty('checked')
    expect(db.approval('ap2')).not.toHaveProperty('sources')
  })
})

describe('the card on a reply', () => {
  let db: Db
  let gateway: Gateway
  let results: unknown[]
  const scripted = (args: Record<string, unknown>): Engine => ({
    id: 'claude',
    async *run(turn) {
      results.push(await callTool(turn.mcpUrl!, 'deliver_result', args))
      yield { type: 'done', text: 'Marquei a consulta.', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  })
  beforeEach(async () => {
    db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-result-')), 'test.db'))
    db.saveAgent(lia)
    db.createConversation({ id: 'd1', kind: 'dm', name: 'lia-0001', members: ['lia-0001'] })
    results = []
    gateway = new Gateway()
    await gateway.start()
  })
  afterEach(async () => {
    await gateway.stop()
  })
  const run = async (args: Record<string, unknown>, viewMode?: 'leve' | 'completo'): Promise<void> => {
    const r = new Runner({ db, engines: { claude: scripted(args), ...others }, settings: async () => ({ ...base, ...(viewMode ? { viewMode } : {}) }), emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'w-')), gateway })
    await r.send('d1', 'marca a consulta da minha mãe')
    await r.idle()
  }
  const reply = () => db.messages().find((m) => m.author.kind === 'agent')

  it('goes on the reply that ended, with a step saying so', async () => {
    await run(consulta)
    expect(reply()?.run).toMatchObject({ status: 'done', result: { title: 'Consulta marcada', actions: ['Avisar minha mãe no WhatsApp', 'Trocar o horário', 'Cancelar'] } })
    expect(reply()?.run?.steps.map((s) => s.label)).toContain('Entregou o resultado')
  })

  it('ends the reply in one sentence in Leve, and as usual in Completo', async () => {
    await run(consulta, 'leve')
    expect(JSON.stringify(results[0])).toContain('Encerre agora com no máximo uma frase')
    results = []
    await run(consulta)
    expect(JSON.stringify(results[0])).toContain('Termine a resposta como faria normalmente')
  })

  it('a card it can not read is an error the agent sees, and nothing goes on the reply', async () => {
    await run({ title: 'Pronto' })
    expect(results[0]).toMatchObject({ isError: true })
    expect(reply()?.run?.result).toBeUndefined()
  })
})
