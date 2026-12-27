// What a piece of work changed in files (src/core/changes.ts, src/shared/patch.ts), with a real repository.
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { changesScript, Edits, inside, parseChanges, touchedBy, workedInCopies, type Read } from '../src/core/changes'
import { formatExec } from '../src/core/computer'
import { shellCommand } from '../src/core/platform'
import type { WorkCopy } from '../src/core/work-copies'
import { changedPart, parsePatch, totals } from '../src/shared/patch'

let repo: string, base: string
const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b.c' }
const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim()
const put = (file: string, text: string | Buffer): void => writeFileSync(join(repo, file), text)
// As the agent's terminal gives it back: with its exit code, and cut when it is long.
const read = async (mask?: (t: string) => string): Promise<Read> => {
  const s = shellCommand(changesScript({ path: repo.replaceAll('\\', '/'), base: 'main', commit: base }), env)
  const out = await new Promise<string>((r) => execFile(s.file, s.args, { cwd: tmpdir(), env: s.env, windowsVerbatimArguments: s.verbatim, maxBuffer: 1e8 }, (_e, stdout, stderr) => r(formatExec({ code: 0, stdout, stderr }, 60))))
  return parseChanges(out, mask)!
}
const numbered = (n: number, word = 'line'): string => Array.from({ length: n }, (_, i) => `${word} ${i + 1}\n`).join('')

beforeEach(() => {
  repo = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'changes-'))), "it's a repo")
  mkdirSync(join(repo, 'src'), { recursive: true })
  git('init', '-qb', 'main')
  put('src/a.ts', numbered(40))
  put('src/old name.ts', numbered(30, 'x'))
  put('gone.txt', 'bye\n')
  put('.gitignore', 'node_modules\n')
  git('add', '.')
  git('commit', '-qm', 'start')
  base = git('rev-parse', 'HEAD')
  git('checkout', '-qb', 'work')
})

describe('what Git tells of a copy', () => {
  it('saved or not, new, moved and deleted files, and leaves the copy as it was', async () => {
    put('src/a.ts', numbered(40).replace('line 20\n', 'line twenty\nand one more\n'))
    git('commit', '-qam', 'one')
    put('src/ação.ts', 'olá\nmundo\n')
    git('mv', 'src/old name.ts', 'src/new name.ts')
    rmSync(join(repo, 'gone.txt'))
    put('logo.png', Buffer.from([137, 80, 78, 71, 0, 1, 2, 0]))
    const before = git('status', '--porcelain')
    const r = await read()
    expect(git('status', '--porcelain')).toBe(before)
    expect(Object.fromEntries(r.files.map((f) => [f.path, [f.state, f.adds, f.dels, !!f.binary]]))).toEqual({
      'src/a.ts': ['changed', 2, 1, false],
      'src/ação.ts': ['new', 2, 0, false],
      'src/new name.ts': ['changed', 0, 0, false],
      'gone.txt': ['gone', 0, 1, false],
      'logo.png': ['new', 0, 0, true]
    })
    const [a] = parsePatch(r.patches['src/a.ts']!)
    expect(a!.lines[0]).toEqual({ kind: 'gap', same: 16 })
    expect(a!.lines.filter((l) => l.kind === 'add' || l.kind === 'del')).toEqual([
      { kind: 'del', text: 'line 20', n: 20 },
      { kind: 'add', text: 'line twenty', n: 20 },
      { kind: 'add', text: 'and one more', n: 21 }
    ])
  })

  it('only this work: what came in from the main branch meanwhile is not its own', async () => {
    put('src/a.ts', numbered(41))
    git('commit', '-qam', 'mine')
    git('checkout', '-q', 'main')
    put('theirs.txt', 'x\n')
    git('add', '.')
    git('commit', '-qm', 'theirs')
    git('checkout', '-q', 'work')
    git('merge', '-q', '--no-edit', 'main')
    expect((await read()).files.map((f) => f.path)).toEqual(['src/a.ts'])
  })

  it('a change too big to bring whole keeps every file and Git’s own count, with the start of what changed', async () => {
    const noise = Array.from({ length: 30_000 }, (_, i) => `${Math.sin(i)}${Math.cos(i)}\n`).join('')
    put('src/a.ts', noise)
    put('z.txt', 'last\n')
    git('add', '.')
    const r = await read()
    expect(r.files.map((f) => [f.path, f.adds])).toEqual([['src/a.ts', 30_000], ['z.txt', 1]])
    const [a] = parsePatch(r.patches['src/a.ts']!)
    expect(a!.lines.length).toBeGreaterThan(200)
  })

  it('nothing changed is no files, and a folder that is not there is nothing at all', async () => {
    expect(await read()).toEqual({ files: [], more: 0, patches: {}, ages: {} })
    expect(parseChanges('exit code 0\n--- stdout ---\n')).toBeUndefined()
  })

  it('masks what must not be shown', () => {
    put('.env.example', 'KEY=abc123\n')
    return read((t) => t.replaceAll('abc123', '•••')).then((r) => expect(r.patches['.env.example']).toContain('+KEY=•••'))
  })
})

describe('whose each file is', () => {
  const run = (input: string, startedAt: number, ms = Date.now() - startedAt) => ({ run: { status: 'done' as const, steps: [{ id: '1', label: 'Ran', tool: 'bash', input, status: 'done' as const, at: startedAt, ms }] } })
  it('what was written while it worked, and with colleagues in the same copy, what its own steps name', async () => {
    utimesSync(join(repo, 'src/a.ts'), Date.now() / 1000, Date.now() / 1000 - 3_600)
    put('src/new.ts', 'x\n')
    put('src/ours.ts', 'y\n')
    put('src/a.ts', 'z\n')
    utimesSync(join(repo, 'src/a.ts'), Date.now() / 1000, Date.now() / 1000 - 3_600)
    const r = await read()
    const now = Date.now()
    expect(touchedBy(run('cat > src/new.ts', now - 60_000), r, now)).toEqual(['src/new.ts'])
    expect(touchedBy(run('make', now - 60_000), r, now).sort()).toEqual(['src/new.ts', 'src/ours.ts'])
    expect(touchedBy(run('cat src/a.ts', now - 60_000), r, now).includes('src/a.ts')).toBe(false)
    expect(touchedBy(run('make', now - 2 * 3_600_000), r, now)).toHaveLength(3)
    // Written between two things it ran, by somebody else.
    expect(touchedBy(run('make', now - 60_000, 1_000), r, now)).toEqual([])
  })
  it('a file taken away is of whoever took it', async () => {
    rmSync(join(repo, 'gone.txt'))
    const r = await read()
    expect(touchedBy(run('rm gone.txt', Date.now()), r, Date.now())).toEqual(['gone.txt'])
    expect(touchedBy(run('cat gone.txt', Date.now()), r, Date.now())).toEqual([])
  })
})

describe('what the file tools wrote', () => {
  it('adds up by file, keeps only what changed of each stretch, and a whole write starts over', () => {
    const e = new Edits()
    expect(e.add('bash', { command: 'ls' })).toBe(false)
    e.add('edit_file', { path: 'a.ts', old_text: 'one\ntwo\nthree', new_text: 'one\n2\nthree' })
    e.add('node_edit_file', { path: 'a.ts', old_text: 'nine', new_text: 'nine\nten' })
    e.add('write_file', { path: 'b.md', content: 'hi\n' })
    const r = e.read()!
    expect(r.files).toEqual([{ path: 'a.ts', adds: 2, dels: 1, state: 'changed', at: expect.any(Number) }, { path: 'b.md', adds: 1, dels: 0, state: 'new', at: expect.any(Number) }])
    expect(parsePatch(r.patches['a.ts']!)[0]!.lines).toEqual([
      { kind: 'same', text: 'one' },
      { kind: 'del', text: 'two' },
      { kind: 'add', text: '2' },
      { kind: 'same', text: 'three' },
      { kind: 'gap', same: 0 },
      { kind: 'same', text: 'nine' },
      { kind: 'add', text: 'ten' }
    ])
    e.add('write_file', { path: 'a.ts', content: 'all\nnew\n' })
    expect(e.read()!.files[0]).toMatchObject({ path: 'a.ts', adds: 2, dels: 0, state: 'new' })
  })

  it('leaves out what is inside a copy Git already told of', () => {
    const e = new Edits()
    e.add('write_file', { path: 'copies/loja-azul/x.ts', content: 'x' })
    e.add('write_file', { path: 'C:\\Work\\copies\\loja-azul\\y.ts', content: 'y' })
    e.add('write_file', { path: 'notes.md', content: 'n' })
    expect(e.read(['C:/Work/copies/loja-azul'])!.files.map((f) => f.path)).toEqual(['notes.md'])
    expect(inside('copies/loja-azul-2/x.ts', '/w/copies/loja-azul')).toBe(false)
  })

  it('a reply worked in the copies its steps name', () => {
    const copy = (path: string): WorkCopy => ({ id: path, path }) as WorkCopy
    const run = { steps: [{ id: '1', label: 'Ran', input: 'cd copies/loja-azul && npm test', status: 'done' as const }] }
    expect(workedInCopies(run, [copy('/w/copies/loja-azul'), copy('/w/copies/loja-verde')]).map((c) => c.id)).toEqual(['/w/copies/loja-azul'])
  })
})

describe('reading a patch', () => {
  it('lines that look like headers inside a stretch are lines', () => {
    const [f] = parsePatch('diff --git a/x.sql b/x.sql\n--- a/x.sql\n+++ b/x.sql\n@@ -1,2 +1,2 @@\n--- old comment\n+++ new\n same\n')
    expect(f).toMatchObject({ path: 'x.sql', adds: 1, dels: 1, lines: [{ kind: 'del', text: '-- old comment' }, { kind: 'add', text: '++ new' }, { kind: 'same', text: 'same' }] })
  })
  it('says which words changed only when the lines have something in common', () => {
    expect(changedPart("  return { ok: s.ok }", '  return { ok: until > now }')).toEqual({ del: [15, 19], add: [15, 26] })
    expect(changedPart('const a = 1', 'import x')).toBeUndefined()
    expect(totals([{ path: 'a', adds: 2, dels: 1, state: 'new' }, { path: 'b', adds: 3, dels: 0, state: 'new' }])).toEqual({ adds: 5, dels: 1 })
  })
  it('the repository file is really untouched', () => expect(readFileSync(join(repo, 'gone.txt'), 'utf8')).toBe('bye\n'))
})
