// Cursor's CLI after it became Grok Build: `cursor-agent` runs another program, with another sign-in,
// another list of models and other limits. The outputs are what 2.0.31 printed on 29 December 2026.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cursorEngine, parseCursorModels } from '../src/core/engines/cursor'
import { detectCursor } from '../src/core/engines/detect'
import { grokLogin } from '../src/core/engines/grok'
import { grokBuildModel, isGrokBuild, versionSaysGrokBuild } from '../src/core/engines/grok-build'
import type { EngineEvent } from '../src/core/engines/types'

const VERSION = 'grok 2.0.31 (6601fc1d2a9d, public 1.0.122) [unified]'
const SIGNED_IN = 'You are logged in with cursor.com.\n\nDefault model: grok-4.7\n\nAvailable models:\n  - default\n  * grok-4.7 (default)\n  - composer-2.5\n  - claude-opus-5-5\n  - gpt-6.2-sol\n'
const SIGNED_OUT = 'You are not authenticated.\n\nDefault model: default\n\nAvailable models:\n  * default (default)\n'
const LISTED = ['default', 'grok-4.7', 'composer-2.5', 'claude-opus-5-5', 'claude-opus-5', 'gpt-6.2-sol']

const tmp = (name: string): string => mkdtempSync(join(tmpdir(), `tucano-${name}-`))

describe('telling Grok Build from the Cursor CLI', () => {
  it.skipIf(process.platform === 'win32')('by where the command leads, with no need to run it', () => {
    const dir = tmp('gb')
    writeFileSync(join(dir, 'agent-host-2.0.31-macos-aarch64'), '')
    symlinkSync(join(dir, 'agent-host-2.0.31-macos-aarch64'), join(dir, 'agent-host'))
    symlinkSync(join(dir, 'agent-host'), join(dir, 'cursor-agent'))
    expect(isGrokBuild(join(dir, 'cursor-agent'))).toBe(true)
    const old = tmp('cu')
    writeFileSync(join(old, 'cursor-agent'), '')
    expect(isGrokBuild(join(old, 'cursor-agent'))).toBe(false)
    expect(isGrokBuild(join(old, 'gone'))).toBe(false)
    expect(isGrokBuild(undefined)).toBe(false)
  })

  it('by what the Windows launcher runs', () => {
    const dir = tmp('gbw')
    writeFileSync(join(dir, 'new.cmd'), '@echo off\r\nrem cursor-agent-host-switch\r\n"%USERPROFILE%\\.grok\\bin\\agent-host.exe" %*\r\n')
    writeFileSync(join(dir, 'old.cmd'), '@echo off\r\n"%~dp0versions\\2026.12.29\\node.exe" "%~dp0index.js" %*\r\n')
    expect(isGrokBuild(join(dir, 'new.cmd'))).toBe(true)
    expect(isGrokBuild(join(dir, 'old.cmd'))).toBe(false)
  })

  it('by its version, and goes back when the CLI does', () => {
    const bin = join(tmp('gbv'), 'cursor-agent')
    writeFileSync(bin, '')
    expect(versionSaysGrokBuild(bin, VERSION)).toBe(true)
    expect(isGrokBuild(bin)).toBe(true)
    expect(versionSaysGrokBuild(bin, '2026.12.29-c9d2c23')).toBe(false)
    expect(isGrokBuild(bin)).toBe(false)
  })
})

describe('the models agents already had', () => {
  it('finds the same one, with the effort its name carried', () => {
    const to = (m: string) => grokBuildModel(m, 'medium', LISTED)
    expect(to('auto')).toEqual({ model: 'default', effort: 'medium' })
    expect(to('composer-2.5')).toEqual({ model: 'composer-2.5', effort: 'medium' })
    expect(to('composer-2.5-fast')).toEqual({ model: 'composer-2.5', effort: 'medium' })
    expect(to('claude-opus-5-5-high')).toEqual({ model: 'claude-opus-5-5', effort: 'high' })
    expect(to('claude-opus-5-5-max-fast')).toEqual({ model: 'claude-opus-5-5', effort: 'xhigh' })
    expect(to('claude-opus-5-thinking-low-fast')).toEqual({ model: 'claude-opus-5', effort: 'low' })
    expect(to('gpt-6.2-sol[context=1m,effort=high,fast=false]')).toEqual({ model: 'gpt-6.2-sol', effort: 'high' })
  })
  it('never swaps in another model: one it lost goes as it is', () => {
    expect(grokBuildModel('gpt-5.3-codex-high', 'low', LISTED)).toEqual({ model: 'gpt-5.3-codex-high', effort: 'low' })
    expect(grokBuildModel('claude-opus-5-5-high', 'low', [])).toEqual({ model: 'claude-opus-5-5-high', effort: 'low' })
  })
})

it("takes a Cursor account for a plan, not for an API key that bills per token", () => {
  expect(grokLogin(SIGNED_IN)).toEqual({ loggedIn: true, plan: true })
  expect(grokLogin(SIGNED_OUT)).toEqual({ loggedIn: false, plan: false })
})

it('reads the model list when it comes in color', () => {
  expect(parseCursorModels('\x1b[2mAvailable models\x1b[22m\n\n\x1b[36mauto\x1b[39m \x1b[2m- Auto\x1b[22m\x1b[2m (default)\x1b[22m\n')).toEqual(['auto'])
})

describe.skipIf(process.platform === 'win32')('with a cursor-agent on PATH', () => {
  const before = { ...process.env }
  afterEach(() => {
    for (const k of ['PATH', 'HOME', 'GROK_HOME']) if (before[k] === undefined) delete process.env[k]
    else process.env[k] = before[k]
  })
  // A stand-in cursor-agent: a script that answers by its first argument.
  const cli = (body: string, grok: boolean): string => {
    const dir = tmp('cli')
    const file = join(dir, grok ? 'agent-host-2.0.31' : 'cursor-agent')
    writeFileSync(file, `#!/bin/sh\n${body}\n`)
    chmodSync(file, 0o755)
    if (grok) symlinkSync(file, join(dir, 'cursor-agent'))
    process.env['PATH'] = `${dir}:/usr/bin:/bin`
    return join(dir, 'cursor-agent')
  }
  const print = (s: string): string => `printf '%s' '${s}'`

  it('finds the account signed in to Grok Build, with its models', async () => {
    cli(`case "$1" in --version) ${print(VERSION)};; models) ${print(SIGNED_IN)};; *) exit 9;; esac`, true)
    const { status, models } = await detectCursor()
    expect(status).toMatchObject({ installed: true, loggedIn: true, grokBuild: true, version: '2.0.31', route: 'providers' })
    expect(models).toEqual(['default', 'grok-4.7', 'composer-2.5', 'claude-opus-5-5', 'gpt-6.2-sol'])
  })

  it('says to sign in again when the switch left the sign-in behind', async () => {
    cli(`case "$1" in --version) ${print(VERSION)};; models) ${print(SIGNED_OUT)};; esac`, true)
    const { status, models } = await detectCursor()
    expect(status).toMatchObject({ installed: true, loggedIn: false, grokBuild: true })
    expect(status.account).toContain('Grok Build')
    expect(models).toEqual([])
  })

  it("doesn't call a list that failed a missing sign-in", async () => {
    cli(`case "$1" in --version) echo 2026.12.29-c9d2c23;; status) echo '✓ Logged in as a@example.com';; models) echo 'Failed to load models: [unavailable] connect ECONNREFUSED' >&2; exit 1;; esac`, false)
    const { status } = await detectCursor()
    expect(status).toMatchObject({ loggedIn: false, noModels: true })
    expect(status.account).toContain('ECONNREFUSED')
  })

  it("checks with the login shell's variables, as a reply runs", async () => {
    cli(`case "$1" in --version) echo 2026.12.29-c9d2c23;; status) [ "$AGENT_CLI_CREDENTIAL_STORE" = file ] && echo 'Logged in as a@example.com' || echo 'Not logged in';; models) echo 'auto - Auto (default)';; esac`, false)
    expect((await detectCursor()).status.loggedIn).toBe(false)
    expect((await detectCursor(async () => ({ AGENT_CLI_CREDENTIAL_STORE: 'file', PATH: '/nowhere' }))).status.loggedIn).toBe(true)
  })

  const reply = async (bin: string, shell: NodeJS.ProcessEnv): Promise<EngineEvent[]> => {
    const engine = cursorEngine(() => bin, tmp('app'), async () => shell, () => LISTED)
    const out: EngineEvent[] = []
    for await (const ev of engine.run({ model: 'claude-opus-5-5-high', effort: 'low', system: 'You are Iris.', prompt: 'Hi', cwd: tmp('cwd'), signal: new AbortController().signal, mcpUrl: 'http://127.0.0.1:1/mcp/x' })) out.push(ev)
    return out
  }

  it("runs a reply with Grok's limits, the person's sign-in and the model's new name", async () => {
    const home = tmp('home')
    mkdirSync(join(home, '.grok'))
    writeFileSync(join(home, '.grok', 'auth.json'), '{}')
    const seen = join(home, 'seen')
    const bin = cli(`{ for a in "$@"; do echo "$a"; done; echo "auth=$GROK_AUTH_PATH"; } > '${seen}'\necho '{"type":"text","data":"ok"}'\necho '{"type":"end","stopReason":"end_turn","usage":{"input_tokens":1,"output_tokens":1}}'`, true)
    const out = await reply(bin, { GROK_HOME: join(home, '.grok') })
    expect(out.at(-1)).toMatchObject({ type: 'done', text: 'ok' })
    const args = readFileSync(seen, 'utf8').split('\n')
    expect(args[args.indexOf('--model') + 1]).toBe('claude-opus-5-5')
    expect(args[args.indexOf('--reasoning-effort') + 1]).toBe('high')
    expect(args[args.indexOf('--tools') + 1]).toBe('search_tool,use_tool')
    expect(args[args.indexOf('--disallowed-tools') + 1]).toContain('run_terminal_command')
    expect(args).toContain('Bash')
    expect(args).toContain(`auth=${join(home, '.grok', 'auth.json')}`)
    expect(args).not.toContain('--approve-mcps')
  })

  it('keeps no session there, and takes sessions again once the CLI is back to Cursor', () => {
    const grok = cli('exit 0', true)
    const cursor = cli('exit 0', false)
    let bin = grok
    const engine = cursorEngine(() => bin, tmp('app'))
    expect(engine.sessions).toBe(false)
    bin = cursor
    expect(engine.sessions).toBe(true)
  })

  it("never hands the Cursor CLI a way in to Grok, in case it's Grok Build unrecognized", async () => {
    const seen = join(tmp('seen'), 'env')
    const bin = cli(`env > '${seen}'\necho '{"type":"result","subtype":"success","is_error":false,"result":"ok","usage":{"inputTokens":1,"outputTokens":1}}'`, false)
    await reply(bin, { GROK_HOME: '/h/.grok', GROK_AUTH_PATH: '/h/.grok/auth.json', XAI_API_KEY: 'k' })
    expect(existsSync(seen)).toBe(true)
    expect(readFileSync(seen, 'utf8')).not.toMatch(/^(GROK_HOME|GROK_AUTH_PATH|XAI_API_KEY)=/m)
  })
})
