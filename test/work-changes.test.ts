// What a piece of work changed in files (src/core/changes.ts, src/shared/patch.ts), with a real repository.
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { aheadBy, changesScript, Edits, inside, parseChanges, parseRepos, Places, readWhole, repoScript, repoSet, reposScript, touchedBy, wentInto, workedInCopies, type Read } from '../src/core/changes'
import { formatExec } from '../src/core/computer'
import { shellCommand } from '../src/core/platform'
import type { WorkCopy } from '../src/core/work-copies'
import type { Message, Step } from '../src/shared/types'
import { changedPart, mostFirst, parsePatch, totals } from '../src/shared/patch'

let repo: string, base: string
const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b.c' }
const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' }).trim()
const inTheDays = (when: string): NodeJS.ProcessEnv => ({ ...env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when })
const gitAt = (secsAgo: number, ...args: string[]): string => execFileSync('git', args, { cwd: repo, env: inTheDays(new Date(Date.now() - secsAgo * 1000).toISOString()), encoding: 'utf8' }).trim()
const put = (file: string, text: string | Buffer): void => writeFileSync(join(repo, file), text)
// As the agent's terminal gives it back: with its exit code, and cut when it is long.
const shell = (script: string, cwd = tmpdir(), more: NodeJS.ProcessEnv = {}): Promise<string> => {
  const s = shellCommand(script, { ...env, ...more })
  return new Promise((r) => execFile(s.file, s.args, { cwd, env: s.env, windowsVerbatimArguments: s.verbatim, maxBuffer: 1e8 }, (_e, stdout, stderr) => r(formatExec({ code: 0, stdout, stderr }, 60))))
}
const posix = (p: string): string => p.replaceAll('\\', '/')
const read = async (mask?: (t: string) => string): Promise<Read> => parseChanges(await readWhole((next) => shell(changesScript({ path: posix(repo), base: 'main', commit: base }, next))), mask)!
const readRepo = async (secs = 60, at = repo): Promise<Read> => parseChanges(await readWhole((next) => shell(repoScript(posix(at), Date.now() / 1000 - secs, next))))!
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
  gitAt(86_400, 'commit', '-qm', 'start')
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
    expect(parseChanges(await readWhole(async () => 'exit code 0\n--- stdout ---\n'))).toBeUndefined()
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
    expect(touchedBy(run('cat > src/new.ts', now - 60_000), r, now).sort()).toEqual(['src/new.ts', 'src/ours.ts'])
    expect(touchedBy(run('cat > src/new.ts', now - 60_000), r, now, now, [run('echo > src/ours.ts', now - 60_000)])).toEqual(['src/new.ts'])
    expect(touchedBy(run('npm test', now - 60_000), r, now, now, [run('echo x | tee src/new.ts src/ours.ts', now - 60_000)])).toEqual([])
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
    // With its folder, by one that had read it.
    expect(touchedBy(run('cat gone.txt; rm -r .', Date.now()), r, Date.now())).toStrictEqual(['gone.txt'])
    expect(touchedBy({ run: { status: 'done', steps: [...run('cat gone.txt', Date.now()).run.steps, ...run('rm -r .', Date.now()).run.steps] } }, r, Date.now())).toStrictEqual(['gone.txt'])
  })
})

type Worked = Pick<Message, 'run'>
type Told = NonNullable<Parameters<typeof touchedBy>[5]>
const ranStep = (tool: string, input: string, at: number, more: Partial<Step> = {}): Worked => ({ run: { status: 'done', steps: [{ id: `${tool}-${at}`, label: 'Ran', tool, input, status: 'done', at, ms: 50, ...more }] } })
// Asked at 100 s and answered at 103, with src/b.txt written 2 s before: from 97 to 102, by the server's clock.
const LATE: Parameters<typeof touchedBy>[1] = { files: [{ path: 'src/b.txt', adds: 1, dels: 0, state: 'changed' }], ages: { 'src/b.txt': [2] }, more: 0, patches: {} }
const toldLate = (m: Worked, others: Worked[] = [], shown: Told = [], began?: number): string[] =>
  touchedBy(m, LATE, 103_000, 100_000, others, shown, began)
const shownAt = (at: number, by = ranStep('bash', 'echo y > src/b.txt', 97_000)): Told => [{ by, at: new Map([['src/b.txt', at]]) }]

// How many times a command is read to tell this many files among three replies.
const readsFor = (count: number): number => {
  let reads = 0
  const busy = (): Worked => {
    const steps = ranStep('bash', '', 99_000).run!.steps.map((step) =>
      Object.defineProperty({ ...step }, 'input', {
        get: () => {
          reads += 1
          return 'npm run build -- --define NAME=value'
        }
      })
    )
    return { run: { status: 'done', steps } }
  }
  const many = Array.from({ length: count }, (_, i) => `src/file-${i}.ts`)
  const seen = { files: many.map((path) => ({ adds: 1, dels: 0, path, state: 'changed' as const })), ages: Object.fromEntries(many.map((path) => [path, [2]])), more: 0, patches: {} }
  expect(touchedBy(busy(), seen, 103_000, 100_000, [busy(), busy()])).toHaveLength(count)
  return reads
}

describe('whose a file is when the place is slow to tell', () => {
  const FILE = ['src/b.txt']

  it('never of one that only read, which takes it from nobody either', () => {
    expect(toldLate(ranStep('bash', 'cat src/b.txt', 99_900))).toStrictEqual([])
    expect(toldLate(ranStep('read_file', 'src/b.txt', 99_900, { work: 'look' }))).toStrictEqual([])
    expect(toldLate(ranStep('bash', 'make', 99_900))).toStrictEqual(FILE)
    expect(toldLate(ranStep('bash', 'make', 99_900), [ranStep('bash', 'cat src/b.txt', 99_900)])).toStrictEqual(FILE)
    expect(toldLate(ranStep('bash', 'make', 99_900), [ranStep('bash', 'echo x > src/b.txt', 101_000)])).toStrictEqual([])
  })

  it.each([
    { command: 'npm test', files: [] },
    { command: 'git diff src/b.txt; make', files: [] },
    { command: 'git show main:src/b.txt > src/b.txt', files: FILE }
  ])('nor of one that read it and then ran $command, while somebody else wrote it, unless that says it writes it', ({ command, files }) => {
    const readThen: Worked = { run: { status: 'done', steps: [...ranStep('bash', 'cat src/b.txt', 50_000).run!.steps, ...ranStep('bash', command, 99_900).run!.steps] } }
    expect(toldLate(readThen)).toStrictEqual(FILE)
    expect(toldLate(readThen, [ranStep('write_file', 'src/b.txt', 101_000)])).toStrictEqual(files)
  })

  it.each(['npx vitest run src/b.txt', 'npx eslint src/b.txt', 'cat src/b.txt && npm test', 'timeout 120 npx vitest run src/b.txt > /tmp/out.log 2>&1; tail /tmp/out.log', 'npx jest src/b.txt | tee /tmp/out.log', "git add -A && git commit -m 'Fix it\n\n- b.txt reads twice'"])('nor of one that at most tested, linted or saved it then: %s', (command) => {
    const tried = ranStep('bash', command, 99_900)
    expect(toldLate(tried, [ranStep('write_file', 'src/b.txt', 101_000)])).toStrictEqual([])
    // Nor does that take it from whoever ran something else, whatever it was.
    const looked = ranStep('bash', 'cat src/b.txt', 50_000).run!.steps
    expect(toldLate({ run: { status: 'done', steps: [...looked, ...ranStep('bash', 'python3 fix.py', 99_900).run!.steps] } }, [tried])).toStrictEqual(FILE)
    // With nobody nearer, it has what was written meanwhile, as always.
    expect(toldLate(tried)).toStrictEqual(FILE)
    expect(toldLate(tried, [ranStep('bash', 'cd ~/dev/other && npm run build', 99_900)])).toStrictEqual(FILE)
  })

  it.each([
    ['nohup ./codegen.sh > /tmp/log 2>&1 &', 'sleep 30; tail /tmp/log'],
    ['npm run dev &', 'sleep 15 && cat src/b.txt']
  ])('of one that left something at work and only waits for it: %s', (start, wait) => {
    const waiting: Worked = { run: { status: 'done', steps: [...ranStep('bash', start, 50_000).run!.steps, ...ranStep('bash', wait, 95_000, { ms: 8000 }).run!.steps] } }
    expect(toldLate(waiting)).toStrictEqual(FILE)
    expect(toldLate(waiting, [ranStep('write_file', 'src/b.txt', 101_000)])).toStrictEqual([])
    // What it did after only reading says nothing of what was written before.
    const after: Worked = { run: { status: 'done', steps: [...ranStep('bash', wait, 95_000, { ms: 8000 }).run!.steps, ...ranStep('bash', start, 110_000).run!.steps] } }
    expect(toldLate(after)).toStrictEqual([])
  })

  // One that read it and then ran something that may have written it, beside somebody else.
  const readThenFixed: Worked = { run: { status: 'done', steps: [...ranStep('bash', 'cat src/b.txt', 50_000).run!.steps, ...ranStep('bash', 'python3 fix.py', 99_900).run!.steps] } }

  it.each([
    { beside: ranStep('edit_file', 'src/b.txt', 101_000, { status: 'error' }), what: 'whose edit was refused' },
    { beside: ranStep('bash', 'cd lib && echo x > b.txt', 101_000), what: 'who wrote a file of the same name, maybe in another folder' },
    { beside: { run: { status: 'done' as const, steps: [...ranStep('write_file', 'src/b.txt', 20_000).run!.steps, ...ranStep('bash', 'npm test', 99_900).run!.steps] } }, what: 'who wrote it long before' }
  ])('stays of who may have written it, beside one $what', ({ beside }) => {
    expect(toldLate(readThenFixed, [beside])).toStrictEqual(FILE)
  })

  it.each([
    { gets: FILE, wrote: ranStep('edit_file', '/w/copy-b/src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('bash', 'cp src/b.txt /tmp/bak/src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('edit_file', 'copies/copy-b/src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('bash', 'cd /w/copy-b && echo x > src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('bash', 'ls /w/copy-a; cd /w/copy-b && echo x > src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('bash', 'cd /w/copy-a && git worktree add ../copy-b && cd ../copy-b && echo x > src/b.txt', 101_000) },
    { gets: [], wrote: ranStep('bash', 'cd "/w/copy-a" && cd src && cd .. ; cd /w/copy-a; echo x > src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('edit_file', '/w/copy-b/src/b.txt', 101_000, { detail: 'as in /w/copy-a' }) },
    { gets: FILE, wrote: ranStep('bash', 'ls /w/copy-a; echo x > ../other/src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('bash', 'ls /w/copy-a; git -C /w/copy-b checkout src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('bash', 'ls /w/copy-a; cp -t /tmp src/b.txt', 101_000) },
    { gets: FILE, wrote: ranStep('bash', 'cd /w/copy-b && git -C /w/copy-a status && echo x > src/b.txt', 101_000) },
    { gets: [], wrote: ranStep('bash', 'git -C /w/copy-b status; echo x > /w/copy-a/src/b.txt', 101_000) },
    { gets: [], wrote: ranStep('bash', 'git -C /w/copy-a checkout src/b.txt', 101_000) },
    { gets: [], wrote: ranStep('edit_file', '/w/copy-a/src/b.txt', 101_000) },
    { gets: [], wrote: ranStep('bash', 'cd /w/copy-a && echo x > src/b.txt', 101_000) }
  ])('beside one that ran $wrote.run.steps.0.input, tells $gets', ({ gets, wrote }) => {
    expect(touchedBy(readThenFixed, LATE, 103_000, 100_000, [wrote], [], 100_000, '/w/copy-a')).toStrictEqual(gets)
  })

  it.each([
    { before: 'ls lib', gets: FILE },
    { before: 'ls /w/copy-a', gets: [] },
    { before: 'ls /w/copy-a; cd /w/copy-b', gets: FILE }
  ])('beside one that ran $before, and then wrote it by its short path, tells $gets', ({ before, gets }) => {
    const steps = [...ranStep('bash', before, 90_000).run!.steps, ...ranStep('bash', 'echo x > src/b.txt', 101_000).run!.steps]
    expect(touchedBy(readThenFixed, LATE, 103_000, 100_000, [{ run: { status: 'done', steps } }], [], 100_000, '/w/copy-a')).toStrictEqual(gets)
  })

  it.each(['npx vitest run src/b.txt', 'cat src/b.txt', 'cd src'])('nothing of one that ran %s and then only waited', (before) => {
    const steps = [...ranStep('bash', before, 50_000).run!.steps, ...ranStep('bash', 'sleep 5', 99_900).run!.steps]
    expect(toldLate({ run: { status: 'done', steps } })).toStrictEqual([])
  })

  it.each([
    { gets: [], tool: 'read_file', what: 'src/a.txt' },
    { gets: [], tool: 'bash', what: 'tail out.log' },
    { gets: [], tool: 'bash', what: 'grep sleep src/a.txt; echo sleep 5' },
    { gets: FILE, tool: 'bash', what: 'sleep 5; tail out.log' },
    { gets: FILE, tool: 'bash', what: 'command sleep 5' }
  ])('what changes while one with a server at work runs $what is $gets', ({ gets, tool, what }) => {
    const steps = [...ranStep('bash', 'npm run dev &', 50_000).run!.steps, ...ranStep(tool, what, 99_900, tool === 'bash' ? {} : { work: 'look' }).run!.steps]
    expect(toldLate({ run: { status: 'done', steps } })).toStrictEqual(gets)
  })

  it('reading each command as many times for 150 files as for one', () => {
    expect(readsFor(150)).toBe(readsFor(1))
  })

  it('of one that never named it, though somebody else only looked at it then', () => {
    const tested: Worked = { run: { status: 'done', steps: [...ranStep('bash', 'npm test', 50_000).run!.steps, ...ranStep('bash', 'cat src/b.txt', 99_900).run!.steps] } }
    const generated = ranStep('bash', 'npm run codegen', 99_900)
    expect(toldLate(generated, [tested])).toStrictEqual(FILE)
    expect(toldLate(tested, [generated])).toStrictEqual([])
  })

  it.each(['cat t.txt > "$ROOT"/src/b.txt', 'npx biome check --apply src/b.txt', 'npx prettier -w src/b.txt', 'pytest --snapshot-update src/b.txt'])('of one that ran %s, though somebody else wrote it then', (command) => {
    expect(toldLate(ranStep('bash', command, 99_900), [ranStep('write_file', 'src/b.txt', 101_000)])).toStrictEqual(FILE)
  })

  it('a file in no folder is not taken by who wrote another one of that name', () => {
    const both = { files: ['package.json', 'packages/web/package.json'].map((path) => ({ adds: 1, dels: 0, path, state: 'changed' as const })), ages: { 'package.json': [2], 'packages/web/package.json': [2] }, more: 0, patches: {} }
    const root: Worked = { run: { status: 'done', steps: [...ranStep('bash', 'cat package.json', 50_000).run!.steps, ...ranStep('bash', 'npm install zod', 99_900).run!.steps] } }
    const web = ranStep('edit_file', 'packages/web/package.json', 99_900)
    expect(touchedBy(root, both, 103_000, 100_000, [web])).toStrictEqual(['package.json'])
    expect(touchedBy(web, both, 103_000, 100_000, [root])).toContain('packages/web/package.json')
  })

  it.each([
    { changed: ['package.json'], wrote: 'packages/web/package.json' },
    { changed: ['src/b.txt', 'web/src/b.txt'], wrote: 'web/src/b.txt' }
  ])('$changed.0 stays of who may have written it, beside one that wrote $wrote', ({ changed, wrote }) => {
    const [file = ''] = changed
    const seen = { files: changed.map((path) => ({ adds: 1, dels: 0, path, state: 'changed' as const })), ages: Object.fromEntries(changed.map((path) => [path, [2]])), more: 0, patches: {} }
    const fixed: Worked = { run: { status: 'done', steps: [...ranStep('bash', `cat ${file}`, 50_000).run!.steps, ...ranStep('bash', 'python3 fix.py', 99_900).run!.steps] } }
    expect(touchedBy(fixed, seen, 103_000, 100_000, [ranStep('edit_file', wrote, 99_900)])).toContain(file)
  })

  it.each(['npx prettier --write src', 'python3 fix.py', "sed -i '' s/a/b/ src/*.ts"])('of one that read it and then ran %s, not of who never named it', (command) => {
    const steps = [...ranStep('bash', 'cat src/b.txt', 50_000).run!.steps, ...ranStep('bash', command, 99_900).run!.steps]
    const fixed: Worked = { run: { status: 'done', steps } }
    const others = ['npm test', 'npm run build', 'git commit -am x'].map((other) => ranStep('bash', other, 99_900))
    expect(others.map((other) => toldLate(other, [fixed]))).toStrictEqual([[], [], []])
    expect(others.map((other) => toldLate(fixed, [other]))).toStrictEqual([FILE, FILE, FILE])
    // Nor does one that names it take it, without saying that it writes it.
    expect(toldLate(fixed, [ranStep('bash', 'cat src/b.txt && npm run build', 99_900)])).toStrictEqual(FILE)
    // Shown there already, it isn't of one that was testing it as it was written.
    expect(toldLate(ranStep('bash', 'npx vitest run src/b.txt', 95_000, { ms: 10_000 }), [], shownAt(100_000, fixed))).toStrictEqual([])
  })

  // Two copies of a project, side by side, have files of the same names.
  it.each([
    'cd copies/loja-x-2 && echo a > src/b.txt',
    'echo a > copies/loja-x-2/src/b.txt',
    'cd /w/copies/loja-x-2 && python3 fix.py src/b.txt',
    'cd copies/loja-x-2 && cat src/b.txt && npm run build'
  ])('of who never named it, beside one at work in the copy next to it: %s', (command) => {
    const generated = ranStep('bash', 'cd copies/loja-x && npm run codegen', 99_900)
    expect(touchedBy(generated, LATE, 103_000, 100_000, [ranStep('bash', command, 99_900)], [], 100_000, '/w/copies/loja-x')).toStrictEqual(FILE)
  })

  it.each(['cd copies/loja-x && echo a > src/b.txt', 'echo a >> copies/loja-x/src/b.txt', 'cd copies/loja-x && python3 fix.py src/b.txt'])('not of who never named it, beside one that wrote it in the same copy: %s', (command) => {
    const generated = ranStep('bash', 'cd copies/loja-x && npm run codegen', 99_900)
    expect(touchedBy(generated, LATE, 103_000, 100_000, [ranStep('bash', command, 99_900)], [], 100_000, '/w/copies/loja-x')).toStrictEqual([])
  })

  it('of one that sent there what its tests printed', () => {
    expect(toldLate(ranStep('bash', 'npx eslint . > src/b.txt', 99_900), [ranStep('write_file', 'src/b.txt', 101_000)])).toStrictEqual(FILE)
  })

  it('of one that wrote it and is testing it, though somebody else wrote it again', () => {
    const steps = [...ranStep('write_file', 'src/b.txt', 50_000).run!.steps, ...ranStep('bash', 'npx vitest run src/b.txt', 99_900).run!.steps]
    expect(toldLate({ run: { status: 'done', steps } }, [ranStep('write_file', 'src/b.txt', 101_000)])).toStrictEqual(FILE)
  })

  it('one that a step of its own says it writes may have been written over since the look was due, and no other', () => {
    // Over by 93 s, with the look due at 95: without that, only what ran from 97 on counts.
    const wrote = ranStep('bash', 'echo x >> src/b.txt', 93_000)
    expect(toldLate(wrote)).toStrictEqual([])
    expect(toldLate(wrote, [ranStep('bash', 'echo y > src/b.txt', 101_000)], [], 95_000)).toStrictEqual(FILE)
    // Saved meanwhile by the person, or only read or saved in Git by the reply.
    expect(toldLate(ranStep('bash', 'make', 93_000), [], [], 95_000)).toStrictEqual([])
    expect(toldLate(ranStep('bash', 'cat src/b.txt', 93_000), [], [], 95_000)).toStrictEqual([])
    expect(toldLate(ranStep('bash', 'git add src/b.txt', 93_000), [], [], 95_000)).toStrictEqual([])
    expect(toldLate(ranStep('edit_file', 'src/b.txt', 93_000), [], [], 95_000)).toStrictEqual(FILE)
    expect(toldLate(ranStep('edit_file', '/x/loja/src/b.txt', 93_000), [], [], 95_000)).toStrictEqual(FILE)
    expect(toldLate(ranStep('edit_file', 'lib/b.txt', 93_000), [], [], 95_000)).toStrictEqual([])
    // Nor does a colleague who was over by then take it from this one.
    expect(toldLate(ranStep('bash', 'make', 98_000), [wrote], [], 95_000)).toStrictEqual(FILE)
  })

  it.each(['npx eslint src/b.txt', 'npx vitest run src/b.txt && make', 'cp src/a.txt src/c.txt; wc src/b.txt', 'cp src/b.txt /tmp/bak', 'cp src/b.txt /tmp/b.txt', 'git show HEAD:src/b.txt > /tmp/b.txt', 'echo x > src/ab.txt', 'echo x > lib/b.txt', 'echo x > src/b.txt.bak', 'rm -f src/b.txt.log', 'make 2>&1 | tee /tmp/out-b.txt', 'sed -n 1,9p up-files/src/b.txt; make'])('not when it only looked, or wrote elsewhere: %s', (command) => {
    expect(toldLate(ranStep('bash', command, 93_000), [], [], 95_000)).toStrictEqual([])
  })

  it.each(["sed -i '' s/x/y/ src/b.txt", 'cp src/a.txt src/b.txt', 'make | tee src/b.txt', 'git checkout main -- src/b.txt', 'mv src/a.txt src/b.txt', "sed -i -e 's|a;b|c|' src/b.txt", 'cp src/a.txt src/b.txt 2>/dev/null', 'cp lib/b.txt src/', 'do=1; for f in a; do perl -pi -e s/a/b/ src/b.txt; done', 'npx prettier --write src/b.txt', 'cd src/x && echo x > ../b.txt', 'npx prettier -w src/b.txt', 'gofmt -w src/b.txt', 'python3 fix.py src/b.txt', 'for f in src/a.txt src/b.txt; do perl -pi -e s/a/b/ "$f"; done', 'F=src/b.txt; perl -pi -e s/a/b/ "$F"', 'F=src/b.txt; cp src/a.txt "$F"', "python3 - <<'E'\nopen('src/b.txt', 'w').write('x')\nE", 'echo x >| "src/b.txt"', 'cp a ~/dev/loja/src/b.txt'])('when it says it writes it, or hands it to what may: %s', (command) => {
    expect(toldLate(ranStep('bash', command, 93_000), [], [], 95_000)).toStrictEqual(FILE)
  })

  it('one stopped halfway may have written, though it is kept as a look', () => {
    const stopped = { status: 'error', work: 'look', ms: undefined } as const
    expect(toldLate(ranStep('bash', 'npm run codegen', 99_900, stopped))).toStrictEqual(FILE)
    expect(toldLate(ranStep('write_file', 'src/b.txt', 99_900, stopped))).toStrictEqual(FILE)
    expect(toldLate(ranStep('bash', 'cat src/b.txt', 99_900, stopped))).toStrictEqual([])
    // Cut off long before, with its reply, it isn't still at it: whoever came next has what it wrote.
    const cut = ranStep('bash', 'node fix.mjs src/b.txt', 50_000, stopped)
    const make = ranStep('bash', 'make', 99_900)
    expect(toldLate(make, [cut])).toStrictEqual(FILE)
    expect(toldLate(make, [{ run: { ...cut.run!, endedAt: 60_000 } }])).toStrictEqual(FILE)
    expect(toldLate(make, [{ run: { ...cut.run!, endedAt: 99_000 } }])).toStrictEqual([])
    expect(toldLate(make, [{ run: { ...cut.run!, status: 'working' } }])).toStrictEqual([])
  })

  it('a file tool is no command, and of a command kept cut short nobody knows the rest', () => {
    expect(toldLate(ranStep('write_file', 'cat', 99_900))).toStrictEqual(FILE)
    expect(toldLate(ranStep('edit_file', 'cat', 99_900))).toStrictEqual(FILE)
    expect(toldLate(ranStep('bash', 'cat a b c…', 99_900))).toStrictEqual(FILE)
  })

  it('shown by somebody else and the same now, only of a step that names it and could have written that', () => {
    const wrote = ranStep('bash', 'echo x >> src/b.txt', 101_000)
    expect(toldLate(wrote, [], shownAt(101_000))).toStrictEqual(FILE)
    // In whole seconds, it may be the same moment.
    expect(toldLate(wrote, [], shownAt(100_000))).toStrictEqual(FILE)
    expect(toldLate(wrote, [], shownAt(99_900))).toStrictEqual([])
    expect(toldLate(ranStep('bash', 'make', 101_000), [], shownAt(101_000))).toStrictEqual([])
    // Named only by something else it ran, long before.
    const both: Worked = { run: { status: 'done', steps: [...wrote.run!.steps.map((s) => ({ ...s, at: 50_000 })), ...ranStep('bash', 'make', 101_000).run!.steps] } }
    expect(toldLate(both)).toStrictEqual(FILE)
    expect(toldLate(both, [], shownAt(101_000))).toStrictEqual([])
  })

  it('not of one that only ran it, or saved it, while somebody else wrote it', () => {
    const test = ranStep('bash', 'npx vitest run src/b.txt', 95_000, { ms: 10_000 })
    expect(toldLate(test)).toStrictEqual(FILE)
    expect(toldLate(test, [], shownAt(101_000, ranStep('write_file', 'src/b.txt', 100_000)))).toStrictEqual([])
    expect(toldLate(test, [], shownAt(101_000, ranStep('bash', 'cat src/b.txt', 100_000)))).toStrictEqual(FILE)
    const wrote = "echo x > src/b.txt && git add src/b.txt && git commit -qm 'b.txt'"
    expect(toldLate(ranStep('bash', "git -C . add src/b.txt && git commit -qm 'b.txt'", 101_000), [], shownAt(101_000))).toStrictEqual([])
    expect(toldLate(ranStep('bash', wrote, 101_000), [], shownAt(101_000))).toStrictEqual(FILE)
    // Shown by two, it has to be later than both.
    expect(toldLate(ranStep('bash', wrote, 101_000), [], [...shownAt(101_000), ...shownAt(99_000)])).toStrictEqual([])
  })

  it.each([
    ['cd ~/dev/loja && make', true],
    ['cd loja', true],
    ["git -C '/Users/ana/dev/Loja' status", true],
    ['ls loja/src', true],
    ['cd ~/dev/loja-azul && make', false],
    ['cd minha-loja', false],
    ['cd lojas', false],
    ['make', false]
  ])('who went into a place is told by its folder, named whole: %s', (command, went) => {
    expect(wentInto(ranStep('bash', command, 1), '/Users/ana/dev/loja')).toBe(went)
  })

  it('also with what a pattern would read as its own in the name', () => {
    expect([wentInto(ranStep('bash', "cd '/x/a+b (1)'", 1), '/x/a+b (1)'), wentInto(ranStep('bash', 'cd /x/aab', 1), '/x/a+b')]).toStrictEqual([true, false])
  })
})

const old = (file: string, secs = 3_600): void => utimesSync(join(repo, file), Date.now() / 1000, Date.now() / 1000 - secs)

describe('a repository the app did not open', () => {
  const names = (r: Read): string[] => r.files.map((f) => f.path).sort()
  it('tells what was committed there and what was not saved yet, and leaves out what was there before', async () => {
    put('src/before.ts', 'theirs, not saved\n')
    old('src/before.ts')
    put('src/a.ts', numbered(41))
    git('commit', '-qam', 'one')
    put('src/a.ts', numbered(42))
    git('commit', '-qam', 'two')
    put("it's new.ts", 'olá\n')
    rmSync(join(repo, 'gone.txt'))
    const status = git('status', '--porcelain')
    const r = await readRepo()
    expect(git('status', '--porcelain')).toBe(status)
    expect(Object.fromEntries(r.files.map((f) => [f.path, [f.state, f.adds, f.dels]]))).toEqual({ 'src/a.ts': ['changed', 2, 0], "it's new.ts": ['new', 1, 0], 'gone.txt': ['gone', 0, 1] })
    expect(r.patches["it's new.ts"]).toContain('+olá')
    expect(r.ages!['src/a.ts']!.length).toBeGreaterThan(0)
  })
  it('older commits of the same branch are not this work', async () => {
    put('src/a.ts', numbered(41))
    gitAt(7_200, 'commit', '-qam', 'yesterday')
    old('src/a.ts')
    put('b.ts', 'x\n')
    git('add', '.')
    git('commit', '-qm', 'now')
    expect(names(await readRepo())).toEqual(['b.ts'])
  })
  it('looking at a branch, or bringing the main one in, changes nothing; a rebase keeps what is its own', async () => {
    put('src/a.ts', numbered(41))
    git('commit', '-qam', 'mine')
    git('checkout', '-q', 'main')
    put('theirs.txt', 'x\n')
    git('add', '.')
    gitAt(7_200, 'commit', '-qm', 'theirs')
    old('theirs.txt')
    git('update-ref', 'refs/remotes/origin/main', 'main')
    git('checkout', '-q', 'work')
    git('rebase', '-q', 'main')
    expect(names(await readRepo())).toEqual(['src/a.ts'])
    // Someone reviewing it, in a folder of their own opened just now.
    const review = `${repo}-review`
    git('worktree', 'add', '-q', '--detach', review, 'work')
    expect(names(await readRepo(60, review))).toEqual([])
    git('worktree', 'remove', review)
  })
  it('a first commit, and one already sent to the main branch', async () => {
    const at = join(repo, 'nova')
    mkdirSync(at)
    const g = (...a: string[]): string => execFileSync('git', a, { cwd: at, env, encoding: 'utf8' })
    g('init', '-qb', 'main')
    writeFileSync(join(at, 'x.ts'), 'one\n')
    expect(names(await readRepo(60, at))).toEqual(['x.ts'])
    g('add', '.')
    expect(names(await readRepo(60, at))).toEqual(['x.ts'])
    g('commit', '-qm', 'start')
    g('update-ref', 'refs/remotes/origin/main', 'main')
    expect((await readRepo(60, at)).files).toMatchObject([{ path: 'x.ts', adds: 1, state: 'new' }])
  })
  it('a big change comes whole, in pieces', async () => {
    for (let f = 0; f < 100; f++) put(`src/f${f}.ts`, Array.from({ length: 60 }, (_, i) => `${Math.sin(f * 1000 + i)}\n`).join(''))
    git('add', '.')
    git('commit', '-qm', 'many')
    const r = await readRepo()
    expect(r.files).toHaveLength(100)
    expect(Object.keys(r.patches)).toHaveLength(100)
    expect(parsePatch(r.patches['src/f99.ts']!)[0]!.adds).toBe(60)
  })
  it('is found by the paths the commands name, once, and never the home folder nor a copy already known', async () => {
    const home = join(repo, '..')
    execFileSync('git', ['init', '-q'], { cwd: home, env })
    const p = new Places()
    p.add(`W=~/"x"; cd "${posix(repo)}/src" && cat a.ts; cd ~ && ls ${posix(home)}/nothing/here.txt; echo 'sed s/a/b/' https://github.com/a/b`)
    p.file(`${posix(repo)}/src/deep/new.ts`)
    const found = parseRepos(await shell(reposScript(p.paths), home, { HOME: posix(home) }))
    expect(found.map((f) => [posix(realpathSync.native(f.path)), f.branch])).toEqual([[posix(repo), 'work']])
    expect(parseRepos(await shell(reposScript(p.paths, [posix(repo)]), home, { HOME: posix(home) }))).toEqual([])
    git('worktree', 'add', '-q', '-b', 'side', `${repo}-side`)
    expect(parseRepos(await shell(reposScript([`${posix(repo)}-side`])))[0]).toMatchObject({ branch: 'side', main: expect.stringMatching(/it's a repo$/) })
    git('worktree', 'remove', `${repo}-side`)
  })

  it('comes with the time it is there, never more than it was, and without one when the answer is cut short', async () => {
    const asked = Date.now()
    const text = await shell(reposScript([posix(repo)]))
    const came = Date.now()
    const ahead = aheadBy(text, came)
    // The same clock as here: told in whole seconds, and a moment before it came.
    expect(ahead).toBeLessThanOrEqual(0)
    expect(ahead).toBeGreaterThan(asked - came - 1000)
    expect(aheadBy(text.replace(/TUCANO_CLOCK.*/su, ''), came)).toBeUndefined()
  })
  it('names folders in every way a command does', () => {
    const p = new Places()
    p.add('T=$HOME/dev/loja; cd ~/dev/loja/ && git -C ../api status; git clone https://github.com/a/site.git && python3 - <<EOF\nopen("/tmp/x y/z.py")\nEOF')
    expect(p.paths).toEqual(expect.arrayContaining(['~/dev/loja', '../api', 'site', '/tmp/x y/z.py']))
    expect(p.paths.some((x) => x.includes('github'))).toBe(false)
  })
  it('shows only what this work says is its own', () => {
    const r: Read = { files: ['a', 'b', 'c'].map((path) => ({ path, adds: 1, dels: 0, state: 'changed' as const })), more: 0, patches: { a: 'A', b: 'B', c: 'C' }, ages: { a: [1] } }
    const { set, patches } = repoSet({ id: 'x', path: '/w/loja', main: '/w/loja', branch: 'm' }, r, ['a'], new Set(['b']), 5_000)
    expect(set).toMatchObject({ id: 'x', name: 'loja', mine: ['a'], files: [{ path: 'a', at: 4_000 }, { path: 'b' }] })
    expect(patches).toEqual({ a: 'A', b: 'B' })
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
  it('files are told with what changed most first, and tests last', () => {
    const f = (path: string, adds: number) => ({ path, adds, dels: 0 })
    expect(mostFirst([f('test/a.ts', 99), f('src/b.ts', 1), f('src/latest.ts', 5), f('src/b.test.ts', 50)]).map((x) => x.path)).toEqual(['src/latest.ts', 'src/b.ts', 'test/a.ts', 'src/b.test.ts'])
  })
  it('the repository file is really untouched', () => expect(readFileSync(join(repo, 'gone.txt'), 'utf8')).toBe('bye\n'))
})
