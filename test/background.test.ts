import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Backgrounds, BACKGROUND_MAX_MS, parseLook, parseStart, type Background } from '../src/core/background'
import { shellCommand } from '../src/core/platform'

const at = { agentId: 'lia', conversationId: 'c', messageId: 'm', what: 'os testes' }

function setup(over: { shell?: (run: (cmd: string) => Promise<string>, cmd: string) => Promise<string>; now?: () => number } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'bg-'))
  const run = (command: string, env: Record<string, string> = {}): Promise<string> =>
    new Promise((r) => {
      const sh = shellCommand(command, { ...process.env, TMPDIR: cwd, ...env })
      execFile(sh.file, sh.args, { cwd, env: sh.env, windowsVerbatimArguments: sh.verbatim }, (_e, out, err) => r(out + err))
    })
  const kept = new Map<string, Background>()
  const ended: Background[] = []
  const changes: string[] = []
  const store = { save: (b: Background) => void kept.set(b.id, b), get: (id: string) => kept.get(id), open: () => [...kept.values()].filter((b) => !b.told) }
  const make = (): Backgrounds => new Backgrounds({ store, shell: (_b, cmd) => (over.shell ? over.shell(run, cmd) : run(cmd)), changed: (b) => void changes.push(b.state), ended: (b) => void ended.push(b), wait: () => new Promise((r) => setTimeout(r, 20)), ...(over.now ? { now: over.now } : {}) })
  return { cwd, run, kept, ended, changes, bg: make(), again: make }
}
const until = async (f: () => boolean, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms
  while (!f()) {
    if (Date.now() > end) throw new Error('nothing came')
    await new Promise((r) => setTimeout(r, 20))
  }
}

describe('a command left running', () => {
  it('returns before the command finishes, runs where a plain command would, and reports its output and exit code', async () => {
    const s = setup()
    // Only the caller can release the command. Bound the wait if start ever waits for exit.
    const b = await s.bg.start({ ...at, command: 'while [ ! -f release ]; do (( SECONDS < 10 )) || exit 124; sleep 0.05; done; pwd; echo "it\'s $CHAVE"; exit 3' }, (c) => s.run(c, { CHAVE: 'aqui' }))
    expect(b).toMatchObject({ state: 'running', what: 'os testes' })
    expect(s.ended).toHaveLength(0)
    writeFileSync(join(s.cwd, 'release'), '')
    await until(() => s.ended.length > 0)
    expect(s.ended[0]).toMatchObject({ state: 'failed', code: 3 })
    expect(s.ended[0]!.output).toContain(basename(s.cwd))
    expect(s.ended[0]!.output).toContain("it's aqui")
    expect(s.changes).toEqual(['running', 'failed'])
    await until(() => !existsSync((b as Background).dir)) // nothing is left on that computer
  })

  it('goes on being watched by an app that opened again, and one that ended meanwhile is told', async () => {
    const s = setup()
    await s.bg.start({ ...at, command: 'sleep 1; echo fim' }, s.run)
    s.bg.close()
    s.again().resume()
    await until(() => s.ended.length > 0)
    expect(s.ended).toHaveLength(1)
    expect(s.ended[0]).toMatchObject({ state: 'done', code: 0, output: 'fim' })
  })

  it('waits for a computer that went away and came back', async () => {
    let away = 6
    const s = setup({ shell: async (run, cmd) => (away-- > 0 ? Promise.reject(new Error('not connected')) : run(cmd)) })
    await s.bg.start({ ...at, command: 'echo ok' }, s.run)
    await until(() => s.ended.length > 0)
    expect(s.ended[0]).toMatchObject({ state: 'done', output: 'ok' })
  })

  it('stopped by the person, everything it started ends and nobody is called back', async () => {
    const s = setup()
    const b = (await s.bg.start({ ...at, command: `("${process.execPath.replaceAll('\\', '/')}" -e 'setInterval(() => require("fs").appendFileSync("beat", "x"), 20)') & wait` }, s.run)) as Background
    await until(() => existsSync(join(s.cwd, 'beat')))
    expect(await s.bg.stop(b.id)).toBe(true)
    const beats = statSync(join(s.cwd, 'beat')).size
    await new Promise((r) => setTimeout(r, 300))
    expect(statSync(join(s.cwd, 'beat')).size).toBe(beats)
    expect(s.kept.get(b.id)).toMatchObject({ state: 'stopped', told: true })
    expect(s.ended).toHaveLength(0)
    expect(await s.bg.stop(b.id)).toBe(false)
  })

  it('says it was lost when what ran is gone with no word of how it ended, and is stopped past its longest time', async () => {
    const s = setup()
    const b = (await s.bg.start({ ...at, command: 'sleep 60' }, s.run)) as Background
    await s.run(`kill -KILL -- -${b.pid}`)
    await until(() => s.ended.length > 0)
    expect(s.ended[0]).toMatchObject({ state: 'lost' })

    let now = Date.now()
    const late = setup({ now: () => now })
    const l = (await late.bg.start({ ...at, command: 'sleep 60' }, late.run)) as Background
    now += BACKGROUND_MAX_MS + 1
    await until(() => late.ended.length > 0)
    expect(late.ended[0]).toMatchObject({ id: l.id, state: 'failed' })
  })

  it('a computer with no shell to start it says why, and keeps nothing', async () => {
    const s = setup()
    expect(await s.bg.start({ ...at, command: 'x' }, async () => 'command not found')).toEqual({ error: 'command not found' })
    expect(s.kept.size).toBe(0)
  })

  it('reads what those commands say, whatever surrounds it', () => {
    expect(parseStart('exit code 0\n--- stdout ---\nTUCANO started 42 /tmp/x y/z\r\n')).toEqual({ pid: 42, dir: '/tmp/x y/z' })
    expect(parseLook('exit code 0\n--- stdout ---\nTUCANO ended 0\n\u001b[32mok\u001b[0m\n')).toEqual({ state: 'ended', code: 0, output: 'ok' })
    expect(parseLook('nope')).toBeUndefined()
  })
})
