// `server.js pair` is another process than the server, and both write the codes: each code is good once,
// whoever asks for it and however close together. Real processes, on the module as it is.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { transformWithOxc } from 'vite'
import { beforeAll, expect, it } from 'vitest'
import { PairCodes } from '../src/server/pair-codes'

const dir = mkdtempSync(join(tmpdir(), 'pair-processes-'))
const mod = join(dir, 'pair-codes.mjs')
beforeAll(async () => {
  const src = join(import.meta.dirname, '../src/server/pair-codes.ts')
  writeFileSync(mod, (await transformWithOxc(readFileSync(src, 'utf8'), src)).code)
})

// One process, which starts with the others (at the time given) and prints what it got.
const run = (file: string, at: number, work: string): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const code = `import { PairCodes } from ${JSON.stringify(new URL(`file://${mod.replace(/\\/g, '/')}`).href)}; const c = new PairCodes(${JSON.stringify(file)}); while (Date.now() < ${at}); console.log(JSON.stringify((() => { ${work} })()))`
    const p = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.on('error', reject)
    p.on('close', (status) => (status ? reject(new Error(`exit ${status}`)) : resolve(JSON.parse(out))))
  })

// Two processes only on a server, which is a Mac or Linux: on Windows the desktop app is alone with its file.
it.skipIf(process.platform === 'win32')('spends each code once and loses none, with several processes at it', async () => {
  const file = join(dir, 'codes.json')
  const here = new PairCodes(file)
  const codes = Array.from({ length: 40 }, () => here.make(null).code)
  const at = Date.now() + 1_500
  const spend = `return ${JSON.stringify(codes)}.filter((x) => c.spend(x))`
  const make = 'return Array.from({ length: 40 }, () => c.make(null).code)'
  const [a, b, made, more] = (await Promise.all([run(file, at, spend), run(file, at, spend), run(file, at, make), run(file, at, make)])) as [string[], string[], string[], string[]]
  expect([...a, ...b].sort()).toEqual([...codes].sort()) // every one, by one of the two
  expect(codes.filter((x) => here.peek(x))).toEqual([]) // none back
  expect([...made, ...more].filter((x) => !here.peek(x))).toEqual([]) // none lost
}, 60_000)

it('goes on after a process died holding the turn, and a wrong code waits for no one', () => {
  const file = join(dir, 'left.json')
  const c = new PairCodes(file)
  const { code } = c.make(null)
  const lock = `${file}.lock`
  writeFileSync(lock, 'someone')
  const t0 = Date.now()
  expect(c.spend('x'.repeat(24))).toBeUndefined()
  expect(Date.now() - t0).toBeLessThan(200)
  const old = new Date(Date.now() - 60_000)
  utimesSync(lock, old, old)
  expect(c.spend(code)).toEqual({ person: null })
  expect(c.spend(code)).toBeUndefined()
})

it('takes no code it can’t mark as used', () => {
  const file = join(dir, 'busy.json')
  const c = new PairCodes(file)
  const { code } = c.make(null)
  writeFileSync(`${file}.lock`, 'someone')
  const ahead = new Date(Date.now() + 60_000) // a turn that doesn't end
  utimesSync(`${file}.lock`, ahead, ahead)
  expect(c.spend(code)).toBeUndefined()
})
