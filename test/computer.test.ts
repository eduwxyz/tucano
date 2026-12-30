import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Agent, EngineId, Settings } from '../src/shared/types'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { artifactKind, checkFolder, clipOutput, Computers, containerPath, fileText, folderName, formatExec, HARDENING, hostUrl, lentProblem, lentWhereTheyAre, listening, MAX_EDIT_BYTES, mountArgs, stepFor } from '../src/core/computer'
import { Db } from '../src/core/db'
import { fakeEngine } from '../src/core/engines/fake'
import type { Engine } from '../src/core/engines/types'
import { Gateway } from '../src/core/gateway'
import { Runner } from '../src/core/runs'
import { L } from '../src/shared/lang'
import { keptAt, longAt } from './helpers/cuts'

describe('helpers', () => {
  it('clips long output keeping the end', () => {
    const out = clipOutput('a'.repeat(100) + 'FIM', 50)
    expect(out.length).toBeLessThan(120)
    expect(out.endsWith('FIM')).toBe(true)
    expect(out).toContain('cortados')
  })

  it('leaves an emoji out whole on both sides of the cut, and says how much was left out', () => {
    const tails = [38, 39, 40].map((n) => `😀${'y'.repeat(n)}`)
    const tailsKept = [`😀${'y'.repeat(38)}`, 'y'.repeat(39), 'y'.repeat(40)]
    const headsKept = keptAt(10)
    for (const [i, head] of longAt(10).entries()) {
      for (const [j, tail] of tails.entries()) {
        const text = `${head}${'z'.repeat(100)}${tail}`
        const left = text.length - headsKept[i]!.length - tailsKept[j]!.length
        expect(clipOutput(text, 50)).toBe(`${headsKept[i]}\n${L('core.computer.textcountCharactersCut', { textCount: left })}\n${tailsKept[j]}`)
      }
    }
  })

  it('cuts a long file, and the command a step shows, with no half of an emoji', () => {
    expect(longAt(50).map((text) => fileText(text, 50).split('\n')[0])).toStrictEqual(keptAt(50))
    expect(longAt(140).map((command) => stepFor('bash', { command }).detail)).toStrictEqual(keptAt(140).map((kept) => `${kept}…`))
  })

  it('formats a command result, and says when it timed out', () => {
    expect(formatExec({ code: 0, stdout: 'oi\n', stderr: '' }, 120)).toBe('exit code 0\n--- stdout ---\noi')
    expect(formatExec({ code: 124, stdout: '', stderr: '' }, 5)).toContain('passou de 5 s')
    expect(formatExec({ code: 1, stdout: '', stderr: '\u001b[31merro\u001b[0m' }, 5)).toBe('exit code 1\n--- stderr ---\nerro')
  })

  it('resolves paths inside the computer', () => {
    expect(containerPath('app/index.js')).toBe('/work/app/index.js')
    expect(containerPath('/work/../etc/passwd')).toBe('/etc/passwd')
  })

  it('reads listening sockets from /proc/net/tcp', () => {
    const header = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n'
    const all = `${header}   0: 00000000:1F40 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1`
    const loop = `${header}   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 1`
    const conn = `${header}   0: 0100007F:1F40 0100007F:A000 01 00000000:00000000 00:00000000 00000000     0        0 1`
    expect(listening(all, 8000)).toBe('all')
    expect(listening(loop, 8080)).toBe('loopback')
    expect(listening(conn, 8000)).toBeNull() // established, not listening
    expect(listening(`${header}   0: 00000000000000000000000000000000:1538 00000000000000000000000000000000:0000 0A 0`, 5432)).toBe('all')
  })

  it('maps localhost URLs to the ports published on the Mac', () => {
    expect(hostUrl('http://localhost:5173/dash?x=1', { 5173: 55001 })).toBe('http://127.0.0.1:55001/dash?x=1')
    expect(hostUrl('https://example.com/', {})).toBe('https://example.com/')
    expect(hostUrl('http://localhost:9999', { 5173: 1 })).toHaveProperty('error')
    expect(hostUrl('file:///etc/passwd', {})).toHaveProperty('error')
  })

  it('knows how to show each kind of file', () => {
    expect(artifactKind('print.PNG')).toBe('image')
    expect(artifactKind('relatorio.md')).toBe('markdown')
    expect(artifactKind('vendas.csv')).toBe('csv')
    expect(artifactKind('app.zip')).toBe('file')
  })
})

describe('lent folders', () => {
  it.runIf(process.platform !== 'win32')('are checked again when the computer starts: a folder swapped for a link, or gone, stops it', () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'ad-home-')))
    mkdirSync(join(home, 'projetos/app'), { recursive: true })
    mkdirSync(join(home, '.ssh'))
    const dataDir = join(home, 'dados')
    const lent = [{ name: 'app', path: join(home, 'projetos/app'), readOnly: false }]
    expect(lentProblem(lent, { home, dataDir })).toBeNull()
    // The lent folder, moved away and replaced by a link to the keys.
    renameSync(join(home, 'projetos/app'), join(home, 'projetos/old'))
    symlinkSync(join(home, '.ssh'), join(home, 'projetos/app'))
    expect(lentProblem(lent, { home, dataDir })).toMatch(/credenciais/)
    // A link to another project folder is still not the folder that was lent.
    mkdirSync(join(home, 'projetos/outro'))
    execFileSync('rm', [join(home, 'projetos/app')])
    symlinkSync(join(home, 'projetos/outro'), join(home, 'projetos/app'))
    expect(lentProblem(lent, { home, dataDir })).toMatch(/Devolva essa pasta/)
    execFileSync('rm', [join(home, 'projetos/app')])
    expect(lentProblem(lent, { home, dataDir })).toMatch(/não existe/)
  })

  it.runIf(process.platform !== 'win32')('one lent through a link before the check existed is kept as where it leads, once, and passes from then on', () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'ad-home-')))
    mkdirSync(join(home, 'discos/externo/app'), { recursive: true })
    mkdirSync(join(home, 'projetos/direto'), { recursive: true })
    mkdirSync(join(home, '.ssh'))
    symlinkSync(join(home, 'discos/externo'), join(home, 'trabalho')) // ~/trabalho leads to another place
    symlinkSync(join(home, '.ssh'), join(home, 'projetos/chaves'))
    const dataDir = join(home, 'dados')
    const lent = [
      { name: 'app', path: join(home, 'trabalho/app'), readOnly: false },
      { name: 'direto', path: join(home, 'projetos/direto'), readOnly: true },
      { name: 'chaves', path: join(home, 'projetos/chaves'), readOnly: false },
      { name: 'sumiu', path: join(home, 'projetos/sumiu'), readOnly: false }
    ]
    expect(lentProblem(lent.slice(0, 1), { home, dataDir })).toMatch(/Devolva essa pasta/) // what the check alone would say
    const kept = lentWhereTheyAre(lent, { home, dataDir })
    expect(kept[0]).toEqual({ name: 'app', path: join(home, 'discos/externo/app'), readOnly: false })
    expect(kept[1]).toEqual(lent[1]) // already where it is
    expect(kept[2]).toEqual(lent[2]) // leads to what can't be lent: left as it is, for the check to refuse
    expect(kept[3]).toEqual(lent[3]) // gone: left as it is too
    expect(lentProblem(kept.slice(0, 2), { home, dataDir })).toBeNull()
    expect(lentProblem(kept.slice(2, 3), { home, dataDir })).toMatch(/credenciais/)
  })

  it('lends only project folders inside home: not home itself, Library, hidden folders or the app data', () => {
    const home = mkdtempSync(join(tmpdir(), 'ad-home-'))
    for (const d of ['projetos/app/.dados', 'Library/Keychains', '.ssh', 'Library/Application Support/Tucano']) mkdirSync(join(home, d), { recursive: true })
    writeFileSync(join(home, 'arquivo.txt'), '')
    const dataDir = join(home, 'Library/Application Support/Tucano')
    const check = (p: string): string | null => checkFolder(join(home, p), { home, dataDir })
    expect(check('projetos/app')).toBeNull()
    expect(check('')).toMatch(/dentro da sua pasta/)
    expect(check('Library/Keychains')).toMatch(/credenciais/)
    expect(check('.ssh')).toMatch(/credenciais/)
    expect(check('arquivo.txt')).toMatch(/não é uma pasta/)
    expect(check('nada')).toMatch(/não existe/)
    expect(checkFolder(tmpdir(), { home, dataDir })).toMatch(/dentro da sua pasta/)
    expect(checkFolder(join(home, 'projetos'), { home, dataDir: join(home, 'projetos/app/.dados') })).toMatch(/dados do próprio/)
    // Named: the refusal says which folder, as ~/… (~\… on Windows), so a wrong pick in the dialog is plain.
    expect(checkFolder(join(home, '.ssh'), { home, dataDir, named: true })).toMatch(new RegExp(`^~\\${sep}\\.ssh: .*credenciais`))
    expect(checkFolder(home, { home, dataDir, named: true })).toMatch(/^~: .*dentro da sua pasta/)
    expect(checkFolder(join(home, 'projetos/app'), { home, dataDir, named: true })).toBeNull()
  })

  it('names each folder after itself, safely and without repeats', () => {
    expect(folderName('/Users/edu/Documents/Meu Projeto', [])).toBe('meu-projeto')
    expect(folderName('/Users/edu/a/app', ['app'])).toBe('app-2')
    expect(folderName('/Users/edu/.coisa', [])).toBe('coisa')
  })

  it("gives Linux its own node_modules and .venv, never the Mac's, and mounts read-only when asked", () => {
    const has = (p: string): boolean => p.endsWith(join('/py', '.venv'))
    expect(mountArgs('c', [{ name: 'app', path: '/m/app', readOnly: false }], has)).toEqual(['-v', '/m/app:/projetos/app', '-v', 'c-app-node_modules:/projetos/app/node_modules'])
    expect(mountArgs('c', [{ name: 'py', path: '/m/py', readOnly: false }], has)).toContain('c-py-venv:/projetos/py/.venv')
    expect(mountArgs('c', [{ name: 'ro', path: '/m/ro', readOnly: true }], has)).toEqual(['-v', '/m/ro:/projetos/ro:ro'])
  })

  it('limits every computer without taking from root what apt and lent folders need', () => {
    expect(HARDENING).toContain('no-new-privileges')
    expect(HARDENING).toContain('--pids-limit')
    for (const cap of ['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETUID', 'SETGID', 'ALL']) expect(HARDENING).not.toContain(cap)
  })
})

// edit_file inside the computer, with a `docker` that runs the command right here: the whole path from
// the tool to the file, on every machine with bash, Docker or not.
describe.skipIf(process.platform === 'win32')('editing a file inside the computer', () => {
  let dir: string
  let path: string | undefined
  let computers: Computers
  const edit = async (file: string, oldText: string, newText: string, all = false): Promise<{ text: string; isError: boolean }> => {
    const r = await (computers as unknown as { editFile(id: string, a: Record<string, unknown>): Promise<CallToolResult> }).editFile('ana', { path: file, old_text: oldText, new_text: newText, replace_all: all })
    return { text: (r.content[0] as { text: string }).text, isError: !!r.isError }
  }

  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'ad-edit-')))
    // `docker exec … timeout -k 5 30 bash -lc <command>`: what comes after the time limit runs here.
    writeFileSync(join(dir, 'docker'), '#!/bin/bash\nwhile [ "$1" != "timeout" ]; do shift; [ $# -eq 0 ] && exit 1; done\nshift 4\nshift 2\nexec bash -c "$1"\n', { mode: 0o755 })
    path = process.env['PATH']
    process.env['PATH'] = `${dir}:${path}`
    computers = new Computers({ db: new Db(join(dir, 'test.db')), dataDir: dir, emit: () => {} })
    ;(computers as unknown as { hostOwner(): Promise<null> }).hostOwner = async () => null
  })
  afterAll(() => {
    process.env['PATH'] = path
  })

  it('keeps the rest of a file longer than what read_file returns', async () => {
    const lines = Array.from({ length: 60_000 }, (_, i) => `const linha_${i} = 'ação número ${i}'`) // past the 2 MB a command's output keeps, too
    const file = join(dir, "grande d'água.ts")
    writeFileSync(file, lines.join('\n'))
    expect((await edit(file, lines[59_990]!, 'fim $&')).isError).toBe(false)
    lines[59_990] = 'fim $&'
    expect(readFileSync(file, 'utf8')).toBe(lines.join('\n'))
  })

  it('refuses what it would spoil, and leaves the file as it was', async () => {
    const cases: [string, Buffer, RegExp][] = [
      ['latin1.txt', Buffer.from('preço da ação\ntotal: 1\n', 'latin1'), /UTF-8/],
      ['enorme.log', Buffer.alloc(MAX_EDIT_BYTES + 1, 'total: 1\n'), /10 MB/],
      ['bin.dat', Buffer.from('total: 1\0'), /binário/],
      ['vazio.txt', Buffer.alloc(0), /não está no arquivo/]
    ]
    for (const [name, data, why] of cases) {
      const file = join(dir, name)
      writeFileSync(file, data)
      const r = await edit(file, 'total: 1', 'total: 2', true)
      expect(r.isError).toBe(true)
      expect(r.text).toMatch(why)
      expect(readFileSync(file).equals(data)).toBe(true)
    }
    expect((await edit(join(dir, 'nao-existe.txt'), 'a', 'b')).isError).toBe(true)
    expect(existsSync(join(dir, 'nao-existe.txt'))).toBe(false)
    expect((await edit(dir, 'a', 'b')).text).toContain('é uma pasta')
  })
})

// The rest needs Docker running and the base image; skipped otherwise.
const hasDocker = ((): boolean => {
  try {
    execFileSync('docker', ['image', 'inspect', 'node:22-bookworm'], { stdio: 'ignore', timeout: 10_000 })
    return true
  } catch {
    return false
  }
})()

describe.skipIf(!hasDocker)('computer (Docker)', () => {
  const ready = { installed: true, loggedIn: true }
  const settings: Settings = { workspaceName: 'Edu', context: '', engines: { claude: ready, codex: ready, opencode: ready, pi: ready, antigravity: ready, cursor: ready, grok: ready, cline: ready, hermes: ready, endpoint: ready, copilot: ready, dsh: ready }, routerModel: 'haiku', memoryModel: 'haiku', memoryLearning: 'approve', defaultLimit: 1000, approvalTtlHours: 24, theme: 'system', language: 'pt' }
  const agent = (id: string, handle: string, computer: boolean): Agent => ({
    id, name: handle, handle, role: '', color: 'sky', instructions: '', modelId: 'sonnet', effort: 'low', limit: 1_000_000, used: 0, grants: {}, memory: 'read', computer, archived: false
  })
  const ctx = { conversationId: 'd1', messageId: 'm1' }
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  let dataDir: string
  let db: Db
  let computers: Computers
  let lia: Agent
  const shots: string[] = []

  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'ad-computer-'))
    db = new Db(join(dataDir, 'test.db'))
    lia = agent('c0ffee00-0000-4000-8000-000000000001', 'lia', true)
    db.saveAgent(lia)
    db.saveAgent(agent('c0ffee00-0000-4000-8000-000000000002', 'theo', false))
    db.createConversation({ id: 'd1', kind: 'dm', name: lia.id, members: [lia.id] })
    db.createConversation({ id: 'd2', kind: 'dm', name: 'c0ffee00-0000-4000-8000-000000000002', members: ['c0ffee00-0000-4000-8000-000000000002'] })
    // A folder can only be lent from home, and a Mac's temporary folder is outside it: the test that lends
    // one failed whenever Docker was on. Here the run's temporary folder stands for home.
    computers = new Computers({ db, dataDir, home: tmpdir(), emit: () => {}, shoot: async (o) => (shots.push(o.url), PNG) })
    await computers.ensure(lia.id)
  }, 300_000)

  afterAll(async () => {
    await computers?.erase(lia.id)
  }, 60_000)

  const run = async (name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> => {
    const out = await computers.call(lia, name, args, ctx)
    const text = out.result.content.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
    return { text, isError: !!out.result.isError }
  }
  const artifactFile = (id: string): string => {
    const a = db.artifacts().find((x) => x.id === id)!
    return readFileSync(join(dataDir, 'artifacts', a.id, a.name), 'utf8')
  }

  it('makes the computer with its limits, and root still installs packages', async () => {
    const config = JSON.parse(execFileSync('docker', ['inspect', '-f', '{{json .HostConfig}}', computers.name(lia.id)], { encoding: 'utf8' })) as { SecurityOpt: string[]; PidsLimit: number; CapDrop: string[] }
    expect(config.SecurityOpt).toContain('no-new-privileges')
    expect(config.PidsLimit).toBe(2048)
    expect(config.CapDrop.map((c) => c.replace(/^CAP_/, '')).sort()).toEqual(['AUDIT_WRITE', 'MKNOD', 'NET_RAW'])
    expect((await run('bash', { command: 'apt-get update -qq && apt-get install -y -qq jq >/dev/null && jq --version' })).text).toMatch(/jq-1\./)
  }, 180_000)

  it('runs commands as root in a Linux box', async () => {
    const r = await run('bash', { command: 'uname -s && whoami && pwd && node --version && python3 --version' })
    expect(r.isError).toBe(false)
    expect(r.text).toMatch(/Linux\nroot\n\/work\nv22\./)
    expect((await run('bash', { command: 'exit 3' })).isError).toBe(true)
    expect((await run('bash', { command: 'sleep 5', timeout_seconds: 1 })).text).toContain('passou de 1 s')
  }, 60_000)

  it('writes, reads and edits files, which land in /work on the Mac', async () => {
    expect((await run('write_file', { path: 'notas/a.txt', content: 'um\ndois\n' })).isError).toBe(false)
    expect((await run('edit_file', { path: 'notas/a.txt', old_text: 'dois', new_text: 'três' })).isError).toBe(false)
    expect((await run('read_file', { path: '/work/notas/a.txt' })).text).toBe('um\ntrês\n')
    expect(readFileSync(join(computers.folder(lia.id), 'notas/a.txt'), 'utf8')).toBe('um\ntrês\n')
    expect((await run('edit_file', { path: 'notas/a.txt', old_text: 'nada', new_text: 'x' })).isError).toBe(true)
    const big = Array.from({ length: 60_000 }, (_, i) => `linha ${i}: ação`).join('\n')
    expect((await run('write_file', { path: 'notas/grande.txt', content: big })).isError).toBe(false)
    expect((await run('edit_file', { path: 'notas/grande.txt', old_text: 'linha 59999: ação', new_text: 'fim' })).isError).toBe(false)
    expect(readFileSync(join(computers.folder(lia.id), 'notas/grande.txt'), 'utf8')).toBe(big.replace('linha 59999: ação', 'fim'))
  }, 30_000)

  it('cannot reach the Mac through a symlink in /work', async () => {
    await run('bash', { command: `ln -sf ${process.env['HOME']}/.zshrc /work/escape && ln -sf /etc/hostname /work/host` })
    expect((await run('read_file', { path: 'escape' })).isError).toBe(true) // resolves inside the computer, where it does not exist
    expect((await computers.call(lia, 'show_file', { path: 'escape' }, ctx)).artifact).toBeUndefined()
    const shown = await computers.call(lia, 'show_file', { path: 'host' }, ctx)
    expect(artifactFile(shown.artifact!.id).trim()).toBe('lia') // the computer's hostname, not the Mac's
  }, 30_000)

  it('keeps no CLI credentials and publishes ports only on 127.0.0.1', async () => {
    const r = await run('bash', { command: 'ls -a /root; env' })
    expect(r.text).not.toMatch(/\.claude|\.codex|ANTHROPIC|OPENAI/)
    const ports = execFileSync('docker', ['port', computers.name(lia.id)], { encoding: 'utf8' })
    expect(ports.trim().split('\n').every((l) => l.includes('-> 127.0.0.1:'))).toBe(true)
  }, 30_000)

  it('runs a web service reachable from the Mac, and explains one bound to localhost', async () => {
    await run('write_file', { path: 'site/index.html', content: '<h1>Vendas</h1>' })
    const ok = await computers.call(lia, 'start_service', { name: 'site', command: 'cd site && python3 -m http.server 8000 --bind 0.0.0.0', port: 8000 }, ctx)
    expect(ok.result.isError).toBeFalsy()
    expect(ok.service).toBe('site')
    const svc = computers.info(lia).services.find((s) => s.name === 'site')!
    expect(svc.running).toBe(true)
    expect(await (await fetch(svc.url!)).text()).toContain('Vendas')

    const local = await run('start_service', { name: 'local', command: 'python3 -m http.server 8080 --bind 127.0.0.1', port: 8080 })
    expect(local.isError).toBe(true)
    expect(local.text).toContain('só em localhost')
    expect((await run('start_service', { name: 'x', command: 'true', port: 9999 })).isError).toBe(true)

    await run('stop_service', { name: 'local' })
    await run('stop_service', { name: 'site' })
    expect(computers.info(lia).services).toEqual([])
  }, 120_000)

  it('takes screenshots of its own services through the published port', async () => {
    await computers.call(lia, 'start_service', { name: 'site', command: 'cd site && python3 -m http.server 8000 --bind 0.0.0.0', port: 8000 }, ctx)
    const out = await computers.call(lia, 'screenshot', { url: 'http://localhost:8000/' }, ctx)
    expect(out.result.content[0]).toMatchObject({ type: 'image', mimeType: 'image/png' })
    expect(shots.at(-1)).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
    expect(out.artifact?.kind).toBe('image')
    expect((await run('bash', { command: 'ls /work/.prints' })).text).toMatch(/print-.*\.png/)
    await run('stop_service', { name: 'site' })
  }, 90_000)

  it('only agents with a computer get the tools', async () => {
    const gateway = new Gateway()
    await gateway.start()
    const engines: Record<EngineId, Engine> = { claude: fakeEngine('claude', { delayMs: 1 }), codex: fakeEngine('codex', { delayMs: 1 }), opencode: fakeEngine('opencode'), pi: fakeEngine('pi'), antigravity: fakeEngine('antigravity'), cursor: fakeEngine('cursor'), grok: fakeEngine('grok'), cline: fakeEngine('cline'), hermes: fakeEngine('hermes'), endpoint: fakeEngine('endpoint'), copilot: fakeEngine('copilot'), dsh: fakeEngine('dsh') }
    const runner = new Runner({ db, engines, settings: async () => settings, emit: () => {}, workDir: mkdtempSync(join(tmpdir(), 'ad-w-')), gateway, computers })
    await runner.send('d1', 'rode `echo oi do computador`')
    await runner.send('d2', 'rode `echo oi do computador`')
    await runner.idle()
    await gateway.stop()
    const reply = (conv: string) => db.messages().find((m) => m.conversationId === conv && m.author.kind === 'agent')!
    expect(reply('d1').text).toContain('oi do computador')
    expect(reply('d1').run?.steps.map((s) => s.label)).toContain('Rodou')
    expect(reply('d2').text).not.toContain('oi do computador')
    expect(reply('d2').run?.steps.map((s) => s.label)).not.toContain('Rodou')
  }, 60_000)

  it("works on a lent Mac folder, keeps what it installed, and doesn't touch the Mac's node_modules", async () => {
    const project = realpathSync(mkdtempSync(join(tmpdir(), 'ad-project-')))
    writeFileSync(join(project, 'README.md'), 'projeto do Mac')
    mkdirSync(join(project, 'node_modules'))
    writeFileSync(join(project, 'node_modules', 'mac.txt'), 'binário do Mac')
    await run('bash', { command: 'echo instalado > /opt/marca' })

    db.setFolders(lia.id, [{ name: 'app', path: project, readOnly: false }])
    await computers.ensure(lia.id)
    lia = db.agent(lia.id)!
    expect((await run('bash', { command: 'cat /opt/marca /projetos/app/README.md' })).text).toContain('instalado\nprojeto do Mac')
    await run('bash', { command: 'cd /projetos/app && echo novo > feito.txt && ls node_modules && echo linux > node_modules/linux.txt && git init -q && git status --short && rm -rf .git' })
    expect(readFileSync(join(project, 'feito.txt'), 'utf8')).toBe('novo\n')
    expect(existsSync(join(project, 'node_modules', 'linux.txt'))).toBe(false)
    expect(readFileSync(join(project, 'node_modules', 'mac.txt'), 'utf8')).toBe('binário do Mac')

    db.setFolders(lia.id, [{ name: 'app', path: project, readOnly: true }])
    await computers.ensure(lia.id)
    expect((await run('write_file', { path: '/projetos/app/x.txt', content: 'x' })).text).toContain('Read-only file system')
    expect(existsSync(join(project, 'x.txt'))).toBe(false)

    db.setFolders(lia.id, [])
    await computers.ensure(lia.id)
    expect((await run('bash', { command: 'ls /projetos/app' })).isError).toBe(true)
    expect((await run('bash', { command: 'cat /opt/marca' })).text).toContain('instalado')
  }, 240_000)
})
