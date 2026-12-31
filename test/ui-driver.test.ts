import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildOf, parseArgs, places, refreshFor, runCode, why } from '../scripts/ui/core'

// The parts of scripts/ui.mjs that need no browser. The app itself is not opened here.
describe('the command line', () => {
  it('reads a command with its file and options', () => {
    expect(parseArgs(['run', 'a.mjs', '--size', '390x844', '--timeout', '20'])).toMatchObject({ command: 'run', file: 'a.mjs', size: '390x844', timeout: '20', locale: 'en-US' })
  })

  it.each([[[]], [['open']], [['run', '--size']], [['run', '--size', 'big']], [['see', 'x']], [['run', '--what', '1']], [['run', '--timeout', 'soon']]])('refuses %j', (argv) => {
    expect(() => parseArgs(argv)).toThrow()
  })
})

describe('one app per checkout', () => {
  it('gives two checkouts two places, and the same one the same', () => {
    expect(places('/a', 'darwin', '/tmp')).toEqual(places('/a', 'darwin', '/tmp'))
    expect(places('/a', 'darwin', '/tmp').socket).not.toBe(places('/b', 'darwin', '/tmp').socket)
  })

  it('keeps the socket’s path within what macOS takes, and uses a pipe on Windows', () => {
    const temp = '/var/folders/k3/c3q_299x00x7bf_z0lf9lyqw0000gn/T'
    expect(places('/a/very/long/checkout'.repeat(9), 'darwin', temp).socket.length).toBeLessThan(104)
    expect(places('C:\\t', 'win32', 'C:\\Temp').socket).toMatch(/^\\\\\.\\pipe\\/)
  })
})

describe('a new build', () => {
  it('asks for the server when its side changed, for the page when only the window did', () => {
    const out = mkdtempSync(join(tmpdir(), 'ui-build-'))
    const write = (path: string, at: number): void => {
      mkdirSync(join(out, path, '..'), { recursive: true })
      writeFileSync(join(out, path), '')
      utimesSync(join(out, path), at, at)
    }
    write('main/server.js', 100)
    write('main/chunks/a.js', 100)
    write('preload/server.cjs', 100)
    write('renderer/index.html', 100)
    const first = buildOf(out)
    expect(refreshFor(first, buildOf(out))).toBeNull()
    write('renderer/assets/index.js', 200)
    const second = buildOf(out)
    expect(refreshFor(first, second)).toBe('page')
    write('main/chunks/a.js', 300)
    expect(refreshFor(second, buildOf(out))).toBe('server')
  })
})

describe('running a script', () => {
  it('gives it what is in scope, and brings back what it logged and returned', async () => {
    const page = { title: () => Promise.resolve('Tucano') }
    const r = await runCode("console.log('title', await page.title()); return { n: 1 }", { page }, 1_000)
    expect(r).toEqual({ ok: true, lines: ['title Tucano', '{\n  "n": 1\n}'] })
  })

  it('keeps what was logged before a failure', async () => {
    const r = await runCode("console.log('one'); throw new Error('no button')", {}, 1_000)
    expect(r).toMatchObject({ ok: false, late: false, lines: ['one'], error: 'no button' })
  })

  it('says a script that does not parse is wrong, instead of breaking the app', async () => {
    expect(await runCode('await (', {}, 1_000)).toMatchObject({ ok: false, late: false })
  })

  it('ends one that never does', async () => {
    expect(await runCode('await new Promise(() => {})', {}, 20)).toMatchObject({ ok: false, late: true, error: 'the run took more than 0.02 s' })
  })

  it('shortens Playwright’s message to what failed and what it last saw', () => {
    const error = new Error("\x1b[2mlocator.click: Timeout 5000ms exceeded.\x1b[22m\nCall log:\n  - waiting for getByText('x')\n")
    expect(why(error)).toBe("locator.click: Timeout 5000ms exceeded.\n  - waiting for getByText('x')")
  })
})
