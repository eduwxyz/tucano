import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent, Conversation } from '../src/shared/types'
import { liveContext, systemPrompt } from '../src/core/context'
import { artifactKind, Computers, computerTools, linuxTools, MAX_EDIT_BYTES, stepFor } from '../src/core/computer'
import { Db } from '../src/core/db'
import { loginEnv, MacComputer, macPath } from '../src/core/mac'
import { maskResult } from '../src/core/runs'
import { plainCipher, Secrets } from '../src/core/secrets'
import { Vault } from '../src/core/vault'
import { systemName } from '../src/core/platform'

// This file drives real processes (python3, node, lsof, a port) the way the core tests drive the
// core, so it gets their deadline rather than the 5 s default: on GitHub's macOS runner the service
// test ran past 5 s while the machine was busy, and a starved worker isn't a failed test.
vi.setConfig({ testTimeout: process.platform === 'win32' ? 60_000 : 30_000 })

const agent = (extra: Partial<Agent> = {}): Agent => ({
  id: 'prod-0001',
  name: 'Produtora',
  handle: 'produtora',
  role: 'Vídeos',
  color: 'rose',
  instructions: '',
  modelId: 'opus',
  effort: 'high',
  limit: 1_000_000,
  used: 0,
  grants: {},
  memory: 'auto',
  computer: true,
  computerKind: 'mac',
  archived: false,
  ...extra
})
const text = (r: { content: unknown[] }): string => (r.content[0] as { text: string }).text
// On Windows commands run in Git Bash: `pwd -W` prints C:/… where the Mac's pwd prints /Users/….
const win = process.platform === 'win32'
const PWD = win ? 'pwd -W' : 'pwd'
const slashes = (p: string): string => (win ? p.replace(/\\/g, '/') : p)
const freePort = (): Promise<number> =>
  new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number }
      s.close(() => resolve(port))
    })
  })

describe('what a shown file is', () => {
  it('videos play in the side panel; code and text open as text', () => {
    expect(['a.mp4', 'b.MOV', 'c.webm', 'd.m4v'].map(artifactKind)).toEqual(['video', 'video', 'video', 'video'])
    expect(artifactKind('falas.py')).toBe('text')
  })
})

describe('paths on the Mac', () => {
  it('resolves ~, absolute and relative paths', () => {
    const w = join(tmpdir(), 'w')
    const hosts = win ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts'
    expect(macPath('~/x/y.txt', w)).toBe(join(homedir(), 'x/y.txt'))
    expect(macPath(hosts, w)).toBe(hosts)
    expect(macPath('a/../b.txt', w)).toBe(join(w, 'b.txt'))
  })
})

describe('an agent whose computer is this Mac', () => {
  let db: Db
  let dataDir: string
  let work: string
  let mac: MacComputer
  const ctx = { conversationId: 'c1', messageId: 'm1' }

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'ad-mac-'))
    db = new Db(join(dataDir, 'test.db'))
    db.saveAgent(agent())
    db.createConversation({ id: 'c1', kind: 'channel', name: 'conteudo', members: ['prod-0001'] })
    // Windows needs its own PATH (Git Bash, node) and SystemRoot for anything to start.
    const base = win ? { PATH: process.env['PATH'], SystemRoot: process.env['SystemRoot'] } : { PATH: process.env['PATH'] ?? '/usr/bin:/bin' }
    mac = new MacComputer({ db, dataDir, emit: () => {}, env: async () => ({ ...base, HOME: homedir(), FROM_SHELL: 'sim' }) })
    mkdirSync(mac.folder('prod-0001'), { recursive: true })
    work = realpathSync(mac.folder('prod-0001'))
  })
  afterEach(async () => {
    await mac.stopAll('prod-0001')
  })

  it('runs commands in its own folder, with the shell environment only', async () => {
    const me = db.agent('prod-0001')!
    process.env['TUCANO_SEGREDO'] = 'nao-pode-vazar'
    const r = await mac.call(me, 'bash', { command: `${PWD}; echo "$FROM_SHELL"; echo "x\${TUCANO_SEGREDO}x"` }, ctx)
    delete process.env['TUCANO_SEGREDO']
    expect(text(r.result)).toContain(`${slashes(work)}\nsim\nxx`)
  })

  it('stops a command at its time limit, with its children', async () => {
    const t0 = Date.now()
    const r = await mac.call(db.agent('prod-0001')!, 'bash', { command: 'sleep 30 & sleep 30; echo nunca', timeout_seconds: 1 }, ctx)
    expect(Date.now() - t0).toBeLessThan(8000)
    expect(r.result.isError).toBe(true)
    expect(text(r.result)).toContain('passou de 1 s')
  })

  it('reads, writes and edits real files', async () => {
    const me = db.agent('prod-0001')!
    await mac.call(me, 'write_file', { path: 'falas.py', content: 'FALAS = {"e1": 1}\n' }, ctx)
    expect(readFileSync(join(work, 'falas.py'), 'utf8')).toBe('FALAS = {"e1": 1}\n')
    const ed = await mac.call(me, 'edit_file', { path: join(work, 'falas.py'), old_text: '"e1": 1', new_text: '"e1": 2' }, ctx)
    expect(text(ed.result)).toContain('1 troca')
    expect(text((await mac.call(me, 'read_file', { path: 'falas.py' }, ctx)).result)).toBe('FALAS = {"e1": 2}\n')
    writeFileSync(join(work, 'bin.dat'), Buffer.from([0, 1, 2]))
    expect((await mac.call(me, 'read_file', { path: 'bin.dat' }, ctx)).result.isError).toBe(true)
  })

  // edit_file used to write back what read_file returns, which is cut at 200,000 characters for the
  // model: everything past it was lost, and the agent was told the edit went fine.
  it('edits a file longer than what read_file returns, and keeps the rest of it', async () => {
    const me = db.agent('prod-0001')!
    const lines = Array.from({ length: 12_000 }, (_, i) => `const linha_${i} = 'ação número ${i}'`)
    const file = join(work, 'grande.ts')
    writeFileSync(file, lines.join('\n'))
    const seen = text((await mac.call(me, 'read_file', { path: 'grande.ts' }, ctx)).result)
    expect(seen).toContain('arquivo cortado') // what the model reads is still cut
    for (const [at, to] of [[3, 'começo'], [11_990, 'fim']] as const) {
      const r = await mac.call(me, 'edit_file', { path: 'grande.ts', old_text: lines[at], new_text: `// ${to} $& $1` }, ctx)
      expect(r.result.isError).toBeFalsy()
      lines[at] = `// ${to} $& $1`
    }
    expect(readFileSync(file, 'utf8')).toBe(lines.join('\n'))
  })

  it('refuses to edit what it would spoil, and leaves the file as it was', async () => {
    const me = db.agent('prod-0001')!
    const cases: [string, Buffer, RegExp][] = [
      ['latin1.txt', Buffer.from('preço da ação\ntotal: 1\n', 'latin1'), /UTF-8/],
      ['enorme.log', Buffer.alloc(MAX_EDIT_BYTES + 1, 'total: 1\n'), /10 MB/],
      ['bin.dat', Buffer.from('total: 1\0'), /binário/]
    ]
    for (const [name, data, why] of cases) {
      writeFileSync(join(work, name), data)
      const r = await mac.call(me, 'edit_file', { path: name, old_text: 'total: 1', new_text: 'total: 2', replace_all: true }, ctx)
      expect(r.result.isError).toBe(true)
      expect(text(r.result)).toMatch(why)
      expect(readFileSync(join(work, name)).equals(data)).toBe(true)
    }
    expect((await mac.call(me, 'edit_file', { path: 'nao-existe.txt', old_text: 'a', new_text: 'b' }, ctx)).result.isError).toBe(true)
    expect((await mac.call(me, 'edit_file', { path: '.', old_text: 'a', new_text: 'b' }, ctx)).result.isError).toBe(true)
  })

  it('shows a file in the chat as an artifact', async () => {
    writeFileSync(join(work, 'grade.md'), '# Grade\n')
    const r = await mac.call(db.agent('prod-0001')!, 'show_file', { path: 'grade.md', title: 'A grade' }, ctx)
    expect(r.artifact).toMatchObject({ kind: 'markdown', title: 'A grade', source: join(mac.folder('prod-0001'), 'grade.md') })
    expect(existsSync(join(dataDir, 'artifacts', r.artifact!.id, 'grade.md'))).toBe(true)
  })

  it("a file it shows carries none of the Cofre's values: a text one masked, a binary one refused", async () => {
    const vault = new Vault({ db, secrets: new Secrets(db, plainCipher) })
    await vault.save({ id: 'owner', admin: true, team: false }, { name: 'API_KEY', value: 'tk_test_0123456789abcdef', agents: ['prod-0001'], approve: false })
    await vault.warm('prod-0001')
    const guarded = new MacComputer({ db, dataDir, emit: () => {}, secrets: (id) => vault.openedFor(id) })
    const me = db.agent('prod-0001')!
    writeFileSync(join(work, '.env'), 'API_KEY=tk_test_0123456789abcdef\nDEBUG=1\n')
    const shown = await guarded.call(me, 'show_file', { path: '.env' }, ctx)
    expect(shown.result.isError).toBeFalsy()
    const kept = readFileSync(join(dataDir, 'artifacts', shown.artifact!.id, '.env'), 'utf8')
    expect(kept).toBe('API_KEY=[cofre:API_KEY]\nDEBUG=1\n')
    expect(shown.artifact!.size).toBe(Buffer.byteLength(kept))
    // What it reads still comes back masked, as runs.ts passes every result through the Cofre.
    const read = await guarded.call(me, 'read_file', { path: '.env' }, ctx)
    expect(text(maskResult(read.result, (t) => vault.mask('prod-0001', t)))).not.toContain('tk_test_0123456789abcdef')
    // A binary file can't be masked without breaking it: refused, naming the key.
    writeFileSync(join(work, 'dump.bin'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from('tk_test_0123456789abcdef'), Buffer.from([0])]))
    const refused = await guarded.call(me, 'show_file', { path: 'dump.bin' }, ctx)
    expect(refused.result.isError).toBe(true)
    expect(text(refused.result)).toContain('[cofre:API_KEY]')
    expect(refused.artifact).toBeUndefined()
  })

  it('an image it shows comes back to it too, so it can check it', async () => {
    writeFileSync(join(work, 'grade.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))
    const r = await mac.call(db.agent('prod-0001')!, 'show_file', { path: 'grade.jpg' }, ctx)
    expect(r.artifact?.kind).toBe('image')
    expect(r.result.content[0]).toMatchObject({ type: 'image', mimeType: 'image/jpeg', data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64') })
    expect((r.result.content[1] as { text: string }).text).toContain('pra você conferir')
  })

  it('keeps a service running on a Mac port, and stops it with its children', async () => {
    const me = db.agent('prod-0001')!
    const port = await freePort()
    // python3 on Windows is often the Store's placeholder; node is always there when the tests run.
    const server = win ? `exec node -e "require('http').createServer((q, r) => r.end('ok')).listen(${port}, '127.0.0.1')"` : `exec python3 -m http.server ${port} --bind 127.0.0.1`
    const r = await mac.call(me, 'start_service', { name: 'previa', command: server, port }, ctx)
    expect(r.result.isError).toBeFalsy()
    expect(r.service).toBe('previa')
    expect(mac.services('prod-0001')).toMatchObject([{ name: 'previa', running: true, url: `http://127.0.0.1:${port}` }])
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200)
    await mac.call(me, 'stop_service', { name: 'previa' }, ctx)
    expect(mac.services('prod-0001')).toEqual([])
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
    expect(text((await mac.call(me, 'start_service', { name: 'x', command: 'true', port: 47_718 }, ctx)).result)).toContain('não serve')
  })

  it('Computers sends a Mac agent here and never starts a container for it', async () => {
    const computers = new Computers({ db, dataDir, emit: () => {} })
    const me = db.agent('prod-0001')!
    await computers.ensure(me.id) // no docker involved
    expect(computers.info(me)).toMatchObject({ state: 'running', kind: 'mac' })
    const r = await computers.call(me, 'bash', { command: PWD }, ctx)
    expect(text(r.result)).toContain(slashes(work))
  })

  it('describes this computer and its system in the tools, the steps and the prompt', () => {
    const me = db.agent('prod-0001')!
    expect(computerTools(me).map((t) => t.name)).toEqual(linuxTools().map((t) => t.name))
    expect(computerTools(me).find((t) => t.name === 'bash')!.description).toContain(`computador do usuário (${systemName()}`)
    expect(computerTools({ computerKind: 'linux' })).toEqual(linuxTools())
    expect(stepFor('read_file', { path: 'falas.py' }, true).detail).toBe('falas.py')
    expect(stepFor('read_file', { path: 'falas.py' }).detail).toBe('/work/falas.py')
    const conv: Conversation = db.conversation('c1')!
    const prompt = systemPrompt({ agent: me, settings: { workspaceName: 'Edu', context: '' }, conversation: conv, peers: [], hasComputer: true, macFolder: work })
    expect(prompt).toContain(`## Seu computador: o computador de Edu (${systemName()})`)
    // On Windows nothing the model reads about this computer may call it a Mac, and it's told which shell bash opens.
    if (win) for (const t of computerTools(me)) expect(t.description).not.toMatch(/\bMac\b/)
    if (win) expect(prompt).not.toMatch(/\bMac\b/)
    if (win) expect(prompt).toMatch(/Git Bash|cmd\.exe/)
    expect(prompt).toContain(`Eles começam em ${work} (sua pasta de trabalho)`)
    // The person's own things (a screenshot just taken on the Desktop) aren't the agent's to look through unasked.
    expect(prompt).toContain('não abra nem liste por conta própria o que é pessoal dele (Mesa, Downloads, Documentos, prints de tela, fotos)')
    expect(prompt).not.toContain('A pasta de trabalho é /work')
    const off = liveContext({ settings: { workspaceName: 'Edu', context: '' }, offline: ['Linear'] })
    expect(off).toContain('Você tem acesso a Linear, mas ele está desconectado agora')
  })
})

describe("the user's shell environment", () => {
  it('comes from a clean login shell, without the app process variables', async () => {
    process.env['TUCANO_SEGREDO'] = 'nao-pode-vazar'
    const env = await loginEnv()
    delete process.env['TUCANO_SEGREDO']
    // Windows spells it Path, with C:\… directories.
    const path = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1]
    // Windows doesn't care how a directory is spelled, and this machine's PATH says C:\WINDOWS
    // while another says C:\Windows: compared without case, the check holds on both.
    // The directories differ between systems (NixOS has no /usr/bin on the login PATH);
    // what matters is that the login shell, not the app's own environment, set the PATH.
    expect(win ? (path ?? '').toLowerCase() : path).toContain(win ? 'c:\\windows' : '/bin')
    expect(env['HOME']).toBe(homedir())
    expect(env['TUCANO_SEGREDO']).toBeUndefined()
  }, 20_000)
})
