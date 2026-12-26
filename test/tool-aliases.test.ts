// The agents' tools and their arguments are in English. What was said under the Portuguese names
// they had before still arrives: a skill or a memory that names one, an approval or an "always
// allow" saved before. It runs, and reads, as today's call.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, describe, expect, it } from 'vitest'
import { APP_TOOL_NAMES, appTools } from '../src/core/apps'
import { BROWSER_TOOL_NAMES, browserTools } from '../src/core/browser'
import { READ_THREAD, SEARCH_THREADS } from '../src/core/context'
import { Db } from '../src/core/db'
import { DELEGATION_TOOLS } from '../src/core/delegations'
import { DOCS_TOOLS } from '../src/core/docs-tools'
import { Gateway, textResult, type ToolDef } from '../src/core/gateway'
import { READ_GUIDE } from '../src/core/guide'
import { REMEMBER, SEARCH_MEMORIES } from '../src/core/memory'
import { DELIVER_RESULT } from '../src/core/result-card'
import { CANCEL_ROUTINE, SCHEDULE_ROUTINE } from '../src/core/routines'
import { READ_ATTACHMENT, VIEW_IMAGE } from '../src/core/runs'
import { PROPOSE_SKILL, READ_SKILL } from '../src/core/skills'
import { PROPOSE_AGENT, PROPOSE_TEAM } from '../src/core/tuca'
import { DO_IT_MYSELF } from '../src/core/tuca-leave'
import { READ_WEB_PAGE, SEARCH_WEB } from '../src/core/web-tools'
import { PROPOSAL_TOOLS, PROPOSE_FEEDBACK, READ_TOOLS, TUCA_PROPOSAL_TOOLS, WORKSPACE_STATE } from '../src/core/tuca-help'
import { WIKI_TOOLS } from '../src/core/wiki'
import { TOOL_RENAMES, toolKey, toolName, upgradeCall } from '../src/shared/tool-aliases'
import { ACCESS_REQUEST, CONNECT_ACCOUNT, CONTINUE_IN_DM, REQUEST_ACCOUNT } from '../src/shared/types'
import { REQUEST_KEY } from '../src/shared/vault'

describe('a call under an old name', () => {
  it('runs as today’s tool, with today’s arguments, however deep', () => {
    expect(upgradeCall('navegador_clicar', { alvo: 'Publicar', motivo: 'O Edu pediu.' })).toEqual({ name: 'browser_click', args: { target: 'Publicar', reason: 'O Edu pediu.' } })
    expect(upgradeCall('entregar_resultado', { titulo: 'Consulta marcada', linhas: [{ rotulo: 'Quando', valor: 'Quinta' }], acoes: ['Avisar'] })).toEqual({
      name: 'deliver_result',
      args: { title: 'Consulta marcada', rows: [{ label: 'Quando', value: 'Quinta' }], actions: ['Avisar'] }
    })
    expect(upgradeCall('propor_time', { agentes: [{ nome: 'Rafa', conectores: [{ conector: 'Linear', nivel: 'escrita' }] }], canal: { nome: 'suporte', tema: 'Clientes' } })).toEqual({
      name: 'propose_team',
      args: { agents: [{ name: 'Rafa', connectors: [{ connector: 'Linear', level: 'write' }] }], channel: { name: 'suporte', topic: 'Clientes' } }
    })
  })

  it('has its fixed values in English too', () => {
    expect(upgradeCall('navegador_rolar', { direcao: 'cima' }).args).toEqual({ direction: 'up' })
    expect(upgradeCall('lembrar', { texto: 'x', sobre: 'usuario' }).args).toEqual({ text: 'x', about: 'user' })
    expect(upgradeCall('propor_ajuste', { agente: 'lia', computador: 'nenhum' }).args).toEqual({ agent: 'lia', computer: 'none' })
    expect(upgradeCall('propor_rotinas', { acao: 'desligar', rotinas: ['r1'] }).args).toEqual({ action: 'disable', routines: ['r1'] })
    expect(upgradeCall('agendar_rotina', { nome: 'x', pedido: 'y', dias: ['seg', 'qua'], horario: '09:00' }).args).toEqual({ name: 'x', request: 'y', days: ['mon', 'wed'], time: '09:00' })
    expect(upgradeCall('app_clicar', { app: 'Notas', alvo: 'Apagar', onde: 'menu de contexto' }).args).toEqual({ app: 'Notas', target: 'Apagar', where: 'context_menu' })
  })

  it('keeps today’s word when a call has both', () => {
    expect(upgradeCall('lembrar', { texto: 'old', text: 'new' }).args).toEqual({ text: 'new' })
  })

  it('leaves a call under today’s name alone, even with a word that looks Portuguese', () => {
    const args = { name: 'x', data: '2026-11-17', nome: 'kept' }
    expect(upgradeCall('schedule_routine', args)).toEqual({ name: 'schedule_routine', args })
    expect(upgradeCall('list_issues', { para: 'a' })).toEqual({ name: 'list_issues', args: { para: 'a' } })
  })

  it('names an "always allow" by today’s tool, and anything else as it is', () => {
    expect(toolKey('navegador:navegador_clicar')).toBe('navegador:browser_click')
    expect(toolKey('apps:app_clicar')).toBe('apps:app_click')
    expect(toolKey('c1:create_issue')).toBe('c1:create_issue')
    expect(toolName('pedir')).toBe('delegate')
    expect(toolName('bash')).toBe('bash')
  })
})

describe('the old names', () => {
  // Every tool there is, by the name it is offered under today.
  const today = new Set<string>([
    ...BROWSER_TOOL_NAMES,
    ...APP_TOOL_NAMES,
    ...browserTools().map((t) => t.name),
    ...appTools({ apps: [{ app: 'Notas', level: 'read_write' }] } as never).map((t) => t.name),
    ...DOCS_TOOLS.map((t) => t.name),
    ...DELEGATION_TOOLS.map((t) => t.name),
    ...WIKI_TOOLS.map((t) => t.name),
    ...PROPOSAL_TOOLS().map((t) => t.name),
    ...READ_TOOLS().map((t) => t.name),
    ...TUCA_PROPOSAL_TOOLS().map((t) => t.name),
    ...[SEARCH_THREADS, READ_THREAD, READ_GUIDE, SEARCH_MEMORIES, REMEMBER, DELIVER_RESULT, SCHEDULE_ROUTINE, CANCEL_ROUTINE, VIEW_IMAGE, READ_ATTACHMENT, READ_SKILL, PROPOSE_SKILL, PROPOSE_AGENT, PROPOSE_TEAM, DO_IT_MYSELF, SEARCH_WEB, READ_WEB_PAGE, WORKSPACE_STATE, PROPOSE_FEEDBACK].map((t) => t.name),
    ACCESS_REQUEST,
    REQUEST_KEY,
    REQUEST_ACCOUNT,
    CONNECT_ACCOUNT,
    CONTINUE_IN_DM,
    'open_pr'
  ])

  it('each lead to a tool there is, and none is still offered', () => {
    for (const [old, now] of Object.entries(TOOL_RENAMES)) {
      expect(today.has(now), `${old} → ${now}`).toBe(true)
      expect(today.has(old), old).toBe(false)
    }
  })
})

describe('the gateway', () => {
  let gateway: Gateway | undefined
  afterEach(() => gateway?.stop())

  it('runs a tool asked for by its old name as today’s, and still refuses one not offered', async () => {
    gateway = new Gateway()
    await gateway.start()
    const calls: [string, Record<string, unknown>][] = []
    const tool = (name: string): ToolDef => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })
    const s = gateway.open({ tools: [tool('browser_open'), tool('remember')], call: async (name, args) => (calls.push([name, args]), textResult(`ran ${name}`)) })
    const client = new Client({ name: 'test', version: '0.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(s.url)))
    expect(await client.callTool({ name: 'lembrar', arguments: { texto: 'x', sobre: 'agente' } })).toMatchObject({ content: [{ text: 'ran remember' }] })
    expect(await client.callTool({ name: 'navegador_clicar', arguments: { alvo: 'x' } })).toMatchObject({ isError: true })
    expect(calls).toEqual([['remember', { text: 'x', about: 'agent' }]])
    await client.close()
  })
})

describe('what was saved before', () => {
  it('leaves a tool named as something every object has as it is', () => {
    expect(upgradeCall('constructor', { a: 1 })).toEqual({ name: 'constructor', args: { a: 1 } })
    expect(upgradeCall('lembrar', { constructor: 'x', sobre: 'toString' })).toEqual({ name: 'remember', args: { constructor: 'x', about: 'toString' } })
    const proto = upgradeCall('lembrar', JSON.parse('{"__proto__":{"polluted":true},"constructor":"y"}') as Record<string, unknown>)
    expect(Object.hasOwn(proto.args, '__proto__')).toBe(true)
    expect(proto.args['__proto__']).toEqual({ polluted: true })
    expect(proto.args['constructor']).toBe('y')
    expect((proto.args as { polluted?: unknown }).polluted).toBeUndefined()
    const db = new Db(':memory:')
    const now = Date.now()
    db.createApproval({ id: 'a1', hash: 'h', agentId: 'lia', conversationId: 'dm', messageId: 'm1', connectorId: 'c1', connectorName: 'Tasks', tool: 'constructor', args: {}, why: '', highRisk: false, state: 'pending', createdAt: now, expiresAt: now + 60_000 })
    expect(db.approval('a1')?.tool).toBe('constructor')
    db.close()
  })

  it('reads an approval and an "always allow" under today’s names', () => {
    const db = new Db(':memory:')
    const now = Date.now()
    db.createApproval({ id: 'a1', hash: 'h', agentId: 'lia', conversationId: 'dm', messageId: 'm1', connectorId: 'navegador', connectorName: 'Navegador', tool: 'navegador_clicar', args: { url: 'https://x.example', alvo: 'Publicar' }, why: '', highRisk: false, state: 'pending', createdAt: now, expiresAt: now + 60_000 })
    db.createApproval({ id: 'a2', hash: 'h2', agentId: 'lia', conversationId: 'dm', messageId: 'm2', connectorId: 'c1', connectorName: 'Linear', tool: 'pedir_acesso', args: { nivel: 'read_write' }, why: '', highRisk: false, state: 'pending', createdAt: now, expiresAt: now + 60_000 })
    expect(db.approval('a1')).toMatchObject({ tool: 'browser_click', args: { url: 'https://x.example', target: 'Publicar' } })
    expect(db.approval('a2')).toMatchObject({ tool: ACCESS_REQUEST, args: { level: 'read_write' } })
    db.close()
  })
})
