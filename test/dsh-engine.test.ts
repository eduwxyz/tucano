import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Parser } from '../src/core/engines/cli'
import { DSH_MODELS, dshArgs, dshEffort, dshEngine, dshEnv, dshGoCatalog, dshKeys, dshLiteral, dshParser, dshPatch, dshRoute, dshTurnDirs, goEffort, goSupported, sweepDshTurns, userDshHome } from '../src/core/engines/dsh'
import type { EngineEvent } from '../src/core/engines/types'
import { explainEngineError } from '../src/shared/engine-errors'

// dsh-stream.jsonl is real output of DeepSeek Harness 0.3.0-rc.4 (`dsh --profile headless --json`)
// on a recorded model reply with one MCP call through the gateway, its path trimmed.
const fixture = (name: string): string[] => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8').split('\n')

function feed(parser: Parser, lines: string[], exit = 0, stderr = ''): EngineEvent[] {
  return [...lines.flatMap((l) => (l.trim() ? parser.line(l) : [])), ...parser.end(exit, stderr)]
}

const text = (events: EngineEvent[]): string => events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join('')

const missingKey = { kind: 'error', error: { message: 'llm-deepseek: no API key for provider route "deepseek-official"; store DEEPSEEK_API_KEY through the credentials service (the web Models page writes it), or export DEEPSEEK_API_KEY in the launching environment', code: 'MISSING_CREDENTIAL' } }

describe('DeepSeek Harness stream', () => {
  it('keeps the messages around a tool call as paragraphs, shows the thinking apart, and sums the usage with the cache', () => {
    const events = feed(dshParser(), fixture('dsh-stream.jsonl'))
    expect(text(events)).toBe('Vou anotar.\n\nAnotado: você gosta de café.')
    expect(events.filter((e) => e.type === 'thinking')).toEqual([{ type: 'thinking', delta: 'I should remember this.' }])
    expect(events.filter((e) => e.type === 'progress')).toEqual([
      { type: 'progress', tokens: 2040, cacheRead: 800 },
      { type: 'progress', tokens: 4052, cacheRead: 1600 }
    ])
    expect(events.at(-1)).toEqual({ type: 'done', text: 'Vou anotar.\n\nAnotado: você gosta de café.', usage: { inputTokens: 4000, cacheReadTokens: 1600, outputTokens: 52 }, context: 2012 })
    expect(events.filter((e) => e.type === 'error' || e.type === 'web')).toEqual([])
  })

  it('reports the web searches and page reads that ran, not the ones that failed', () => {
    const lines = [
      '{"type":"tool_call","callId":"a","tool":"web_search","input":{"query":"dsh harness"}}',
      '{"type":"tool_result","callId":"a","status":"completed","result":"…"}',
      '{"type":"tool_call","callId":"b","tool":"web_fetch","input":{"url":"https://example.com"}}',
      '{"type":"tool_result","callId":"b","status":"error","result":"blocked"}',
      '{"type":"tool_call","callId":"c","tool":"mcp__tucano__remember","input":{"text":"x"}}',
      '{"type":"tool_result","callId":"c","status":"completed","result":"Saved."}',
      '{"type":"final","sessionId":"s","reason":{"kind":"completed"},"text":"ok"}'
    ]
    expect(feed(dshParser(), lines).filter((e) => e.type === 'web')).toEqual([{ type: 'web', action: 'search', detail: 'dsh harness' }])
  })

  it('takes the answer from the final event when no text came before it, and estimates a usage nobody reported', () => {
    const events = feed(dshParser(400), ['{"type":"final","sessionId":"s","reason":{"kind":"completed"},"text":"oi"}'])
    expect(events).toEqual([
      { type: 'text', delta: 'oi' },
      { type: 'done', text: 'oi', usage: { inputTokens: 200, cacheReadTokens: 0, outputTokens: 1 } }
    ])
  })

  it('says the error of a turn that failed, with its code, so a missing key reads as a sign-in problem', () => {
    const events = feed(dshParser(), [`{"type":"final","sessionId":"s","reason":${JSON.stringify(missingKey)},"text":""}`], 1, 'dsh: MISSING_CREDENTIAL: …')
    expect(events).toEqual([{ type: 'error', message: `MISSING_CREDENTIAL: ${missingKey.error.message}` }])
    expect(explainEngineError('dsh', (events[0] as { message: string }).message).kind).toBe('login')
  })

  it('ends on a run error, an aborted turn, or a CLI that exits without a final event', () => {
    expect(feed(dshParser(), ['{"type":"error","message":"unknown Session id"}'], 1)).toEqual([{ type: 'error', message: 'unknown Session id' }])
    expect(feed(dshParser(), ['{"type":"final","sessionId":"s","reason":{"kind":"aborted"},"text":""}'], 1)).toMatchObject([{ type: 'error', message: expect.stringContaining('aborted') }])
    expect(feed(dshParser(), ['{"type":"final","sessionId":"s","reason":null,"text":""}'], 1)).toMatchObject([{ type: 'error' }])
    const gone = feed(dshParser(), ['{"type":"text","text":"meio"}'], 1, 'dsh: warning: 1 entry did not activate\nboom')
    expect(gone.at(-1)).toMatchObject({ type: 'error', message: expect.stringContaining('boom') })
  })
})

describe('DeepSeek Harness turn', () => {
  const turn = { model: 'deepseek-v4-pro', effort: 'xhigh' as const, system: 'You are Iris. Keep {{name}} as written.', web: false, mcpUrl: 'http://127.0.0.1:9/mcp/tok' }
  const rows = (yml: string): Record<string, unknown>[] => yml.trim().split('\n').map((l) => JSON.parse(l.slice(2)) as Record<string, unknown>)

  it("runs dsh's headless profile with the turn's patch, events as JSON, the prompt on stdin and no approvals", () => {
    expect(dshArgs('/t/turn.yml')).toEqual(['--profile', 'headless', '--patch', '/t/turn.yml', '--json', '--approval-policy', 'never', '-'])
  })

  it('sets the model, the effort and the instructions, takes away its own tools and uploads, and adds the gateway', () => {
    const r = rows(dshPatch(turn, { root: '/t' }, '/h/.dsh/.credentials.yaml'))
    const row = (id: string): Record<string, unknown> | undefined => r.find((x) => x['id'] === id)
    expect(row('agent-default-model')).toEqual({ id: 'agent-default-model', config: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' } })
    expect(row('system-prompt')).toEqual({ id: 'system-prompt', config: { personaPrefix: 'You are Iris. Keep {​{name}} as written.', personaSuffix: '' } })
    expect(row('credentials')).toEqual({ id: 'credentials', disabled: false, config: { path: '/h/.dsh/.credentials.yaml', watch: false } })
    expect(row('session-persistence-jsonl')).toEqual({ id: 'session-persistence-jsonl', config: { root: join('/t', 'sessions') } })
    for (const id of ['tool-bash', 'tool-pwsh', 'tool-fs', 'tool-fs-search', 'tool-subagent', 'tool-skill', 'agent-instructions', 'mcp-resources', 'session-log-deepseek', 'session-title-llm', 'tool-web']) expect(row(id)).toEqual({ id, disabled: true })
    expect(r.at(-1)).toEqual({ insert: [{ id: 'mcp-tucano', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'tucano', transport: 'streamable-http', url: 'http://127.0.0.1:9/mcp/tok', startupTimeoutMs: 30_000 } }] })
  })

  it('leaves no half emoji in the instructions written to the YAML rows', () => {
    const cut = 'Party 🎉'.slice(0, 7)
    const yml = dshPatch({ ...turn, system: `Whole 🎉, ${cut}` }, { root: '/t' }, '/c')
    expect(yml).not.toMatch(/\\ud[89a-f]/i)
    expect(rows(yml).find((x) => x['id'] === 'system-prompt')).toMatchObject({ config: { personaPrefix: 'Whole 🎉, Party ' } })
  })

  it('keeps the web tools with the web, and adds no MCP server without a gateway', () => {
    const r = rows(dshPatch({ ...turn, web: true, mcpUrl: undefined }, { root: '/t' }, '/c'))
    expect(r.some((x) => x['id'] === 'tool-web')).toBe(false)
    expect(r.some((x) => 'insert' in x)).toBe(false)
  })

  it("maps the app's efforts to DeepSeek's and takes a model kept by name", () => {
    expect(['low', 'medium', 'high', 'xhigh'].map((e) => dshEffort(e as 'low'))).toEqual(['low', 'high', 'high', 'max'])
    expect(dshRoute('dsh:deepseek-flash')).toEqual({ provider: 'deepseek-official', model: 'deepseek-flash' })
    expect(dshRoute('deepseek-v4-pro')).toEqual({ provider: 'deepseek-official', model: 'deepseek-v4-pro' })
    expect(dshRoute('opencode-go/kimi-k3')).toEqual({ provider: 'opencode-go', model: 'kimi-k3' })
    expect(dshRoute('dsh:opencode-go/glm-5.4')).toEqual({ provider: 'opencode-go', model: 'glm-5.4' })
    expect(dshLiteral('a {{b}} {c} }}')).toBe('a {​{b}} {c} }}')
    expect(DSH_MODELS).toContain('deepseek-flash')
  })

  it("gives the turn a home of its own with the person's .env, telemetry off, and no permission mode of theirs", () => {
    const person = mkdtempSync(join(tmpdir(), 'tucano-dsh-person-'))
    writeFileSync(join(person, '.env'), 'DEEPSEEK_API_KEY=sk-env-file\n')
    const dirs = dshTurnDirs(mkdtempSync(join(tmpdir(), 'tucano-dsh-app-')), person)
    expect(readFileSync(join(dirs.home, '.env'), 'utf8')).toContain('sk-env-file')
    expect(readdirSync(dirs.work)).toEqual([])
    const env = dshEnv(dirs, { DSH_HOME: person, DSH_PERMISSION_MODE: 'danger-full-access', DEEPSEEK_API_KEY: 'sk-shell', PATH: '/bin' })
    expect(env).toMatchObject({ DSH_HOME: dirs.home, DSH_TELEMETRY_MODE: 'DISABLED', GIT_CEILING_DIRECTORIES: dirs.root, DEEPSEEK_API_KEY: 'sk-shell', PATH: '/bin' })
    expect(env['DSH_PERMISSION_MODE']).toBeUndefined()
    expect(userDshHome({ DSH_HOME: ' /x ' }, '/h')).toBe('/x')
    expect(userDshHome({}, '/h')).toBe(join('/h', '.dsh'))
  })

  it("finds each route's key in the credential store, the home .env or the environment", () => {
    const home = mkdtempSync(join(tmpdir(), 'tucano-dsh-key-'))
    expect(dshKeys({}, home)).toEqual({})
    expect(dshKeys({ DEEPSEEK_API_KEY: 'sk', OPENCODE_API_KEY: '  ' }, home)).toEqual({ deepseek: 'env' })
    expect(dshKeys({ OPENCODE_API_KEY: 'go' }, home)).toEqual({ go: 'env' })
    writeFileSync(join(home, '.env'), 'export DEEPSEEK_API_KEY=sk\nOPENCODE_API_KEY=go\n')
    expect(dshKeys({}, home)).toEqual({ deepseek: 'env-file', go: 'env-file' })
    writeFileSync(join(home, '.credentials.yaml'), 'version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk-store\n')
    expect(dshKeys({}, home)).toEqual({ deepseek: 'store', go: 'env-file' })
    // OpenCode Go signed in through pi-ai's login: a record, not a ref.
    writeFileSync(join(home, '.credentials.yaml'), 'version: 1\nrecords:\n  llm-pi-ai/opencode-go:\n    kind: api-key\n')
    expect(dshKeys({}, join(home, 'none'))).toEqual({})
    expect(dshKeys({}, home).go).toBe('store')
  })

  it("runs an OpenCode Go model on pi-ai's route, at the nearest effort the model takes", () => {
    const go = { 'deepseek-v4-pro': { minimal: null, low: null, medium: null, high: 'high', max: 'max' }, 'kimi-k3': { off: null, minimal: null, low: null, medium: null, high: null, xhigh: null, max: 'max' }, 'qwen3.8-max': null }
    const r = rows(dshPatch({ ...turn, model: 'opencode-go/deepseek-v4-pro', effort: 'low' }, { root: '/t' }, '/c', go))
    expect(r.find((x) => x['id'] === 'agent-default-model')).toEqual({ id: 'agent-default-model', config: { provider: 'opencode-go', model: 'deepseek-v4-pro', reasoningEffort: 'high' } })
    expect((r.at(-1)!['insert'] as unknown[])[0]).toEqual({ id: 'llm-pi-ai-opencode-go', name: '@deepseek-ai/dsh-llm-pi-ai/provider', config: { provider: 'opencode-go', apiKeyEnv: 'OPENCODE_API_KEY' } })
    expect(['low', 'medium', 'high', 'xhigh'].map((e) => goEffort(e as 'low', go['deepseek-v4-pro']))).toEqual(['high', 'high', 'high', 'max'])
    expect(['low', 'xhigh'].map((e) => goEffort(e as 'low', go['kimi-k3']))).toEqual(['max', 'max'])
    expect(['low', 'medium', 'high', 'xhigh'].map((e) => goEffort(e as 'low', null))).toEqual(['low', 'medium', 'high', 'high'])
    expect(goSupported(go['deepseek-v4-pro'])).toEqual(['off', 'high', 'max'])
    // A model the catalog doesn't know: the effort stays out rather than have dsh refuse the turn.
    const unknown = rows(dshPatch({ ...turn, model: 'opencode-go/new-model' }, { root: '/t' }, '/c', go))
    expect(unknown.find((x) => x['id'] === 'agent-default-model')).toEqual({ id: 'agent-default-model', config: { provider: 'opencode-go', model: 'new-model' } })
  })

  it("reads OpenCode Go's catalog from the installed CLI's package", () => {
    const root = mkdtempSync(join(tmpdir(), 'tucano-dsh-pkg-'))
    const pkg = join(root, 'lib', 'node_modules', '@deepseek-ai', 'dsh')
    const data = join(pkg, 'node_modules', '@earendil-works', 'pi-ai', 'dist', 'providers', 'data')
    mkdirSync(join(pkg, 'lib'), { recursive: true })
    mkdirSync(data, { recursive: true })
    writeFileSync(join(pkg, 'lib', 'bin.js'), '')
    writeFileSync(join(data, 'opencode-go.json'), JSON.stringify({ 'openai-completions': { 'chat:kimi-k3': { id: 'kimi-k3', thinkingLevelMap: { max: 'max' } }, 'image:x': { id: 'x' } }, 'anthropic-messages': { 'chat:qwen3.8-max': { id: 'qwen3.8-max' } } }))
    expect(dshGoCatalog(join(pkg, 'lib', 'bin.js'))).toEqual({ 'kimi-k3': { max: 'max' }, 'qwen3.8-max': null })
    expect(dshGoCatalog(join(root, 'nowhere', 'bin.js'))).toBeUndefined()
  })

  it('clears the turn folders left from a day ago, and keeps the newer ones', () => {
    const app = mkdtempSync(join(tmpdir(), 'tucano-dsh-app-'))
    mkdirSync(join(app, 'old'))
    mkdirSync(join(app, 'new'))
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
    utimesSync(join(app, 'old'), twoDaysAgo, twoDaysAgo)
    sweepDshTurns(app)
    expect(readdirSync(app)).toEqual(['new'])
    sweepDshTurns(join(app, 'missing'))
  })
})

describe('DeepSeek Harness engine', () => {
  const win = process.platform === 'win32'
  // A stand-in for `dsh` that checks what it got and answers with the recorded stream.
  function fakeDsh(): string {
    const dir = mkdtempSync(join(tmpdir(), 'tucano-fake-dsh-'))
    const script = join(dir, 'dsh.mjs')
    writeFileSync(
      script,
      [
        "import { readFileSync, existsSync, realpathSync } from 'node:fs'",
        "import { join } from 'node:path'",
        'const args = process.argv.slice(2)',
        "const patch = readFileSync(args[args.indexOf('--patch') + 1], 'utf8')",
        "const stdin = readFileSync(0, 'utf8')",
        "const seen = [stdin, realpathSync(process.env.DSH_HOME) === realpathSync(join(process.cwd(), '..', 'home')) ? 'home' : 'no-home', existsSync(join(process.env.DSH_HOME, '.env')) ? 'env' : 'no-env', patch.includes('You are Iris.') ? 'persona' : 'no-persona'].join('|')",
        "process.stdout.write(JSON.stringify({ type: 'text', text: seen }) + '\\n')",
        "process.stdout.write(JSON.stringify({ type: 'status', phase: 'step_end', turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 2, cacheReadTokens: 4 } }) + '\\n')",
        "process.stdout.write(JSON.stringify({ type: 'final', sessionId: 's', reason: { kind: 'completed' }, text: seen }) + '\\n')"
      ].join('\n')
    )
    const bin = join(dir, win ? 'dsh.cmd' : 'dsh')
    writeFileSync(bin, win ? `@node "${script}" %*\r\n` : `#!/bin/sh\nexec node "${script}" "$@"\n`, { mode: 0o755 })
    return bin
  }
  const turn = { model: 'deepseek-flash', effort: 'low' as const, system: 'You are Iris.', prompt: 'Oi', cwd: tmpdir(), signal: new AbortController().signal }

  it("runs the CLI in the turn's folder with its own home, the person's .env and the instructions, and the folder goes afterwards", async () => {
    const app = mkdtempSync(join(tmpdir(), 'tucano dsh app-'))
    const person = mkdtempSync(join(tmpdir(), 'tucano-dsh-person-'))
    writeFileSync(join(person, '.env'), 'DEEPSEEK_API_KEY=sk\n')
    const out: EngineEvent[] = []
    for await (const ev of dshEngine(() => fakeDsh(), app, async () => ({ DSH_HOME: person })).run(turn)) out.push(ev)
    expect(out.at(-1)).toEqual({ type: 'done', text: 'Oi|home|env|persona', usage: { inputTokens: 14, cacheReadTokens: 4, outputTokens: 2 }, context: 16 })
    expect(readdirSync(app)).toEqual([])
  })

  it("leaves no folder when the person's shell can't be read", async () => {
    const app = mkdtempSync(join(tmpdir(), 'tucano-dsh-app-'))
    const engine = dshEngine(() => fakeDsh(), app, () => Promise.reject(new Error('shell gone')))
    await expect((async () => { for await (const _ of engine.run(turn)); })()).rejects.toThrow('shell gone')
    expect(existsSync(app) ? readdirSync(app) : []).toEqual([])
  })

  it("says so when the CLI isn't installed", async () => {
    const out: EngineEvent[] = []
    for await (const ev of dshEngine(() => undefined, tmpdir()).run(turn)) out.push(ev)
    expect(out).toMatchObject([{ type: 'error' }])
  })
})
