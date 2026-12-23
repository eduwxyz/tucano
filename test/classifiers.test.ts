import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { authHeaderOf, classifierFor, classifierJobsOf, classifierList, cleanClassifiers, cleanKeySource, gatewayUrl, JEV_CLASSIFIER, jobNotice, PROVIDERS, type ClassifierConfig } from '../src/shared/classifiers'
import { setLang } from '../src/shared/lang'
import type { Settings } from '../src/shared/types'
import { ask, checkClassifierKey, ClassifierTokenCache, expandTokenPath, readTokenFile, runTokenCommand } from '../src/core/classifiers'
import { jevBox, routeJev } from '../src/core/jev'

const luna: ClassifierConfig = { id: 'luna', name: 'Luna', provider: 'openai', model: 'gpt-6-luna' }
const gemini: ClassifierConfig = { id: 'gem', name: 'Gemini', provider: 'gemini', model: 'gemini-decision-1' }
const router: ClassifierConfig = { id: 'or', name: 'Jev (OpenRouter)', provider: 'openrouter', model: 'typesafe/jev-1.13' }

const settingsWith = (p: Partial<Settings>): Settings => ({
  workspaceName: 'Apo',
  context: '',
  engines: {} as never,
  routerModel: 'haiku',
  memoryModel: 'haiku',
  memoryLearning: 'approve',
  defaultLimit: 1000,
  approvalTtlHours: 24,
  theme: 'system',
  language: 'pt',
  ...p
})

// A stand-in for a provider: records every request and answers with what the test hands it.
function provider(answer: unknown) {
  const requests: { url: string; init: RequestInit }[] = []
  const f = (async (url: string, init: RequestInit) => {
    requests.push({ url, init })
    return Response.json(answer)
  }) as unknown as typeof fetch
  return { f, requests, body: (i = 0) => JSON.parse(requests[i]!.init.body as string) as Record<string, unknown>, headers: (i = 0) => requests[i]!.init.headers as Record<string, string> }
}

const choiceQuestion = { name: 'who', type: 'choice' as const, instructions: 'Who replies?', criteria: { lia: 'Engineering', nina: 'Content' } }

describe('the classifiers a workspace has', () => {
  it('an install from before the section keeps the one Jev it was using', () => {
    expect(classifierList(settingsWith({}))).toEqual([])
    expect(classifierList(settingsWith({ routerModel: 'jev' }))).toEqual([JEV_CLASSIFIER])
    expect(classifierFor(settingsWith({ routerModel: 'jev' }), 'routing')).toEqual(JEV_CLASSIFIER)
    expect(classifierFor(settingsWith({ routerModel: 'jev' }), 'browser')).toBeUndefined()
    expect(classifierFor(settingsWith({ browserJev: true }), 'browser')).toEqual(JEV_CLASSIFIER)
    expect(classifierJobsOf(settingsWith({ routerModel: 'jev' }))).toEqual({ routing: 'jev' })
  })

  it('a saved list and its jobs are what counts, and a job left out is off', () => {
    const s = settingsWith({ classifiers: [luna, gemini], classifierJobs: { routing: 'luna' } })
    expect(classifierList(s)).toEqual([luna, gemini])
    expect(classifierFor(s, 'routing')).toEqual(luna)
    expect(classifierFor(s, 'browser')).toBeUndefined()
  })

  it('a row deleted from the list leaves no job pointing at it', () => {
    const s = settingsWith({ classifiers: [luna], routerModel: 'jev' })
    expect(classifierFor(s, 'routing')).toBeUndefined()
  })
})

describe('the four providers, one question shape', () => {
  it('OpenAI: /v1/decisions with an array of questions, choices as value/description', async () => {
    const api = provider({ model: 'gpt-6-luna', answers: [{ type: 'choice', name: 'who', choice: 'lia', confidence: 0.9, probabilities: [{ value: 'lia', probability: 0.9 }, { value: 'nina', probability: 0.1 }] }] })
    const r = await ask({ target: luna, key: 'sk-o', state: 'o build quebrou', questions: [choiceQuestion], timeoutMs: 1000, fetch: api.f })
    expect('error' in r).toBe(false)
    expect(r).toMatchObject({ who: { choice: 'lia', probabilities: { lia: 0.9, nina: 0.1 } } })
    expect(api.requests[0]!.url).toBe('https://api.openai.com/v1/decisions')
    expect(api.headers()).toMatchObject({ Authorization: 'Bearer sk-o' })
    const body = api.body()
    expect(body['model']).toBe('gpt-6-luna')
    expect(body['input']).toBe('o build quebrou')
    expect(body['questions']).toEqual([{ type: 'choice', name: 'who', instructions: 'Who replies?', choices: [{ value: 'lia', description: 'Engineering' }, { value: 'nina', description: 'Content' }] }])
  })

  it('OpenAI: a yes/no goes in as a predicate, with what yes and no mean in the question itself', async () => {
    const api = provider({ answers: [{ type: 'predicate', name: 'q', probability: 0.82 }] })
    const r = await ask({
      target: luna,
      key: 'k',
      state: { a: 1 },
      questions: [{ name: 'q', type: 'yesno', instructions: 'Is it broken?', criteria: { true_description: 'it fails', false_description: 'it works' } }],
      timeoutMs: 1000,
      fetch: api.f
    })
    expect(r).toMatchObject({ q: { probability: 0.82 } })
    const q = (api.body()['questions'] as { type: string; instructions: string }[])[0]!
    expect(q.type).toBe('predicate')
    expect(q.instructions).toContain('it fails')
    expect(q.instructions).toContain('it works')
    // An object state goes in as JSON text: this endpoint takes a string or a list of messages.
    expect(typeof api.body()['input']).toBe('string')
  })

  it('OpenAI: a score goes in as ordered levels', async () => {
    const api = provider({ answers: [{ type: 'score', name: 'sev', score: 1.4, probabilities: [{ value: 1, label: 'broken', probability: 0.6 }] }] })
    const r = await ask({ target: luna, key: 'k', state: 'x', questions: [{ name: 'sev', type: 'score', instructions: 'How bad?', criteria: ['cosmetic', 'broken'] }], timeoutMs: 1000, fetch: api.f })
    expect(r).toMatchObject({ sev: { score: 1.4 } })
    expect((api.body()['questions'] as { levels: { label: string }[] }[])[0]!.levels).toEqual([{ label: 'cosmetic' }, { label: 'broken' }])
  })

  it('Google: /v1beta/decisions with the key in x-goog-api-key and questions keyed by id', async () => {
    const api = provider({ answers: { who: { type: 'choice', choice: 'nina', probabilities: { lia: 0.2, nina: 0.8 }, confidence: 0.8 } } })
    const r = await ask({ target: gemini, key: 'g-key', state: 'quem escreve o post?', questions: [choiceQuestion], timeoutMs: 1000, fetch: api.f })
    expect(r).toMatchObject({ who: { choice: 'nina' } })
    expect(api.requests[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/decisions')
    expect(api.headers()).toMatchObject({ 'x-goog-api-key': 'g-key' })
    expect(api.body()).toMatchObject({ model: 'gemini-decision-1', input: 'quem escreve o post?', questions: { who: { type: 'choice', instructions: 'Who replies?', criteria: { lia: 'Engineering', nina: 'Content' } } } })
  })

  it('OpenRouter: Jev on the same body as TypeSafe, on the OpenRouter base URL', async () => {
    const api = provider({ answers: { who: { type: 'choice', choice: 'lia', probabilities: { lia: 0.7 } } } })
    const r = await ask({ target: router, key: 'or-key', state: 'o build quebrou', questions: [choiceQuestion], timeoutMs: 1000, fetch: api.f })
    expect(r).toMatchObject({ who: { choice: 'lia' } })
    expect(api.requests[0]!.url).toBe('https://openrouter.ai/api/v1/systemone')
    expect(api.headers()).toMatchObject({ Authorization: 'Bearer or-key' })
    expect(api.body()).toMatchObject({ model: 'typesafe/jev-1.13', state: 'o build quebrou' })
  })

  it('says which provider refused, and what came back malformed', async () => {
    const denied = (async () => new Response('', { status: 401 })) as unknown as typeof fetch
    expect(await ask({ target: luna, key: 'k', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: denied })).toEqual({ error: 'a chave do OpenAI não vale mais' })
    const junk = (async () => Response.json({ nothing: true })) as unknown as typeof fetch
    expect(await ask({ target: gemini, key: 'k', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: junk })).toEqual({ error: 'resposta do Google fora do formato' })
  })

  it('checks a key against its own provider before saving it', async () => {
    const ok = provider({ models: [] })
    await expect(checkClassifierKey(router, 'or-key', ok.f)).resolves.toBeUndefined()
    expect(ok.requests[0]!.url).toBe('https://openrouter.ai/api/v1/key')
    const g = provider({ models: [] })
    await expect(checkClassifierKey(gemini, 'g', g.f)).resolves.toBeUndefined()
    expect(g.requests[0]!.url).toBe('https://generativelanguage.googleapis.com/v1beta/models')
    expect(g.headers()).toMatchObject({ 'x-goog-api-key': 'g' })
    const denied = (async () => new Response('', { status: 401 })) as unknown as typeof fetch
    await expect(checkClassifierKey(luna, 'bad', denied)).rejects.toThrow('OpenAI recusou essa chave.')
  })
})

describe('an answer that makes no sense', () => {
  const answering = (answers: unknown) => provider({ answers }).f
  const asked = (answers: unknown, target: ClassifierConfig = luna) => ask({ target, key: 'k', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: answering(answers) })

  it('comes back as an error, never as a throw', async () => {
    setLang('pt')
    for (const junk of [[null], [1, 'x'], { who: null }, { who: 3 }, 7, 'nope', []]) await expect(asked(junk)).resolves.toEqual({ error: 'resposta do OpenAI fora do formato' })
  })

  it('survives junk inside the probabilities', async () => {
    await expect(asked([{ name: 'who', choice: 'lia', probabilities: [null, { value: 'lia', probability: 0.9 }] }])).resolves.toEqual({ who: { choice: 'lia', probabilities: { lia: 0.9 } } })
  })

  it('reads an unnamed OpenAI answer by the order asked', async () => {
    await expect(asked([{ type: 'choice', choice: 'nina' }])).resolves.toEqual({ who: { choice: 'nina' } })
  })
})

describe('what each job says it sends', () => {
  it('names every provider, on both jobs', () => {
    setLang('en')
    for (const spec of PROVIDERS) {
      const c: ClassifierConfig = { id: 'x', name: 'X', provider: spec.provider, model: spec.model }
      expect(jobNotice('routing', c)).toContain(`recent messages to ${spec.label}`)
      expect(jobNotice('browser', c)).toContain(`sends ${spec.label} the page’s element list`)
    }
  })

  it('mentions a screenshot only for the provider that gets one', () => {
    setLang('en')
    expect(jobNotice('browser', JEV_CLASSIFIER)).toContain('sometimes its screenshot')
    for (const c of [luna, gemini, router]) expect(jobNotice('browser', c)).toContain('The screenshot isn’t sent')
  })
})

describe('the router on another classifier', () => {
  const messages = [{ id: 'm1', conversationId: 'c1', author: { kind: 'person' as const, id: 'me' }, text: 'o build quebrou', at: 1 }]
  const agent = (id: string, handle: string): never =>
    ({ id, name: handle, handle, role: 'Engenharia', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer: false, archived: false }) as never

  it('asks the classifier chosen for routing, and names it in the reason', async () => {
    const api = provider({ answers: [{ type: 'choice', name: 'who', choice: 'lia', probabilities: [{ value: 'lia', probability: 0.84 }] }] })
    const r = await routeJev({ key: 'k', target: luna, messages, agents: [agent('a1', 'lia'), agent('a2', 'nina')], me: 'Apo', fetch: api.f })
    expect(r).toMatchObject({ reason: 'Luna, 84%' })
    expect((r as { agents: unknown[] }).agents).toHaveLength(1)
    expect(api.requests[0]!.url).toBe('https://api.openai.com/v1/decisions')
  })

  it('only TypeSafe reads a screenshot: another classifier says so instead of calling', async () => {
    const api = provider({ answers: {} })
    expect(await jevBox({ key: 'k', target: 'o botão Buscar', classifier: luna, jpeg: 'AAAA', fetch: api.f })).toMatchObject({ error: expect.stringContaining('OpenAI') })
    expect(api.requests).toHaveLength(0)
  })
})

describe("a gateway of the person's own", () => {
  const gateway = (format: 'typesafe' | 'openai' | 'gemini'): ClassifierConfig => ({ id: 'gw', name: 'Interno', provider: 'custom', model: 'router-v2', baseUrl: 'https://ai.acme.internal/v1', format })

  it('is called at its own address, in the API it speaks', async () => {
    const ts = provider({ answers: { who: { type: 'choice', choice: 'lia', probabilities: { lia: 0.9 } } } })
    expect(await ask({ target: gateway('typesafe'), key: 'gw-key', state: 'o build quebrou', questions: [choiceQuestion], timeoutMs: 1000, fetch: ts.f })).toMatchObject({ who: { choice: 'lia' } })
    expect(ts.requests[0]!.url).toBe('https://ai.acme.internal/v1/systemone')
    expect(ts.headers()).toMatchObject({ Authorization: 'Bearer gw-key' })
    expect(ts.body()).toMatchObject({ model: 'router-v2', state: 'o build quebrou' })

    const oa = provider({ answers: [{ name: 'who', choice: 'nina' }] })
    expect(await ask({ target: gateway('openai'), key: 'k', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: oa.f })).toMatchObject({ who: { choice: 'nina' } })
    expect(oa.requests[0]!.url).toBe('https://ai.acme.internal/v1/decisions')
    expect(oa.body()).toMatchObject({ model: 'router-v2', input: 'x', questions: [{ type: 'choice', name: 'who' }] })

    const gg = provider({ answers: { who: { choice: 'lia' } } })
    await ask({ target: gateway('gemini'), key: 'g', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: gg.f })
    expect(gg.requests[0]!.url).toBe('https://ai.acme.internal/v1/decisions')
    expect(gg.headers()).toMatchObject({ 'x-goog-api-key': 'g' })
  })

  it('with no key, goes with no credentials at all', async () => {
    const api = provider({ answers: { who: { choice: 'lia' } } })
    await ask({ target: gateway('typesafe'), key: '', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: api.f })
    expect(Object.keys(api.headers())).toEqual(['Content-Type'])
  })

  it('is named by its host when it fails, and in what each job says it sends', async () => {
    setLang('en')
    const down = (async () => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof fetch
    expect(await ask({ target: gateway('openai'), key: 'k', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: down })).toEqual({ error: "ai.acme.internal didn't answer" })
    expect(jobNotice('routing', gateway('typesafe'))).toContain('recent messages to ai.acme.internal')
  })

  it('never gets a screenshot: that stays with TypeSafe itself', async () => {
    const api = provider({ answers: {} })
    expect(await jevBox({ key: 'k', target: 'o botão Buscar', classifier: gateway('typesafe'), jpeg: 'AAAA', fetch: api.f })).toHaveProperty('error')
    expect(api.requests).toHaveLength(0)
  })

  it('checks a key on its model list: a refusal or no answer stops it, a gateway with no list lets it in', async () => {
    setLang('en')
    const denied = (async () => new Response('', { status: 401 })) as unknown as typeof fetch
    await expect(checkClassifierKey(gateway('typesafe'), 'bad', denied)).rejects.toThrow('ai.acme.internal refused that key.')
    const none = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    await expect(checkClassifierKey(gateway('typesafe'), 'k', none)).resolves.toBeUndefined()
    const ok = provider({ data: [] })
    await checkClassifierKey(gateway('typesafe'), 'k', ok.f)
    expect(ok.requests[0]!.url).toBe('https://ai.acme.internal/v1/models')
  })

  it('takes an address as people paste it, and refuses one that is not an address', () => {
    expect(gatewayUrl(' https://ai.acme.internal/v1/ ')).toBe('https://ai.acme.internal/v1')
    expect(gatewayUrl('https://ai.acme.internal/v1/decisions')).toBe('https://ai.acme.internal/v1')
    expect(gatewayUrl('http://10.0.0.5:8080/systemone')).toBe('http://10.0.0.5:8080')
    for (const bad of ['ai.acme.internal', 'ftp://ai.acme.internal', 'https://user:pass@ai.acme.internal', 'https://ai.acme.internal/v1?key=x']) expect(gatewayUrl(bad)).toBeUndefined()
  })

  it('a saved row keeps its address and API: a key is never sent somewhere it was not saved for', () => {
    const saved = [gateway('typesafe')]
    expect(cleanClassifiers([{ ...gateway('typesafe'), baseUrl: 'https://ai.acme.internal/v1/' }], saved)).toEqual(saved)
    expect(() => cleanClassifiers([{ ...gateway('typesafe'), baseUrl: 'https://evil.example/v1' }], saved)).toThrow('keeps its address')
    expect(() => cleanClassifiers([{ ...gateway('typesafe'), id: 'new', baseUrl: 'nope' }], saved)).toThrow('Invalid classifier address')
    expect(() => cleanClassifiers([{ ...gateway('typesafe'), id: 'new', format: 'xml' }], saved)).toThrow('Invalid classifier format')
    expect(() => cleanClassifiers([{ ...gateway('typesafe'), id: 'new', authHeader: 'cookie' }], saved)).toThrow('Invalid classifier auth header')
    // A vendor's row never carries an address, auth header or dynamic source of its own.
    expect(cleanClassifiers([{ ...luna, baseUrl: 'https://evil.example', authHeader: 'x-goog-api-key', keySource: { kind: 'file', path: '/etc/hosts' } }], [])).toEqual([luna])
    // Dynamic token sources are only changed through setClassifierKey: an ordinary settings patch keeps what was saved and drops injected ones.
    const withSource: ClassifierConfig = { ...gateway('gemini'), authHeader: 'bearer', keySource: { kind: 'file', path: '~/.config/tompero/requester_token' } }
    expect(cleanClassifiers([{ ...gateway('gemini'), authHeader: 'bearer', keySource: { kind: 'command', command: 'whoami' } }], [withSource])).toEqual([withSource])
    expect(cleanClassifiers([{ ...gateway('gemini'), id: 'gw-new', keySource: { kind: 'file', path: '/tmp/tok' } }], [])).toEqual([{ ...gateway('gemini'), id: 'gw-new' }])
  })

  it('sends the chosen auth header on a custom gateway, overriding the format default', async () => {
    const geminiBearer: ClassifierConfig = { ...gateway('gemini'), authHeader: 'bearer' }
    expect(authHeaderOf(gateway('gemini'))).toBe('x-goog-api-key')
    expect(authHeaderOf(geminiBearer)).toBe('bearer')
    expect(authHeaderOf({ ...gateway('openai'), authHeader: 'x-goog-api-key' })).toBe('x-goog-api-key')

    const api = provider({ answers: { who: { choice: 'lia' } } })
    await ask({ target: geminiBearer, key: 'req-tok', state: 'x', questions: [choiceQuestion], timeoutMs: 1000, fetch: api.f })
    expect(api.requests[0]!.url).toBe('https://ai.acme.internal/v1/decisions')
    expect(api.headers()).toMatchObject({ Authorization: 'Bearer req-tok' })
    expect(api.headers()['x-goog-api-key']).toBeUndefined()

    const check = provider({ models: [] })
    await checkClassifierKey(geminiBearer, 'req-tok', check.f)
    expect(check.headers()).toMatchObject({ Authorization: 'Bearer req-tok' })
  })

  it('validates dynamic token sources (file paths and commands)', () => {
    expect(cleanKeySource({ kind: 'file', path: ' ~/.config/tompero/requester_token ' })).toEqual({ kind: 'file', path: '~/.config/tompero/requester_token' })
    expect(cleanKeySource({ kind: 'file', path: '/var/run/secrets/token' })).toEqual({ kind: 'file', path: '/var/run/secrets/token' })
    expect(cleanKeySource({ kind: 'file', path: 'C:\\tokens\\gateway.txt' })).toEqual({ kind: 'file', path: 'C:\\tokens\\gateway.txt' })
    expect(cleanKeySource({ kind: 'command', command: ' gcloud auth print-access-token ' })).toEqual({ kind: 'command', command: 'gcloud auth print-access-token' })
    for (const bad of [
      null,
      {},
      { kind: 'env', name: 'API_KEY' },
      { kind: 'file', path: '' },
      { kind: 'file', path: 'relative/token' },
      { kind: 'file', path: '/tmp/a\nb' },
      { kind: 'command', command: '   ' },
      { kind: 'command', command: 'echo a\necho b' }
    ])
      expect(() => cleanKeySource(bad)).toThrow()
  })

  it('reads rotating tokens from a file fresh on every call and expands ~', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano-tok-'))
    try {
      const file = join(dir, 'requester_token')
      writeFileSync(file, '  token-v1\n')
      expect(expandTokenPath('~/requester_token', dir)).toBe(file)
      expect(await readTokenFile('~/requester_token', dir)).toBe('token-v1')

      // External rotation updates the file on disk: the next read sees it immediately.
      writeFileSync(file, 'token-v2\r\n')
      expect(await readTokenFile(file)).toBe('token-v2')

      writeFileSync(file, '   \n')
      await expect(readTokenFile(file)).rejects.toThrow()
      writeFileSync(file, 'line1\nline2\n')
      await expect(readTokenFile(file)).rejects.toThrow()
      writeFileSync(file, 'x'.repeat(70_000))
      await expect(readTokenFile(file)).rejects.toThrow()
      await expect(readTokenFile(join(dir, 'missing'))).rejects.toThrow()
      await expect(readTokenFile(dir)).rejects.toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('runs a token command and rejects empty, multi-line or failing output', async () => {
    const node = JSON.stringify(process.execPath)
    expect(await runTokenCommand(`${node} -e "process.stdout.write('  cmd-token-1\\n')"`)).toBe('cmd-token-1')
    await expect(runTokenCommand(`${node} -e "process.stdout.write('   ')"`)).rejects.toThrow()
    await expect(runTokenCommand(`${node} -e "process.stdout.write('a\\nb')"`)).rejects.toThrow()
    await expect(runTokenCommand(`${node} -e "process.exit(1)"`)).rejects.toThrow()
  })

  it('caches command tokens within TTL, refreshes on expiry or force, and never caches files', async () => {
    let calls = 0
    const cache = new ClassifierTokenCache(60_000, async (s) => `${s.kind}-${++calls}`)
    expect(await cache.get('gw', { kind: 'file', path: '/tmp/tok' }, { now: 1000 })).toBe('file-1')
    expect(await cache.get('gw', { kind: 'file', path: '/tmp/tok' }, { now: 1001 })).toBe('file-2')

    const cmd = { kind: 'command' as const, command: 'print-token' }
    expect(await cache.get('gw', cmd, { now: 10_000 })).toBe('command-3')
    expect(await cache.get('gw', cmd, { now: 20_000 })).toBe('command-3') // cache hit
    expect(await cache.get('gw', cmd, { now: 25_000, force: true })).toBe('command-4') // forced refresh
    expect(await cache.get('gw', cmd, { now: 90_000 })).toBe('command-5') // TTL expired
    cache.clear('gw')
    expect(await cache.get('gw', cmd, { now: 90_001 })).toBe('command-6')
  })

  it('retries once with a refreshed token when a cached command token gets 401/403', async () => {
    const headersSeen: string[] = []
    const f = (async (_url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>)['Authorization'] ?? ''
      headersSeen.push(auth)
      if (auth === 'Bearer stale') return new Response('', { status: 401 })
      return Response.json({ answers: { who: { choice: 'lia', probabilities: { lia: 0.9 } } } })
    }) as unknown as typeof fetch

    const res = await ask({
      target: gateway('typesafe'),
      key: 'stale',
      refreshKey: async () => 'fresh',
      state: 'x',
      questions: [choiceQuestion],
      timeoutMs: 1000,
      fetch: f
    })
    expect(res).toMatchObject({ who: { choice: 'lia' } })
    expect(headersSeen).toEqual(['Bearer stale', 'Bearer fresh'])
  })
})
