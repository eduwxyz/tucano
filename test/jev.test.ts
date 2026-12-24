import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, EngineId, Settings } from '../src/shared/types'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine, Turn } from '../src/core/engines/types'
import { checkJevKey, routeJev } from '../src/core/jev'
import { Runner } from '../src/core/runs'
import { chimeSystem, routerSystem } from '../src/core/router'

const agent = (id: string, handle: string, role: string): Agent => ({
  id, name: handle[0]!.toUpperCase() + handle.slice(1), handle, role, color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false
})
const lia = agent('a1', 'lia', 'Engenharia')
const nina = agent('a2', 'nina', 'Conteúdo')
const theo = agent('a3', 'theo', 'Dados')
const messages = [{ id: 'm1', conversationId: 'c1', author: { kind: 'person' as const, id: 'me' }, text: 'o build quebrou', at: 1 }]

// A stand-in for TypeSafe's API: records requests, answers with the given probabilities.
function typesafe(probabilities: Record<string, number> | number) {
  const requests: { url: string; init: RequestInit }[] = []
  const f = (async (url: string, init: RequestInit) => {
    requests.push({ url, init })
    if (typeof probabilities === 'number') return new Response('{}', { status: probabilities })
    if (url.endsWith('/models')) return Response.json({ models: ['jev-latest'] })
    const choice = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0]![0]
    return Response.json({ model: 'jev-1.13', answers: { who: { type: 'choice', choice, probabilities, confidence: 0.6 } }, usage: { input_tokens: 400, output_tokens: 3 } })
  }) as unknown as typeof fetch
  return { f, requests, body: (i = 0) => JSON.parse(requests[i]!.init.body as string) as { model: string; state: string; questions: { who: { type: string; criteria: Record<string, string> } } } }
}

describe('Jev router', () => {
  it('asks a typed choice among the channel agents, with the key, and calls the one it picks', async () => {
    const api = typesafe({ lia: 0.84, nina: 0.1, __ninguem: 0.06 })
    const r = await routeJev({ key: 'ts-key', messages, agents: [lia, nina], me: 'Edu', fetch: api.f })
    expect(r).toMatchObject({ agents: [lia], reason: 'Jev, 84%' })
    expect(api.requests[0]!.url).toBe('https://api.typesafe.ai/v1/systemone')
    expect(api.requests[0]!.init.headers).toMatchObject({ Authorization: 'Bearer ts-key' })
    const body = api.body()
    expect(body.model).toBe('jev-latest')
    expect(body.questions.who.type).toBe('choice')
    expect(Object.keys(body.questions.who.criteria)).toEqual(['lia', 'nina', '__todos', '__ninguem', '__sem_responsavel'])
    expect(body.state).toContain('[Edu] o build quebrou')
  })

  it('calls a second agent only when it is close, and nobody when that wins', async () => {
    expect(await routeJev({ key: 'k', messages, agents: [lia, nina, theo], me: 'Edu', fetch: typesafe({ lia: 0.5, theo: 0.35, nina: 0.15 }).f })).toMatchObject({ agents: [lia, theo] })
    expect(await routeJev({ key: 'k', messages, agents: [lia, nina], me: 'Edu', fetch: typesafe({ lia: 0.2, nina: 0.1, __ninguem: 0.7 }).f })).toMatchObject({ kind: 'silent', agents: [], reason: 'Jev, 70%' })
  })

  it.each([0.35, 0.69999, undefined, -1, 1.01, '0.9', null])('does not accept a “no one” score of %s, even with high overall confidence', async (score) => {
    const fetch = async (): Promise<Response> => Response.json({ answers: { who: { choice: '__ninguem', probabilities: { __ninguem: score }, confidence: 0.99 } } })
    expect(await routeJev({ key: 'k', messages, agents: [lia, nina], me: 'Edu', fetch })).toMatchObject({ kind: 'inconclusive', agents: [] })
  })

  it('calls every agent when the message is for the whole group, like a greeting', async () => {
    expect(await routeJev({ key: 'k', messages, agents: [lia, nina, theo], me: 'Edu', fetch: typesafe({ lia: 0.1, nina: 0.1, theo: 0.05, __todos: 0.75 }).f })).toMatchObject({ agents: [lia, nina, theo], reason: 'Jev, 75%' })
  })

  it('says what went wrong instead of guessing', async () => {
    expect(await routeJev({ key: 'k', messages, agents: [lia], me: 'Edu', fetch: typesafe(401).f })).toMatchObject({ error: 'a chave do TypeSafe não vale mais' })
    expect(await routeJev({ key: 'k', messages, agents: [lia], me: 'Edu', fetch: typesafe({ ghost: 0.9 }).f })).toMatchObject({ kind: 'inconclusive', reason: 'o TypeSafe escolheu alguém fora do canal' })
    await expect(checkJevKey('bad', typesafe(401).f)).rejects.toThrow('O TypeSafe recusou essa chave.')
    await expect(checkJevKey('good', typesafe({}).f)).resolves.toBeUndefined()
  })
})

describe('in a channel', () => {
  const ready = { installed: true, loggedIn: true }
  let db: Db
  let routerTurns: number
  let decision: ((prompt: string) => object) | undefined
  let seen: Turn[] // the agents' turns, in the order they started
  let settings: Settings
  // The router's turn that may call someone in after a reply (chimeSystem) isn't the routing: left out.
  const engines = (): Record<EngineId, Engine> => {
    const base = fakeEngine('claude', { delayMs: 1 })
    const tracked = (engine: Engine): Engine => ({
      id: engine.id,
      async *run(t) {
        if (t.system === routerSystem()) {
          routerTurns++
          if (decision) {
            yield { type: 'done', text: JSON.stringify(decision(t.prompt)), usage: { inputTokens: 15, cacheReadTokens: 0, outputTokens: 3 } }
            return
          }
        } else if (t.system !== chimeSystem()) seen.push(t)
        yield* engine.run(t)
      }
    })
    return { claude: tracked(base), codex: tracked(fakeEngine('codex', { delayMs: 1 })), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
  }
  const runner = (f: typeof fetch, key: string | undefined): Runner =>
    new Runner({ db, engines: engines(), settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-w-')), jev: { key: async () => key, fetch: f } })
  const note = () => db.messages().find((m) => m.author.kind === 'system')!.text

  beforeEach(() => {
    db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-jev-')), 'test.db'))
    routerTurns = 0
    decision = undefined
    seen = []
    settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'jev', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
    db.saveAgent(lia)
    db.saveAgent(nina)
    db.createConversation({ id: 'c1', kind: 'channel', name: 'eng', members: ['a1', 'a2'] })
  })

  it('persists a channel default until the agent leaves through the agent editor', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ad-default-')), 'test.db')
    const saved = new Db(file)
    saved.saveAgent(lia)
    saved.createConversation({ id: 'c1', kind: 'channel', name: 'eng', members: [lia.id] })
    saved.setChannelDefaultAgent('c1', lia.id)
    saved.close()
    const reopened = new Db(file)
    expect(reopened.conversation('c1')?.defaultAgentId).toBe(lia.id)
    reopened.setAgentChannels(lia.id, [])
    reopened.setAgentChannels(lia.id, ['c1'])
    expect(reopened.conversation('c1')?.defaultAgentId).toBeUndefined()
    reopened.close()
  })

  it('routes with Jev, without a CLI turn', async () => {
    const r = runner(typesafe({ lia: 0.9, nina: 0.05, __ninguem: 0.05 }).f, 'ts-key')
    await r.send('c1', 'o build quebrou')
    await r.idle()
    expect(note()).toMatch(/^Chamei \*\*Lia\*\* · Jev, 90%, \d+,\d s$/)
    expect(routerTurns).toBe(0)
    expect(db.messages().filter((m) => m.author.kind === 'agent')).toHaveLength(1)
  })

  it('runs the agents it picks one after another, each reading what the one before answered', async () => {
    const r = runner(typesafe({ lia: 0.1, nina: 0.1, __todos: 0.8 }).f, 'ts-key')
    await r.send('c1', 'o build quebrou, e alguém avisa os clientes')
    await r.idle()
    expect(note()).toMatch(/^Chamei \*\*Lia\*\*, depois \*\*Nina\*\* · Jev/)
    expect(seen.map((t) => (t.system.includes('Você é Lia') ? 'lia' : t.system.includes('Você é Nina') ? 'nina' : '?'))).toEqual(['lia', 'nina'])
    const lia = db.messages().find((m) => m.author.kind === 'agent' && m.author.id === 'a1')!
    expect(seen[0]!.prompt).not.toContain('já respondeu a ela antes de você')
    expect(seen[1]!.prompt).toContain(lia.text.trim().slice(0, 40))
    expect(seen[1]!.prompt).toContain('Lia já respondeu a ela antes de você')
  })

  it('asks the existing router once after 35% no one, and follows the pick instead of the default', async () => {
    const api = typesafe({ __ninguem: 0.35, lia: 0.34, nina: 0.31 })
    db.setChannelDefaultAgent('c1', nina.id)
    decision = () => ({ handles: ['lia'], reason: 'build' })
    const r = runner(api.f, 'ts-key')
    await r.send('c1', 'Quem pode consertar o build?')
    await r.idle()
    expect(api.requests).toHaveLength(1)
    expect(routerTurns).toBe(1)
    expect(note()).toBe('Chamei **Lia** · build')
    expect(seen).toHaveLength(1)
    const noteId = db.messages().find((m) => m.author.kind === 'system')!.id
    expect(db.receiptsSince(0).filter((r) => r.messageId === noteId)).toMatchObject([{ agentId: 'router', inputTokens: 15, outputTokens: 3 }])
  })

  it.each(['channel', 'thread', 'new thread'])('routes each queued prompt with its own context (%s)', async (place) => {
    const api = typesafe({ __ninguem: 0.35 })
    const prompts: string[] = []
    decision = (prompt) => {
      prompts.push(prompt)
      return { handles: [], unassigned: !prompt.includes('Muito obrigado!') }
    }
    settings.repliesAtOnce = 1
    db.setChannelDefaultAgent('c1', nina.id)
    db.setThreads('c1', place === 'new thread')
    const at = Date.now() - 30_000
    const person = { conversationId: 'c1', author: { kind: 'person' as const, id: db.ownerId() } }
    const threadId = place === 'thread' ? 'root' : undefined
    const replyThread = place === 'new thread' ? 'ask' : threadId
    db.saveMessage({ ...person, id: 'root', text: 'Reunião de amanhã', at })
    db.saveMessage({ ...person, id: 'ask', threadId, text: 'Preparem os slides', at: at + 1, sendMode: 'queue' })
    db.saveMessage({ ...person, id: 'thanks', threadId: replyThread, text: 'Muito obrigado!', at: at + 2, sendMode: 'queue' })

    const r = runner(api.f, 'ts-key')
    await r.resumeQueued()
    await r.idle()

    expect(api.requests).toHaveLength(2)
    expect(prompts).toHaveLength(2)
    for (const first of [api.body(0).state, prompts[0]!]) {
      expect(first).toContain('Reunião de amanhã')
      expect(first.match(/Preparem os slides/g)).toHaveLength(1)
      expect(first).not.toContain('Muito obrigado!')
    }
    for (const second of [api.body(1).state, prompts[1]!]) expect(second).toContain('Muito obrigado!')
    const replies = db.messages().filter((m) => m.author.kind === 'agent')
    expect(replies).toMatchObject([{ author: { id: nina.id }, run: { replyTo: 'ask' } }])
    expect(replies[0]!.threadId).toBe(replyThread)
    expect(db.queuedMessages()).toHaveLength(0)
  })

  it.each(['channel', 'thread', 'new thread'])('keeps the queued requester when a team routine posts before the chosen agent answers (%s)', async (place) => {
    const api = typesafe({ __ninguem: 0.35, lia: 0.34, nina: 0.31 })
    decision = () => ({ handles: [], unassigned: true })
    db.setChannelDefaultAgent('c1', nina.id)
    db.setThreads('c1', place === 'new thread')
    const at = Date.now() - 30_000
    const by = db.ownerId()
    const threadId = place === 'thread' ? 'root' : undefined
    const replyThread = place === 'new thread' ? 'ask' : threadId
    const person = { conversationId: 'c1', author: { kind: 'person' as const, id: by } }
    db.saveMessage({ ...person, id: 'root', text: 'Reunião', at })
    db.saveMessage({ ...person, id: 'ask', threadId, text: 'Preparem os slides', at: at + 1, sendMode: 'queue' })
    // A channel routine has no named requester. It must not replace the person this reply is for.
    const prompt = 'Confira o estoque'
    db.saveRoutine({ id: 'daily', agentId: lia.id, conversationId: 'c1', name: 'Estoque', prompt, scope: 'channel', enabled: true, schedule: { days: [1], time: '09:00' }, createdAt: at })
    db.saveMessage({ id: 'check', conversationId: 'c1', threadId: replyThread, author: { kind: 'routine', id: 'daily' }, text: prompt, at: at + 2 })

    const r = runner(api.f, 'ts-key')
    await r.resumeQueued()
    await r.idle()

    expect(api.requests).toHaveLength(1)
    expect(api.body().state).not.toContain(prompt)
    expect(routerTurns).toBe(1)
    expect(seen).toHaveLength(1)
    expect(seen[0]!.prompt).toContain('Preparem os slides')
    expect(seen[0]!.prompt).not.toContain(prompt)
    const replies = db.messages().filter((m) => m.author.kind === 'agent')
    expect(replies).toMatchObject([{ author: { id: nina.id }, run: { by, replyTo: 'ask' } }])
    expect(replies[0]!.threadId).toBe(replyThread)
    expect(db.queuedMessages()).toHaveLength(0)
  })

  it.each(['sender left', 'lost channel', 'lost agent', 'archived channel', 'empty channel', 'team joined'])('retires an ineligible prompt on restart (%s)', async (change) => {
    const api = typesafe({ __sem_responsavel: 1 })
    const r = runner(api.f, 'ts-key')
    db.addPerson({ id: 'ana', role: 'member', name: 'Ana', about: '' })
    const author = { kind: 'person' as const, id: 'ana' }
    const text = change === 'team joined' ? 'Preparem os slides' : '@nina prepare os slides'
    db.saveMessage({ id: 'ask', conversationId: 'c1', author, text, at: Date.now(), sendMode: 'queue' })
    if (change === 'sender left') db.removePerson('ana')
    if (change === 'lost channel') db.setPersonAccess('ana', { mode: 'picked', channels: [], agents: [nina.id], sectors: [] })
    if (change === 'lost agent') db.setPersonAccess('ana', { mode: 'picked', channels: ['c1'], agents: [lia.id], sectors: [] })
    if (change === 'archived channel') db.setArchived('c1', true)
    if (change === 'empty channel') db.setMembers('c1', [])

    await r.resumeQueued()
    await r.idle()

    expect(db.queuedMessages()).toHaveLength(0)
    expect(db.messages()).toMatchObject([{ id: 'ask', text }])
    expect(api.requests).toHaveLength(0)
    expect(routerTurns).toBe(0)
    expect(seen).toHaveLength(0)
  })

  it('keeps a paused or temporarily unavailable prompt for a later restart', async () => {
    const r = runner(typesafe({ __sem_responsavel: 1 }).f, 'ts-key')
    const author = { kind: 'person' as const, id: db.ownerId() }
    db.saveMessage({ id: 'ask', conversationId: 'c1', author, text: '@nina prepare os slides', at: Date.now(), sendMode: 'queue' })
    r.setPaused(true)
    await r.resumeQueued()
    expect(db.queuedMessages()).toHaveLength(1)
    db.setSpecialty(nina.id, { area: 'Design', topics: [], sources: [], state: 'studying', startedAt: Date.now() })
    r.setPaused(false)
    await r.resumeQueued()
    await r.idle()
    expect(db.queuedMessages()).toHaveLength(1)
    expect(seen).toHaveLength(0)

    db.setSpecialty(nina.id, undefined)
    await r.resumeQueued()
    await r.idle()
    expect(db.queuedMessages()).toHaveLength(0)
    expect(db.messages().filter((m) => m.author.kind === 'agent')).toMatchObject([{ author: { id: nina.id }, run: { replyTo: 'ask' } }])
  })

  it('allows a confident thank-you to stay unanswered and keeps @ direct, even with a default', async () => {
    const api = typesafe({ __ninguem: 0.7, lia: 0.3 })
    db.setChannelDefaultAgent('c1', nina.id)
    const r = runner(api.f, 'ts-key')
    await r.send('c1', 'Valeu!')
    await r.idle()
    expect(note()).toContain('Ninguém precisa responder')
    expect(seen).toHaveLength(0)
    await r.send('c1', '@lia, confira o build')
    await r.idle()
    expect(api.requests).toHaveLength(1)
    expect(routerTurns).toBe(0)
    expect(seen).toHaveLength(1)
    expect(seen[0]!.system).toContain('Você é Lia')
  })

  it('keeps an explicit no-reply verdict from the fallback and does not call the default', async () => {
    db.setChannelDefaultAgent('c1', nina.id)
    decision = () => ({ handles: [], unassigned: false, reason: 'agradecimento' })
    const r = runner(typesafe({ __ninguem: 0.35 }).f, 'ts-key')
    await r.send('c1', 'Obrigado!')
    await r.idle()
    expect(note()).toBe('Ninguém precisa responder · agradecimento')
    expect(routerTurns).toBe(1)
    expect(seen).toHaveLength(0)
  })

  it.each([{ handles: [], unassigned: true }, { handles: ['ghost'] }])('uses the channel default once for an unassigned request without punctuation (%j)', async (reply) => {
    db.setChannelDefaultAgent('c1', nina.id)
    db.setThreads('c1', true)
    decision = () => reply
    const r = runner(typesafe({ __ninguem: 0.35 }).f, 'ts-key')
    await r.send('c1', 'Organizem a apresentação de amanhã', [], undefined, undefined, { id: 'ask' })
    await r.idle()
    expect(routerTurns).toBe(1)
    expect(note()).toBe('Chamei **Nina** · agente padrão do canal')
    expect(seen).toHaveLength(1)
    expect(db.messages().find((m) => m.author.kind === 'agent')).toMatchObject({ author: { id: nina.id }, threadId: 'ask', run: { replyTo: 'ask' } })
  })

  it('lets Jev identify an unassigned request itself, without a second model call', async () => {
    db.setChannelDefaultAgent('c1', nina.id)
    const r = runner(typesafe({ __sem_responsavel: 0.9 }).f, 'ts-key')
    await r.send('c1', 'Preparem a pauta')
    await r.idle()
    expect(routerTurns).toBe(0)
    expect(note()).toBe('Chamei **Nina** · agente padrão do canal')
    expect(seen).toHaveLength(1)
  })

  it('uses the same default flow when a reserve model decides', async () => {
    settings.engines.claude = { installed: true, loggedIn: false }
    db.saveAgent({ ...nina, modelId: 'gpt-5.6-luna' })
    db.setChannelDefaultAgent('c1', nina.id)
    decision = () => ({ handles: [], unassigned: true })
    const r = runner(typesafe({ __ninguem: 0.35 }).f, 'ts-key')
    await r.send('c1', 'Organizem a apresentação')
    await r.idle()
    expect(routerTurns).toBe(1)
    expect(seen).toHaveLength(1)
    expect(note()).toBe('Chamei **Nina** · agente padrão do canal')
  })

  it('shows how to ask directly if there is no default, without echoing an invalid handle or reason', async () => {
    decision = () => ({ handles: ['ghost'], reason: 'Pode ser o agente secreto' })
    const r = runner(typesafe({ ghost: 0.92 }).f, 'ts-key')
    await r.send('c1', 'Preparem a pauta')
    await r.idle()
    expect(routerTurns).toBe(1)
    expect(note()).toMatch(/Não consegui atribuir.*@/)
    expect(note()).not.toMatch(/ghost|secreto|Ninguém precisa/)
    expect(seen).toHaveLength(0)
  })

  it.each(['missing', 'removed', 'archived', 'studying', 'agent opted out', 'channel opted out', 'signed out', 'login removed', 'at limit', 'personal assistant'])('never dispatches an unavailable default (%s)', async (why) => {
    db.saveAgent(theo)
    db.setMembers('c1', [lia.id, nina.id, theo.id])
    db.setChannelDefaultAgent('c1', why === 'missing' ? 'gone' : nina.id)
    if (why === 'removed') db.setMembers('c1', [lia.id, theo.id])
    if (why === 'archived') db.saveAgent({ ...nina, archived: true })
    if (why === 'studying') db.setSpecialty(nina.id, { area: 'Design', topics: [], sources: [], state: 'studying', startedAt: Date.now() })
    if (why === 'agent opted out') db.saveAgent({ ...nina, proactive: false })
    if (why === 'channel opted out') db.setProactive('c1', false)
    if (why === 'signed out') {
      db.saveAgent({ ...nina, modelId: 'gpt-5.6-luna' })
      settings.engines.codex = { installed: true, loggedIn: false }
    }
    if (why === 'login removed') db.saveAgent({ ...nina, accountId: 'removed' })
    if (why === 'at limit') db.addReceipt({ messageId: 'old', agentId: nina.id, engine: 'claude', model: 'sonnet', inputTokens: nina.limit, cacheReadTokens: 0, outputTokens: 0, ms: 1, at: Date.now() })
    if (why === 'personal assistant') db.saveAgent({ ...nina, kind: 'tuca' })
    decision = () => ({ handles: [], unassigned: true })
    const r = runner(typesafe({ __ninguem: 0.35 }).f, 'ts-key')
    await r.send('c1', 'Preparem a pauta')
    await r.idle()
    expect(note()).toMatch(/Não consegui atribuir.*@/)
    expect(note()).not.toContain(nina.name)
    expect(seen).toHaveLength(0)
    expect(db.messages().some((m) => m.author.kind === 'agent')).toBe(false)
  })

  it.each(['edited', 'deleted'])('does not retry an obsolete prompt after a weak no-reply decision (%s)', async (change) => {
    db.setChannelDefaultAgent('c1', nina.id)
    decision = () => ({ handles: [], unassigned: true })
    const r = runner(async () => {
      if (change === 'edited') db.editMessage('ask', '@lia cuide disso', Date.now())
      else db.deleteMessages(['ask'])
      return Response.json({ answers: { who: { choice: '__ninguem', probabilities: { __ninguem: 0.35 } } } })
    }, 'ts-key')
    await r.send('c1', 'Preparem a pauta', [], undefined, db.ownerId(), { id: 'ask' })
    await r.idle()
    expect(routerTurns).toBe(0)
    expect(seen).toHaveLength(0)
    expect(note()).toBe('Ninguém precisa responder')
  })

  it('drops a queued default when the prompt is edited before the agent starts', async () => {
    db.setChannelDefaultAgent('c1', nina.id)
    const r = runner(typesafe({ __ninguem: 0.35 }).f, 'ts-key')
    decision = () => {
      r.setPaused(true)
      return { handles: [], unassigned: true }
    }
    await r.send('c1', 'Preparem a pauta', [], undefined, db.ownerId(), { id: 'ask' })
    await vi.waitFor(() => expect(note()).toContain('Chamei **Nina**'))
    db.editMessage('ask', '@lia cuide disso', Date.now())
    r.setPaused(false)
    await r.idle()
    expect(seen).toHaveLength(0)
    expect(db.messages().some((m) => m.author.kind === 'agent')).toBe(false)
  })

  it('does not expose the channel to a second router if someone joins while Jev decides', async () => {
    db.setChannelDefaultAgent('c1', nina.id)
    const f: typeof fetch = async () => {
      db.addPerson({ id: 'ana', role: 'member', name: 'Ana', about: '' })
      return Response.json({ answers: { who: { choice: '__ninguem' } } })
    }
    const r = runner(f, 'ts-key')
    await r.send('c1', 'Preparem a pauta')
    await r.idle()
    expect(routerTurns).toBe(0)
    expect(seen).toHaveLength(0)
    expect(note()).toMatch(/Não consegui atribuir.*@/)
  })

  it('checks the sender again after the router picks, without disclosing a revoked default', async () => {
    // Exercise the access rule independently of the stronger team's mentions-only rule.
    db.addPerson({ id: 'ana', role: 'member', name: 'Ana', about: '' })
    vi.spyOn(db, 'severalPeople').mockReturnValue(false)
    db.setChannelDefaultAgent('c1', nina.id)
    decision = () => {
      db.setPersonAccess('ana', { mode: 'picked', channels: ['c1'], agents: [lia.id], sectors: [] })
      return { handles: [], unassigned: true }
    }
    const r = runner(typesafe({ __ninguem: 0.35 }).f, 'ts-key')
    await r.send('c1', 'Preparem a pauta', [], undefined, 'ana')
    await r.idle()
    expect(routerTurns).toBe(1)
    expect(note()).toMatch(/Não consegui atribuir.*@/)
    expect(note()).not.toContain(nina.name)
    expect(seen).toHaveLength(0)
  })

  it.each(['different default', 'archived', 'team joined'])('rechecks the chosen default when its queued turn starts (%s)', async (change) => {
    db.setChannelDefaultAgent('c1', nina.id)
    const r = runner(typesafe({ __ninguem: 0.35 }).f, 'ts-key')
    decision = () => {
      r.setPaused(true)
      return { handles: [], unassigned: true }
    }
    await r.send('c1', 'Preparem a pauta')
    await vi.waitFor(() => expect(note()).toContain('Chamei **Nina**'))
    if (change === 'different default') db.setChannelDefaultAgent('c1', lia.id)
    if (change === 'archived') db.saveAgent({ ...nina, archived: true })
    if (change === 'team joined') db.addPerson({ id: 'ana', role: 'member', name: 'Ana', about: '' })
    r.setPaused(false)
    await r.idle()
    expect(note()).toMatch(/Não consegui atribuir.*@/)
    expect(seen).toHaveLength(0)
    expect(db.messages().some((m) => m.author.kind === 'agent')).toBe(false)
    expect(db.queuedMessages()).toHaveLength(0)
  })

  // How the pick was made goes to the log: the channel reads only who answers and why.
  it('falls back to Haiku when Jev fails or has no key, and says so in the log only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = runner(typesafe(429).f, 'ts-key')
    await r.send('c1', 'o build quebrou')
    await r.idle()
    expect(note()).toMatch(/^Chamei /)
    expect(note()).not.toMatch(/Jev|Haiku/)
    expect(warn.mock.calls.flat().join(' ')).toContain('[router] Jev failed')
    expect(routerTurns).toBe(1)

    db = new Db(join(mkdtempSync(join(tmpdir(), 'ad-jev-')), 'test.db'))
    db.saveAgent(lia)
    db.saveAgent(nina)
    db.createConversation({ id: 'c1', kind: 'channel', name: 'eng', members: ['a1', 'a2'] })
    const r2 = runner(typesafe({ lia: 1 }).f, undefined)
    await r2.send('c1', 'o build quebrou')
    await r2.idle()
    expect(note()).not.toContain('falta a chave do TypeSafe')
    expect(warn.mock.calls.flat().join(' ')).toContain('falta a chave do TypeSafe')
    warn.mockRestore()
  })
})
