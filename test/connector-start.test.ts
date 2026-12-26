// A local connector started without npx (src/core/connector-start.ts): the real npx of this computer, with a
// registry of our own on 127.0.0.1 and a cache of its own, against the program started by itself.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConnectorManager } from '../src/core/connectors'
import { ConnectorStarts, type Known, type Start } from '../src/core/connector-start'
import { Db } from '../src/core/db'
import { plainCipher, Secrets } from '../src/core/secrets'

const isWin = process.platform === 'win32'

// Says what it was started with, then answers as a server with one tool, named after its version.
const SERVER = (version: string): string => `#!/usr/bin/env node
const fs = require('fs')
fs.appendFileSync(process.env.SAYS, JSON.stringify({ version: '${version}', file: __filename, args: process.argv.slice(2), node: process.execPath, cwd: process.cwd(), env: process.env }) + '\\n')
let text = ''
process.stdin.on('data', (d) => {
  text += d
  for (let i; (i = text.indexOf('\\n')) >= 0; ) {
    const m = JSON.parse(text.slice(0, i))
    text = text.slice(i + 1)
    const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 't', version: '1' } } : { tools: [{ name: 'v${version}', inputSchema: { type: 'object' } }] }
    if (m.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n')
  }
})
process.stdin.on('end', () => process.exit(0))
`

function tgz(files: Record<string, string>): Buffer {
  const blocks = Object.entries(files).flatMap(([name, text]) => {
    const head = Buffer.alloc(512)
    const put = (at: number, s: string): number => head.write(s, at, 'latin1')
    put(0, `package/${name}`), put(100, '0000755\0'), put(108, '0000000\0'), put(116, '0000000\0'), put(124, Buffer.byteLength(text).toString(8).padStart(11, '0') + '\0'), put(136, '00000000000\0'), put(148, '        '), put(156, '0'), put(257, 'ustar\x0000')
    put(148, head.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ')
    const body = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512)
    body.write(text)
    return [head, body]
  })
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
}

let dir: string
let db: Db
let secrets: Secrets
let connectors: ConnectorManager
let registry: Server
let url: string
let asked: string[]
let down: boolean
// name -> version -> the programs it has, each running the same file
let published: Record<string, Record<string, string[]>>

const env = (): Record<string, string> => ({ SAYS: join(dir, 'says'), HOME: join(dir, 'home'), npm_config_cache: join(dir, 'cache'), npm_config_registry: url, npm_config_prefix: join(dir, 'global'), npm_config_userconfig: join(dir, 'home', '.npmrc'), npm_config_update_notifier: 'false', SECRET: 'the connector’s own' })
const said = (): Record<string, unknown>[] => (existsSync(join(dir, 'says')) ? readFileSync(join(dir, 'says'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>) : [])
const add = (...args: string[]): Promise<string> => connectors.add({ name: 'Local', kind: 'stdio', command: 'npx', args, env: env() })
const FORMS: Record<string, string[]> = {
  'the usual one': ['-y', '@lab/echo', '--port', '1', 'a b', '$HOME "x"'],
  'a tag': ['--yes', '@lab/echo@latest'],
  'no -y, and arguments after --': ['@lab/echo', '--', '-y'],
  'a program of another name, of one package in two': ['-y', '-p', 'tools', '--package=@lab/echo', 'two', '-p', 'x']
}
const known = (id: string): Promise<Known | undefined> => secrets.getJson<Known>(`connector:${id}:start`)
const until = async (ok: () => unknown): Promise<void> => {
  for (let i = 0; i < 1500 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 20))
  expect(await ok()).toBeTruthy()
}
// Opened with its command, and npx asked about it, after what was known until then.
const learn = async (id: string, was?: Known): Promise<void> => {
  await connectors.settled()
  expect(connectors.get(id)?.status).toBe('connected')
  await until(async () => {
    const now = await known(id)
    return now?.npx && now.at !== was?.at
  })
}
// Started again as the app does, and what npm's registry heard of it.
const again = async (id: string): Promise<number> => {
  const before = asked.length
  await connectors.connect(id)
  expect(connectors.get(id)?.status).toBe('connected')
  return asked.length - before
}
// What npx installed, half gone: a file, or on Windows the package, since npx there doesn't put one missing file back.
const damage = async (id: string): Promise<void> => rmSync(join((await known(id))!.npx!.program, '..', '..', '@lab', 'echo', ...(isWin ? [] : ['cli.js'])), { recursive: true })
const toolsOf = (id: string): string[] => db.tools(id).map((t) => t.name)
const open = (more: object = {}): ConnectorManager => new ConnectorManager({ db, secrets, emit: () => {}, openUrl: () => {}, oauthCallbackUrl: () => '', firstLookMs: 1, ...more })

beforeEach(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'tucano-start-')))
  mkdirSync(join(dir, 'home'))
  mkdirSync(join(dir, 'global'))
  db = new Db(join(dir, 'test.db'))
  secrets = new Secrets(db, plainCipher)
  connectors = open()
  asked = []
  down = false
  published = { '@lab/echo': { '1.0.0': ['mcp-echo'] }, tools: { '2.0.0': ['one', 'two'] } }
  registry = createServer((q, r) => {
    const path = decodeURIComponent(q.url!).slice(1)
    asked.push(path)
    if (down) return void q.socket.destroy()
    const [name, file] = path.split('/-/')
    const versions = published[name!]
    if (!versions) return void r.writeHead(404).end('{}')
    const manifest = (v: string): object => ({ name, version: v, bin: Object.fromEntries(versions[v]!.map((b) => [b, 'cli.js'])) })
    if (file) {
      const v = file.replace(/^.*?(\d+\.\d+\.\d+)\.tgz$/, '$1')
      return void r.end(tgz({ 'package.json': JSON.stringify(manifest(v)), 'cli.js': SERVER(v) }))
    }
    const all = Object.fromEntries(Object.keys(versions).map((v) => [v, { ...manifest(v), dist: { tarball: `${url}${name}/-/${name!.split('/').at(-1)}-${v}.tgz` } }]))
    r.setHeader('content-type', 'application/json')
    r.end(JSON.stringify({ name, 'dist-tags': { latest: Object.keys(versions).at(-1) }, versions: all }))
  })
  await new Promise<void>((ok) => registry.listen(0, '127.0.0.1', ok))
  url = `http://127.0.0.1:${(registry.address() as AddressInfo).port}/`
})
afterEach(async () => {
  await connectors.closeAll()
  registry.closeAllConnections()
  registry.close()
  db.close()
})

// Each asks the real npx a few times, a second or more each on a slow computer.
describe('a connector added with npx', { timeout: 60_000 }, () => {
  it('starts the same program, with the same arguments, folder and variables, without npx', async () => {
    const ids = await Promise.all(Object.entries(FORMS).map(([name, args]) => connectors.add({ name, kind: 'stdio', command: 'npx', args, env: { ...env(), FORM: name } })))
    for (const id of ids) await learn(id)
    for (const id of ids) expect(await again(id)).toBe(0) // nothing asked of the registry
    for (const [i, [name, args]] of Object.entries(FORMS).entries()) {
      const starts = said().filter((s) => (s['env'] as Record<string, string>)['FORM'] === name)
      expect(starts).toHaveLength(2)
      expect(starts[1]).toEqual(starts[0]) // by npx, and by itself
      expect(connectors.get(ids[i]!)).toMatchObject({ command: 'npx', args }) // what the window shows and edits
    }
  })

  it('opens with no network', async () => {
    const id = await add('-y', '@lab/echo')
    await learn(id)
    await connectors.closeAll()
    down = true
    connectors = open()
    connectors.connectAll() // the app opened offline
    await connectors.settled()
    expect(connectors.get(id)?.status).toBe('connected')
    const { at } = (await known(id))!
    await connectors.reconnect(id)
    expect(connectors.get(id)?.status).toBe('connected')
    expect((await known(id))!.at).toBe(at) // npx says there is nothing newer, but only from its cache
  })

  it('gets a new version at the start after the one that found it, and at once from the button', async () => {
    const id = await add('-y', '@lab/echo')
    await learn(id)
    published['@lab/echo']!['1.0.1'] = ['mcp-echo']
    // A day later: the installed one starts, and npx is asked meanwhile, without touching what is running.
    const a = (await known(id))!
    await secrets.setJson(`connector:${id}:start`, { ...a, at: a.at - 25 * 3_600_000 })
    expect(await again(id)).toBe(0)
    expect(toolsOf(id)).toEqual(['v1.0.0'])
    await until(async () => (await known(id))?.newer)
    expect(JSON.parse(readFileSync(join(a.npx!.program, '..', '..', '@lab', 'echo', 'package.json'), 'utf8'))).toMatchObject({ version: '1.0.0' })
    expect(await again(id)).toBeGreaterThan(0)
    expect(toolsOf(id)).toEqual(['v1.0.1'])
    expect(await again(id)).toBe(0)
    expect(toolsOf(id)).toEqual(['v1.0.1'])

    published['@lab/echo']!['1.0.2'] = ['mcp-echo']
    await connectors.reconnect(id)
    expect(toolsOf(id)).toEqual(['v1.0.2'])
    // npx only installed them: what each was given is what npx gave the first.
    for (const s of said()) expect(s).toEqual({ ...said()[0], version: s['version'] })
  })

  it('starts what it has when the newer version found yesterday cannot be had today', async () => {
    const id = await add('-y', '@lab/echo')
    await learn(id)
    published['@lab/echo']!['1.0.1'] = ['mcp-echo']
    await secrets.setJson(`connector:${id}:start`, { ...(await known(id))!, at: 0 })
    await again(id)
    await until(async () => (await known(id))?.newer)
    down = true
    await again(id)
    await connectors.reconnect(id)
    expect(connectors.get(id)?.status).toBe('connected')
    expect(toolsOf(id)).toEqual(['v1.0.0'])
    down = false
    await again(id)
    expect(toolsOf(id)).toEqual(['v1.0.1'])
  })

  it('asks once a day, and never again for a fixed version', async () => {
    const [latest, fixed] = [await add('-y', '@lab/echo'), await add('-y', '@lab/echo@1.0.0')]
    await learn(latest)
    await learn(fixed)
    const before = asked.length
    for (const id of [latest, fixed]) await again(id)
    for (const id of [fixed, latest]) await secrets.setJson(`connector:${id}:start`, { ...(await known(id))!, at: 0 })
    expect(asked.length).toBe(before)
    for (const id of [fixed, latest]) await again(id)
    await until(async () => (await known(latest))!.at > 0) // one at a time: the other's would have come first
    expect((await known(fixed))!.at).toBe(0)
    expect(asked.length).toBe(before + 1)
  })

  it('goes through npx in the same start when what it installed is gone, half there or changed, or Node is another', async () => {
    const id = await add('-y', '@lab/echo')
    await learn(id)
    const a = (await known(id))!
    const installed = join(a.npx!.program, '..', '..')
    await damage(id)
    expect(await again(id)).toBeGreaterThan(0)
    await secrets.setJson(`connector:${id}:start`, undefined) // on Windows it was started, and failed: it would be a day before npx is asked again
    await again(id)
    await learn(id)
    const b = (await known(id))!
    utimesSync(join(installed, '.package-lock.json'), 1, 1) // written by another npx meanwhile
    expect(await again(id)).toBeGreaterThan(0)
    await learn(id, b)
    const c = (await known(id))!
    await secrets.setJson(`connector:${id}:start`, { ...c, npx: { ...c.npx!, node: 'the Node of last week' } })
    expect(await again(id)).toBeGreaterThan(0)
    await learn(id, c)
    rmSync(join(dir, 'cache'), { recursive: true, force: true }) // npm cache clean
    expect(await again(id)).toBeGreaterThan(0)
    expect(toolsOf(id)).toEqual(['v1.0.0'])
  })

  it('goes through npx when the program by itself does not open, and does not insist on it', async () => {
    const id = await add('-y', '@lab/echo')
    await learn(id)
    const a = (await known(id))!
    // It can't open with these variables: a server that needs something of npx's that this doesn't know.
    await secrets.setJson(`connector:${id}:start`, { ...a, npx: { ...a.npx!, env: { ...a.npx!.env, NODE_OPTIONS: '--no-such-option' } } })
    await again(id)
    expect((await known(id))!.npx).toBeUndefined()
    await again(id)
    expect(said()).toHaveLength(3) // by npx each time: the one that failed never got to say anything
  })

  it('opens when what is known of it cannot be read or saved', async () => {
    const id = await add('-y', '@lab/echo')
    await learn(id)
    await damage(id)
    const no = async (): Promise<never> => {
      throw new Error('the vault is closed')
    }
    const { setJson, getJson } = secrets
    secrets.setJson = no
    await again(id) // that it is gone isn't written down, and npx opens it
    secrets.getJson = <T>(key: string): Promise<T | undefined> => (key.endsWith(':start') ? no() : getJson.call(secrets, key) as Promise<T | undefined>)
    await again(id)
    Object.assign(secrets, { setJson, getJson })
  })

  it('leaves it to npx while there is a program of that name installed globally', async () => {
    published['tools']!['2.0.0'] = ['tools']
    const id = await add('-y', 'tools')
    await learn(id)
    expect(await again(id)).toBe(0)
    const bin = isWin ? join(dir, 'global') : join(dir, 'global', 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'tools'), '')
    const file = join(dir, 'global.js')
    writeFileSync(file, SERVER('9.9.9'))
    writeFileSync(join(bin, isWin ? 'tools.cmd' : 'tools'), isWin ? `@node "${file}" %*` : `#!/bin/sh\nexec node "${file}" "$@"\n`)
    chmodSync(join(bin, isWin ? 'tools.cmd' : 'tools'), 0o755)
    await again(id)
    expect(toolsOf(id)).toEqual(['v9.9.9'])
  })

  it('keeps nothing of a connector that was removed, and starts another command as it is written', async () => {
    const id = await add('-y', '@lab/echo')
    await learn(id)
    await connectors.update(id, { args: ['-y', '-p', '@lab/echo', 'mcp-echo'] })
    await connectors.settled()
    const n = asked.length
    await until(() => asked.length > n) // npx is being asked about it
    await connectors.remove(id)
    await learn(await add('-y', '@lab/echo')) // the next question: that one has ended
    expect(await known(id)).toBeUndefined()
  })
})

describe('what stays with npx and uvx', () => {
  const starts = (saved: Partial<Known>): ConnectorStarts => new ConnectorStarts({ getJson: async () => saved as never, setJson: async () => {} })
  const uvx = (command: string, ...args: string[]): Start => ({ command, args, env: { PATH: `/bin${delimiter}/usr/bin` } })
  // What was known of it, whatever it is asked with.
  const first = async (s: Start): Promise<Start> => {
    let of = ''
    await new ConnectorStarts({ getJson: async () => undefined, setJson: async (_k: string, v: unknown) => void (of = (v as Known).of) }).other('x', s, { ...s, known: true })
    return starts({ of, at: Date.now(), uvx: true }).first('x', s)
  }

  it.each([
    [['mcp-server-fetch'], ['--offline', 'mcp-server-fetch']],
    [['mcp-server-fetch@latest', '--x'], ['--offline', 'mcp-server-fetch@latest', '--x']],
    [['--from', 'mcp[cli]', '--with=tzdata', 'mcp', 'run'], ['--offline', '--from', 'mcp[cli]', '--with=tzdata', 'mcp', 'run']],
    [['-p', '3.12', 'mcp-server-git', '--offline'], ['--offline', '-p', '3.12', 'mcp-server-git', '--offline']]
  ])('uvx %j runs what it has', async (args, offline) => {
    expect((await first(uvx('/opt/bin/uvx', ...args))).args).toEqual(offline)
    expect((await first(uvx('uv', 'tool', 'run', ...args))).args).toEqual(['tool', 'run', ...offline])
  })

  it.each([
    ['uvx', ['mcp-server-git==1.2.3']],
    ['uvx', ['mcp-server-git@1.2.3']],
    ['uvx', ['--from', 'git+https://example.com/a/b', 'b']],
    ['uvx', ['--from', './here', 'b']],
    ['uvx', ['--with', '/a/folder', 'b']],
    ['uvx', ['--offline', 'b']],
    ['uvx', ['--refresh', 'b']],
    ['uvx', []],
    ['uv', ['run', 'server.py']],
    ['uv', ['--directory', '/a', 'run', 'b']],
    ['npx', ['-y', 'a@^1.2']],
    ['npx', ['-y', 'a@1']],
    ['npx', ['-y', 'github:a/b']],
    ['npx', ['-y', 'a/b']],
    ['npx', ['-y', 'https://example.com/a.tgz']],
    ['npx', ['-y', 'a.tgz']],
    ['npx', ['-y', '.']],
    ['npx', ['-y', './a']],
    ['npx', ['-y', 'a@npm:b@1.0.0']],
    ['npx', ['-c', 'a']],
    ['npx', ['-q', 'a']],
    ['npx', ['--registry=https://example.com', 'a']],
    ['npx', ['-p', 'a', '../b']],
    ['npx', ['-p', 'a']],
    ['npx', ['-y']],
    ['npx', []],
    ['npm', ['exec', '-y', '--', 'a']],
    ['pnpm', ['dlx', 'a']],
    ['bunx', ['a']],
    ['cmd', ['/c', 'npx', '-y', 'a']],
    ['node', ['npx']]
  ])('%s %j starts as it is written', async (command, args) => {
    const s = uvx(command, ...args)
    expect(await first(s)).toBe(s)
    const saves: string[] = []
    const none = new ConnectorStarts({ getJson: async () => undefined, setJson: async (k: string) => void saves.push(k) }, 1)
    await none.opened('x', s, s)
    await new Promise((r) => setTimeout(r, 5))
    expect(saves).toEqual([]) // and nobody is asked about it
  })
})

// A uvx of our own, which says what it was started with and does as `mode` says.
describe.skipIf(isWin)('a connector added with uvx', () => {
  let mode: string
  const calls = (): string[] => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [])
  const uvx = (how: string): void => writeFileSync(mode, how)

  beforeEach(() => {
    mode = join(dir, 'mode')
    uvx('ok')
    writeFileSync(join(dir, 'server.js'), SERVER('1.0.0'))
    writeFileSync(join(dir, 'uvx'), `#!/bin/sh\necho "$*" >> "${dir}/calls"\ncase "$(cat "${mode}") $*" in\n  "pruned --offline"*) exit 1 ;;\n  *" -c pass") exit 0 ;;\nesac\nexec node "${dir}/server.js" "$@"\n`)
    chmodSync(join(dir, 'uvx'), 0o755)
  })

  it('looks once a day, and runs what it has the other times', async () => {
    const id = await connectors.add({ name: 'Local', kind: 'stdio', command: join(dir, 'uvx'), args: ['mcp-server-time', '--tz', 'x'], env: env() })
    await connectors.settled()
    await until(async () => (await known(id))?.uvx)
    await again(id)
    await secrets.setJson(`connector:${id}:start`, { ...(await known(id))!, at: 0 })
    await again(id)
    await until(() => calls().length === 4)
    expect(calls()).toEqual(['mcp-server-time --tz x', '--offline mcp-server-time --tz x', '--offline mcp-server-time --tz x', '--from mcp-server-time python -c pass'])
    await until(async () => (await known(id))!.at > 0)
  })

  it('starts as written in the same start when its cache was pruned', async () => {
    const id = await connectors.add({ name: 'Local', kind: 'stdio', command: join(dir, 'uvx'), args: ['mcp-server-time'], env: env() })
    await connectors.settled()
    await until(async () => (await known(id))?.uvx)
    uvx('pruned')
    await again(id)
    expect(calls().slice(1)).toEqual(['--offline mcp-server-time', 'mcp-server-time'])
  })
})
