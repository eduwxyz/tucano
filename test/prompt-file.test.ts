import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claudeEngine } from '../src/core/engines/claude'
import { PromptFiles } from '../src/core/engines/prompt-file'
import type { Engine, Turn } from '../src/core/engines/types'

const isWin = process.platform === 'win32'
// Longer than any system takes as an argument: 128 KB on Linux, 1 MB on macOS, 32,767 characters on Windows.
const LONG = 'Answer in one line.\n'.repeat(60_000)

interface Reply {
  file?: string
  system: string
  pid: number
}

let dir: string
let temp: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prompt-file-'))
  temp = join(dir, 'tmp')
  mkdirSync(temp)
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, temp)
})
afterEach(() => vi.unstubAllEnvs()) // the folder goes with the run's: on Windows a process on its way out still holds it

describe('an agent whose instructions are too long for an argument', () => {
  let engine: Engine
  let cfg: string
  let up: string

  beforeEach(() => {
    cfg = join(dir, 'config')
    mkdirSync(cfg)
    up = join(dir, 'up')
    mkdirSync(up)
    const fake = join(__dirname, 'fixtures', 'fake-claude.mjs')
    const bin = join(dir, isWin ? 'claude.cmd' : 'claude')
    if (isWin) {
      copyFileSync(fake, join(dir, 'fake-claude.mjs'))
      writeFileSync(bin, '@"%~dp0\\fake-claude.mjs" %*\r\n')
    } else {
      writeFileSync(bin, `#!/usr/bin/env node\n${readFileSync(fake, 'utf8')}`)
      chmodSync(bin, 0o755)
    }
    engine = claudeEngine(() => bin, async () => ({ env: { FAKE_UP: up } }))
  })
  afterEach(() => engine.dispose?.())

  const shape = { model: 'haiku', effort: 'low', system: LONG, account: '' } as const
  const ask = async (over: Partial<Turn> = {}): Promise<Reply> => {
    const turn: Turn = { ...shape, account: cfg, cwd: dir, prompt: 'instructions', signal: new AbortController().signal, ...over }
    for await (const e of engine.run(turn)) {
      if (e.type === 'error') throw new Error(e.message)
      if (e.type === 'done') return JSON.parse(e.text) as Reply
    }
    throw new Error('no reply')
  }

  it('gets them whole in a one-off reply', async () => {
    expect((await ask()).system).toBe(LONG)
  }, 30_000)

  it('gets them whole in a conversation, when it starts and when a new process resumes it', async () => {
    expect((await ask({ session: { id: 's1', resume: false } })).system).toBe(LONG)
    expect((await ask({ session: { id: 's1', resume: true } })).system).toBe(LONG)
  }, 30_000)

  it('gets them whole in the process started before the message, for a one-off reply and for a conversation', async () => {
    const waiting = async (start: () => void, over?: Partial<Turn>): Promise<void> => {
      const before = readdirSync(up)
      start()
      const started = await vi.waitFor(() => {
        const pid = readdirSync(up).find((p) => !before.includes(p))
        if (!pid) throw new Error('no process started')
        return Number(pid)
      }, 20_000)
      expect(await ask(over)).toMatchObject({ system: LONG, pid: started })
    }
    await waiting(() => engine.warm!({ ...shape, account: cfg, cwd: dir }))
    await ask({ session: { id: 's1', resume: false } })
    await waiting(() => engine.rewarm!('s1'), { session: { id: 's1', resume: true } })
  }, 60_000)

  it('has its conversation made shorter after a reply', async () => {
    await ask({ session: { id: 's1', resume: false } })
    expect(await engine.compact!('s1')).toEqual({ before: 70000, after: 9000 })
  }, 30_000)

  it('gets the new ones on the next message once they change', async () => {
    await ask({ session: { id: 's1', resume: false, keep: true } })
    expect((await ask({ system: `${LONG}And in Portuguese.`, session: { id: 's1', resume: true, keep: true } })).system).toBe(`${LONG}And in Portuguese.`)
  }, 30_000)

  it('leaves no copy behind once the app closes', async () => {
    const { file } = await ask()
    expect(existsSync(file!)).toBe(true)
    engine.dispose!()
    expect(existsSync(dirname(file!))).toBe(false)
  }, 30_000)
})

describe('the file with the instructions', () => {
  const args = (system: string): string[] => ['-p', '--system-prompt', system, '--tools', '']
  const fileOf = (out: string[]): string => {
    expect([out[0], out[1], ...out.slice(3)]).toEqual(['-p', '--system-prompt-file', '--tools', ''])
    return out[2]!
  }

  it('opens only for this user', () => {
    const file = fileOf(new PromptFiles().args(args('be brief')))
    expect(readFileSync(file, 'utf8')).toBe('be brief')
    if (isWin) return // no such modes there: the temporary folder is the user's own
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(statSync(dirname(file)).mode & 0o777).toBe(0o700)
  })

  it('is written again when the system clears the temporary folder', () => {
    const files = new PromptFiles()
    rmSync(dirname(fileOf(files.args(args('be brief')))), { recursive: true })
    expect(readFileSync(fileOf(files.args(args('be brief'))), 'utf8')).toBe('be brief')
  })

  it('goes away after many others, unless it is still in use', () => {
    const files = new PromptFiles()
    const used = fileOf(files.args(args('used')))
    const left = fileOf(files.args(args('left')))
    for (let i = 0; i < 49; i++) {
      files.args(args(`agent ${i}`))
      files.args(args('used'))
    }
    expect(existsSync(used)).toBe(true)
    expect(existsSync(left)).toBe(false)
  })

  it.skipIf(isWin)('is not forgotten when the next one cannot be written', () => {
    const files = new PromptFiles()
    const folder = dirname(fileOf(files.args(args('be brief'))))
    chmodSync(folder, 0o500)
    expect(files.args(args('be kind'))).toEqual(args('be kind'))
    chmodSync(folder, 0o700)
    files.dispose()
    expect(readdirSync(temp)).toEqual([])
  })

  it('gives way to the argument when nothing can be written', () => {
    for (const name of ['TMPDIR', 'TEMP', 'TMP']) vi.stubEnv(name, join(dir, 'missing'))
    expect(new PromptFiles().args(args('be brief'))).toEqual(args('be brief'))
  })
})
