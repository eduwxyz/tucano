import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { opencodeEngine } from '../src/core/engines/opencode'
import { modelVariants, opencodeMajor, opencodeQuota, opencodeV2Args, opencodeV2Config, opencodeV2Env, opencodeVariant, sessionUsage, USAGE_LIMITS } from '../src/core/engines/opencode-v2'
import type { EngineEvent, Turn } from '../src/core/engines/types'

// Trimmed from a real OpenCode v2.2.0 run: the stream has no step_finish for the last step,
// and `session export` has the session's totals.
const STEP = '{"type":"step_start","sessionID":"ses_x","part":{"type":"step-start"}}'
const TEXT = '{"type":"text","sessionID":"ses_x","part":{"type":"text","text":"oi"}}'
// Recorded from `opencode run --thinking --format json` (2.5.1), trimmed: a whole thought per part.
const THOUGHT = '{"type":"reasoning","sessionID":"ses_x","part":{"type":"reasoning","text":"Só cumprimentar.","time":{"start":1796914157748,"end":1796914158050}}}'
// In the shape of `GET /api/model` on a v2.3.2 server (the first is trimmed from it): each model
// with the variants it takes.
const MODELS = {
  data: [
    { id: 'deepseek-v4.1-flash', providerID: 'opencode-go', variants: [{ id: 'low', settings: { reasoningEffort: 'low' } }, { id: 'high', settings: { reasoningEffort: 'high' } }, { id: 'max', settings: { reasoningEffort: 'max' } }] },
    { id: 'deepseek-v4.1-flash', providerID: 'acme', variants: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }] },
    { id: 'anthropic/claude-haiku-5-5', providerID: 'openrouter', variants: [{ id: 'none' }, { id: 'thinking' }] },
    { id: 'big-pickle', providerID: 'opencode', variants: [] }
  ]
}
const EXPORT = JSON.stringify({ info: { id: 'ses_x', cost: 0, tokens: { input: 403, output: 5, reasoning: 0, cache: { read: 0, write: 0 } } }, messages: [] })

describe('opencode v2', () => {
  it('emits the native V2 config', () => {
    const c = opencodeV2Config({ system: 'Você é a Iris.', mcpUrl: 'http://127.0.0.1:1/mcp/x', web: false }, { provider: { acme: {} } })
    expect(c['tools']).toEqual({ '*': false, 'tucano_*': true, webfetch: false, websearch: false })
    expect(c['mcp']).toEqual({ servers: { tucano: { type: 'remote', url: 'http://127.0.0.1:1/mcp/x', disabled: false, codemode: false } } })
    const servers = (c['mcp'] as { servers: Record<string, { codemode?: boolean }> }).servers
    expect(Object.values(servers).every((server) => server.codemode === false)).toBe(true)
    expect(c['agents']).toEqual({ tucano: { system: 'Você é a Iris.' } })
    expect(c['update']).toBe('disable')
    expect(c['snapshots']).toBe(false)
    expect(c['share']).toBe('disabled')
    expect(c['provider']).toEqual({ acme: {} })
  })

  it('omits the mcp block when there is no gateway', () => {
    const c = opencodeV2Config({ system: 's', web: true })
    expect(c['mcp']).toEqual({})
    expect(c['tools']).toEqual({ '*': false, 'tucano_*': true, webfetch: true, websearch: true })
  })

  it("runs on the turn's own server, in a session the app names", () => {
    expect(opencodeV2Args({ model: 'acme/gpt-9' }, 'ses_tucano1', 'http://127.0.0.1:5')).toEqual(['run', '--server', 'http://127.0.0.1:5', '--thinking', '--format', 'json', '--agent', 'tucano', '-m', 'acme/gpt-9', '--session', 'ses_tucano1'])
  })

  it("sends the agent's effort as a variant of the model", () => {
    expect(opencodeV2Args({ model: 'acme/gpt-9' }, 'ses_tucano1', 'http://127.0.0.1:5', 'max')).toContain('acme/gpt-9#max')
  })

  it("reads a model's variants from the server's list, by provider and model", () => {
    expect(modelVariants(MODELS, 'opencode-go/deepseek-v4.1-flash')).toEqual(['low', 'high', 'max'])
    expect(modelVariants(MODELS, 'acme/deepseek-v4.1-flash')).toEqual(['low', 'medium', 'high'])
    expect(modelVariants(MODELS, 'openrouter/anthropic/claude-haiku-5-5')).toEqual(['none', 'thinking'])
    expect(modelVariants(MODELS, 'opencode/big-pickle')).toEqual([])
    expect(modelVariants(MODELS, 'nobody/gpt-9')).toEqual([])
    for (const body of [undefined, null, 'nope', {}, { data: {} }, { data: [null, { id: 'x' }] }]) expect(modelVariants(body, 'acme/gpt-9')).toEqual([])
  })

  it('picks the variant the model has for the effort, and none for medium without one', () => {
    const pick = (variants: string[]): (string | undefined)[] => (['low', 'medium', 'high', 'xhigh'] as const).map((e) => opencodeVariant(e, variants))
    expect(pick(['low', 'high', 'max'])).toEqual(['low', undefined, 'high', 'max'])
    expect(pick(['low', 'medium', 'high'])).toEqual(['low', 'medium', 'high', 'high'])
    expect(pick(['none', 'low', 'medium', 'high', 'xhigh', 'max'])).toEqual(['low', 'medium', 'high', 'xhigh'])
    expect(pick(['none', 'high'])).toEqual(['high', undefined, 'high', 'high'])
    // Not levels of effort: a model with only these runs as it is.
    expect(pick(['none', 'thinking'])).toEqual([undefined, undefined, undefined, undefined])
    expect(pick([])).toEqual([undefined, undefined, undefined, undefined])
  })

  it("keeps the person's data dir, where V2 keeps the logins, and isolates the rest", () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc2-'))
    const env = opencodeV2Env(dir)
    expect(env['XDG_DATA_HOME']).toBeUndefined()
    expect(env['XDG_CONFIG_HOME']).toBe(join(dir, 'v2', 'config'))
    expect(env['OPENCODE_CONFIG_DIR']).toBe(join(dir, 'v2', 'config', 'opencode'))
    expect(env['XDG_STATE_HOME']).toBe(join(dir, 'v2', 'state'))
    expect(env).toMatchObject({ OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1' })
  })

  it("reads the session's usage from its export", () => {
    expect(sessionUsage(EXPORT)).toEqual({ inputTokens: 403, cacheReadTokens: 0, outputTokens: 5 })
    const cached = JSON.stringify({ info: { cost: 0.01, tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 50, write: 10 } } } })
    expect(sessionUsage(cached)).toEqual({ inputTokens: 160, cacheReadTokens: 50, outputTokens: 25, apiCostUsd: 0.01 })
    expect(sessionUsage('Session not found')).toBeUndefined()
  })

  it('reads the major version, V1 when unknown', () => {
    expect(opencodeMajor('2.2.0')).toBe(2)
    expect(opencodeMajor('1.15.10')).toBe(1)
    expect(opencodeMajor(undefined)).toBe(1)
    expect(opencodeMajor('tomorrow')).toBe(1)
  })
})

// The Go subscription's meters, shaped like OpenCode 2.3's /api/experimental/usage/limits.
const GO = JSON.stringify({ location: { directory: '/x' }, data: { workspace: { id: 'wrk_1' }, budgets: [], go: { rolling: { percent: 42, limited: false, resetsAt: 1_000 }, weekly: { percent: 10, limited: false, resetsAt: 2_000 }, monthly: { percent: 100, limited: true, resetsAt: '1970-01-01T00:00:03.000Z' } } } })

describe("the OpenCode Go subscription's windows", () => {
  it('are its rolling window, the week and the month', () => {
    expect(opencodeQuota(GO, 7)).toEqual({
      windows: [
        { minutes: 0, utilization: 0.42, resetsAt: 1_000, name: 'rolling' },
        { minutes: 10_080, utilization: 0.1, resetsAt: 2_000 },
        { minutes: 43_200, utilization: 1, resetsAt: 3_000, name: 'month' }
      ],
      plan: 'go',
      at: 7
    })
  })

  it('are none without a Console login, or with an answer it cannot read', () => {
    expect(opencodeQuota(JSON.stringify({ location: { directory: '/x' }, data: null }))).toBeUndefined()
    expect(opencodeQuota(JSON.stringify({ data: { budgets: [] } }))).toBeUndefined()
    expect(opencodeQuota('not json')).toBeUndefined()
  })
})

// A stand-in `opencode` that logs every call and answers like v2.2.0 does.
function fakeOpencode(opts: { hang?: boolean; server?: string; config?: string } = {}): { bin: string; calls: () => string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'oc2-bin-'))
  const log = join(dir, 'calls.log')
  const bin = join(dir, 'opencode')
  writeFileSync(
    bin,
    `#!/bin/sh
${opts.config ? `printf '%s' "$OPENCODE_CONFIG_CONTENT" > "${opts.config}"` : ''}
echo "$* | data=$XDG_DATA_HOME | claude=$OPENCODE_DISABLE_CLAUDE_CODE" >> "${log}"
STOPPED='{"type":"error","error":{"message":"Transport: ECONNRESET"}}'
case "$1 $2" in
  "serve --hostname") echo "server listening on ${opts.server ?? 'http://127.0.0.1:9'}"; exec sleep 30 ;;
  "session export") echo '${EXPORT}' ;;
  "session delete") echo "Session $3 deleted" ;;
  "api --standalone") echo '${GO}' ;;
  *) cat > /dev/null; echo '${STEP}'; echo '${THOUGHT}'; echo '${TEXT}'; ${opts.hang ? `trap 'echo "$STOPPED"; kill $!; exit 1' TERM; sleep 30 >/dev/null 2>&1 & wait` : 'true'} ;;
esac
`
  )
  chmodSync(bin, 0o755)
  return { bin, calls: () => readFileSync(log, 'utf8').trim().split('\n') }
}

const turn = (signal = new AbortController().signal): Turn => ({ model: 'openai/gpt-5.6-luna', effort: 'low', system: 's', prompt: 'Diga só: oi', cwd: tmpdir(), signal })
const collect = async (it: AsyncIterable<EngineEvent>): Promise<EngineEvent[]> => {
  const out: EngineEvent[] = []
  for await (const ev of it) out.push(ev)
  return out
}

// These start real processes (the fake opencode, its server): give them room on a busy machine.
// The fake is a shell script, which Windows can't run as a program.
describe.skipIf(process.platform === 'win32')('the OpenCode engine on V2', () => {
  it("asks a private server of its own for the Go subscription's windows; V1 isn't asked", async () => {
    const oc = fakeOpencode()
    const app = mkdtempSync(join(tmpdir(), 'oc2-app-'))
    const q = await opencodeEngine(() => oc.bin, app, async () => ({}), () => '2.3.2').planUsage!()
    expect(q?.windows.map((w) => w.utilization)).toEqual([0.42, 0.1, 1])
    expect(oc.calls()).toEqual([expect.stringMatching(new RegExp(`^api --standalone GET ${USAGE_LIMITS} .*claude=1`))])
    expect(await opencodeEngine(() => oc.bin, app, async () => ({}), () => '1.4.0').planUsage!()).toBeUndefined()
    expect(oc.calls()).toHaveLength(1)
  }, 20_000)

  it("takes the turn's usage from the export and deletes the session", async () => {
    const oc = fakeOpencode()
    const events = await collect(opencodeEngine(() => oc.bin, mkdtempSync(join(tmpdir(), 'oc2-app-')), async () => ({}), () => '2.2.0').run(turn()))
    expect(events.at(-1)).toEqual({ type: 'done', text: 'oi', usage: { inputTokens: 403, cacheReadTokens: 0, outputTokens: 5 } })
    expect(events.filter((e) => e.type === 'thinking')).toEqual([{ type: 'thinking', delta: 'Só cumprimentar.' }])
    const [serve, run, exported, deleted] = oc.calls()
    const session = /--session (\S+)/.exec(run!)![1]!
    expect(serve).toMatch(/^serve --hostname 127\.0\.0\.1 --port 0/)
    expect(run).toContain('run --server http://127.0.0.1:9 --thinking')
    expect(run).toContain('claude=1')
    expect(exported).toMatch(new RegExp(`^session export ${session} --server http://127.0.0.1:9`))
    expect(deleted).toMatch(new RegExp(`^session delete ${session} --server http://127.0.0.1:9`))
  }, 20_000)

  it("runs the model on the variant its server lists for the agent's effort", async () => {
    // The turn's server, as far as the model list goes: it answers only with the turn's password,
    // and the first time it is still loading its providers (503, as v2.3.2 does).
    const asked: string[] = []
    const http = createServer((req, res) => {
      asked.push(req.url ?? '')
      const ok = /^Basic /.test(req.headers.authorization ?? '') && req.url?.startsWith('/api/model?directory=')
      const status = !ok ? 401 : asked.length === 1 ? 503 : 200
      res.writeHead(status, { 'content-type': 'application/json' }).end(status === 200 ? JSON.stringify(MODELS) : '{}')
    })
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
    try {
      const oc = fakeOpencode({ server: `http://127.0.0.1:${(http.address() as AddressInfo).port}` })
      const run = async (model: string, effort: Turn['effort']): Promise<string> => {
        await collect(opencodeEngine(() => oc.bin, mkdtempSync(join(tmpdir(), 'oc2-app-')), async () => ({}), () => '2.3.2').run({ ...turn(), model, effort }))
        return / -m (\S+)/.exec(oc.calls().findLast((c) => c.startsWith('run '))!)![1]!
      }
      expect(await run('opencode-go/deepseek-v4.1-flash', 'xhigh')).toBe('opencode-go/deepseek-v4.1-flash#max')
      expect(await run('opencode-go/deepseek-v4.1-flash', 'low')).toBe('opencode-go/deepseek-v4.1-flash#low')
      expect(await run('opencode-go/deepseek-v4.1-flash', 'medium')).toBe('opencode-go/deepseek-v4.1-flash')
      // A model the list doesn't have, and one that names its variant already: as they are.
      expect(await run('nobody/gpt-9', 'high')).toBe('nobody/gpt-9')
      expect(await run('opencode-go/deepseek-v4.1-flash#low', 'xhigh')).toBe('opencode-go/deepseek-v4.1-flash#low')
      expect(asked).toHaveLength(5)
    } finally {
      http.close()
    }
  }, 40_000)

  it('runs the model as it is, without waiting, when the server has no model list', async () => {
    let asked = 0
    const http = createServer((_req, res) => {
      asked++
      res.writeHead(404).end()
    })
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', r))
    try {
      const oc = fakeOpencode({ server: `http://127.0.0.1:${(http.address() as AddressInfo).port}` })
      await collect(opencodeEngine(() => oc.bin, mkdtempSync(join(tmpdir(), 'oc2-app-')), async () => ({}), () => '2.0.0').run({ ...turn(), model: 'acme/gpt-9', effort: 'high' }))
      expect(/ -m (\S+)/.exec(oc.calls().findLast((c) => c.startsWith('run '))!)![1]).toBe('acme/gpt-9')
      expect(asked).toBe(1)
    } finally {
      http.close()
    }
  }, 40_000)

  it('counts what a stopped turn used and still deletes its session', async () => {
    const oc = fakeOpencode({ hang: true })
    const stop = new AbortController()
    // Stopped once the reply is under way (its first text), however long the start took.
    const events: EngineEvent[] = []
    for await (const ev of opencodeEngine(() => oc.bin, mkdtempSync(join(tmpdir(), 'oc2-app-')), async () => ({}), () => '2.2.0').run(turn(stop.signal))) {
      events.push(ev)
      if (ev.type === 'text') stop.abort()
    }
    expect(events.find((e) => e.type === 'done' || e.type === 'error')).toBeUndefined()
    expect(events.at(-1)).toEqual({ type: 'progress', tokens: 408, cacheRead: 0 })
    expect(oc.calls().map((c) => c.split(' ').slice(0, 2).join(' '))).toEqual(['serve --hostname', 'run --server', 'session export', 'session delete'])
  }, 20_000)

  it('keeps running V1 the way it always did', async () => {
    const oc = fakeOpencode()
    await collect(opencodeEngine(() => oc.bin, mkdtempSync(join(tmpdir(), 'oc2-app-')), async () => ({}), () => '1.15.10').run(turn()))
    const calls = oc.calls()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('run --print-logs --log-level ERROR --pure')
    expect(calls[0]).not.toContain('--session')
  }, 20_000)

  it('leaves no half emoji in the config its server reads', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oc2-config-'))
    const config = join(dir, 'config.json')
    const oc = fakeOpencode({ config })
    const system = `Whole 🎉, ${'Party 🎉'.slice(0, 7)}`
    await collect(opencodeEngine(() => oc.bin, join(dir, 'app'), async () => ({}), () => '2.2.0').run({ ...turn(), system }))
    const text = readFileSync(config, 'utf8')
    expect(text).not.toMatch(/\\ud[89a-f]/i)
    expect((JSON.parse(text) as { agents: { tucano: { system: string } } }).agents.tucano.system).toBe('Whole 🎉, Party ')
  }, 20_000)
})
