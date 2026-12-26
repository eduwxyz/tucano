// Separate copies of a project (src/core/work-copies.ts), with real repositories: where one starts, what it says was
// left out, and when it may be put away. What matters most: nothing unsaved or unmerged is ever deleted.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, lutimesSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import { shellActions } from '../src/shared/actions'
import { shellCommand } from '../src/core/platform'
import { askAbout, COPY_ASK_DAYS, COPY_TRIM_DAYS, discardScript, goodBranch, openCopyScript, openedText, parseOpened, parsePutAway, putAwayScript, slugOf, type Opened, type PutAway } from '../src/core/work-copies'

type Copy = Extract<Opened, { state: 'opened' | 'reused' }>
let root: string, work: string, mine: string, theirs: string
const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b.c' }
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
const sh = (script: string): Promise<string> =>
  new Promise((r) => {
    const s = shellCommand(script, env)
    execFile(s.file, s.args, { cwd: work, env: s.env, windowsVerbatimArguments: s.verbatim }, (_e, out, err) => r(`exit code 0\n--- stdout ---\n${out}${err}`))
  })
const open = async (topic: string, branch?: string, project = mine): Promise<Opened> => parseOpened(await sh(openCopyScript({ project, topic, ...(branch ? { branch } : {}) })))!
const opened = async (topic: string, branch?: string): Promise<Copy> => {
  const c = await open(topic, branch)
  if (c.state !== 'opened' && c.state !== 'reused') throw new Error(JSON.stringify(c))
  return c
}
const look = async (c: Copy, idle = false): Promise<PutAway | undefined> => parsePutAway(await sh(putAwayScript({ ...c, ours: c.made }, idle)))
const putAway = async (c: Copy, idle = false): Promise<string | undefined> => (await look(c, idle))?.state
// Nobody has touched it, nor these files of it, for this many days.
const untouched = (c: Copy, days: number, ...files: string[]): void => {
  const at = Date.now() / 1000 - days * 86_400 - 600
  const own = git(c.path, 'rev-parse', '--absolute-git-dir')
  for (const f of [join(own, 'index'), join(own, 'logs', 'HEAD'), ...files.map((x) => join(c.path, x))]) lutimesSync(f, at, at)
}
const installed = (c: Copy): void => (mkdirSync(join(c.path, 'node_modules', 'x'), { recursive: true }), writeFileSync(join(c.path, 'node_modules', 'x', 'i.js'), 'x'))
const commit = (dir: string, file: string, text: string): void => (writeFileSync(join(dir, file), text), git(dir, 'add', '.'), void git(dir, 'commit', '-qm', file))
const slashed = (p: string): string => p.replaceAll('\\', '/') // as git writes it on Windows: C:/…
const branches = (): string[] => git(mine, 'branch', '--format=%(refname:short)').split('\n')

beforeEach(() => {
  setLang('pt')
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'copies-')))
  work = join(root, 'the app', 'work') // the agent's folder has a space in it on a Mac
  mkdirSync(work, { recursive: true })
  const seed = join(root, 'seed')
  mkdirSync(seed)
  git(seed, 'init', '-qb', 'main')
  writeFileSync(join(seed, '.gitignore'), '.env\nnode_modules\n')
  commit(seed, 'a.txt', 'one\n')
  git(root, 'clone', '-q', '--bare', seed, 'loja.git')
  mine = join(root, 'my loja')
  theirs = join(root, 'theirs')
  git(root, 'clone', '-q', 'loja.git', mine)
  git(root, 'clone', '-q', 'loja.git', theirs)
})

describe('opening one', () => {
  it('starts from what the repository has now, on a branch of its own, and leaves the person’s folder as it was', async () => {
    commit(theirs, 'b.txt', 'new\n')
    git(theirs, 'push', '-q')
    writeFileSync(join(mine, 'a.txt'), 'half done\n')
    writeFileSync(join(mine, '.env'), 'KEY=1')
    const c = await opened('Corrigir o botão')
    expect(c).toMatchObject({ state: 'opened', branch: 'corrigir-o-botao', base: 'origin/main', fetched: true, main: slashed(mine), path: slashed(join(work, 'copies', 'my-loja-corrigir-o-botao')), unsaved: 1, ahead: 0, on: 'main', env: ['.env'] })
    expect(readFileSync(join(c.path, 'b.txt'), 'utf8')).toBe('new\n')
    expect(readFileSync(join(c.path, 'a.txt'), 'utf8')).toBe('one\n')
    expect(readFileSync(join(mine, 'a.txt'), 'utf8')).toBe('half done\n')
    expect(git(mine, 'branch', '--show-current')).toBe('main')
    const said = openedText(c, { project: mine })
    expect(said).toContain('1 arquivos')
    expect(said).toContain('.env')
    expect(said).not.toContain('KEY=1')
  })

  it('two works get two copies, and the same name twice does too', async () => {
    const [a, b] = [await opened('Azul'), await opened('azul')]
    expect([a.branch, b.branch]).toEqual(['azul', 'azul-2'])
    expect(a.path).not.toBe(b.path)
  })

  it('goes on with a branch that exists: one only in the repository, one with a copy already, and never the person’s', async () => {
    git(theirs, 'checkout', '-qb', 'pr/7')
    commit(theirs, 'c.txt', 'pr\n')
    git(theirs, 'push', '-qu', 'origin', 'pr/7')
    const c = await opened('revisar', 'pr/7')
    expect(existsSync(join(c.path, 'c.txt'))).toBe(true)
    expect(await opened('de novo', 'pr/7')).toMatchObject({ state: 'reused', path: c.path })
    expect(await open('x', 'main')).toEqual({ state: 'busy', path: slashed(mine) })
    expect(await open('x', 'nada')).toEqual({ state: 'nobranch' })
  })

  it('says so when there is nothing to copy, and works offline from what the computer has', async () => {
    const bare = join(root, 'plain')
    mkdirSync(bare)
    expect(await open('x', undefined, join(root, 'nope'))).toEqual({ state: 'missing' })
    expect(await open('x', undefined, bare)).toEqual({ state: 'nogit' })
    git(bare, 'init', '-qb', 'main')
    commit(bare, 'a', 'a')
    expect(await open('x', undefined, bare)).toEqual({ state: 'noremote' })
    git(mine, 'remote', 'set-url', 'origin', join(root, 'gone.git'))
    const c = await opened('sem rede')
    expect(c).toMatchObject({ state: 'opened', fetched: false })
    expect(openedText(c, { project: mine })).toContain('Não deu pra buscar')
  })

  it('runs no hook of the project, takes no command in a name, and asks for nothing an agent couldn’t do', async () => {
    writeFileSync(join(mine, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch "$HOOKED"\n', { mode: 0o755 })
    env['HOOKED'] = join(root, 'hooked')
    await opened("a'; touch pwned; '$(touch pwned)")
    expect(existsSync(join(work, 'pwned')) || existsSync(join(mine, 'pwned')) || existsSync(join(root, 'hooked'))).toBe(false)
    expect(['--force', 'a b', 'a;b', '../x', 'a..b', '$(x)', 'x.lock'].some(goodBranch)).toBe(false)
    expect(['main', 'pr/7', 'eduardo/fix_1.2'].every(goodBranch)).toBe(true)
    expect(slugOf('Página nova: preços!')).toBe('pagina-nova-precos')
    expect(shellActions(openCopyScript({ project: '~/x', topic: 'y' }))).toEqual([])
  })
})

describe('putting one away', () => {
  it('goes, with its branch, once its commits are in the repository: as they are, or as one', async () => {
    const plain = await opened('direto')
    commit(plain.path, 'd.txt', 'd\n')
    expect(await putAway(plain, true)).toBe('kept') // not in the repository yet, however old
    git(plain.path, 'push', '-q', 'origin', 'HEAD:main')
    expect(await putAway(plain)).toBe('removed')

    const squashed = await opened('junto')
    commit(squashed.path, 'e.txt', 'e\n')
    commit(squashed.path, 'e.txt', 'e2\n')
    git(squashed.path, 'push', '-q', 'origin', 'HEAD:refs/heads/junto')
    expect(await putAway(squashed, true)).toBe('kept') // pushed is not merged
    git(theirs, 'pull', '-q')
    git(theirs, 'merge', '-q', '--squash', 'origin/junto')
    git(theirs, 'commit', '-qm', 'junto (#1)')
    commit(theirs, 'f.txt', 'later\n')
    git(theirs, 'push', '-q')
    expect(await putAway(squashed)).toBe('removed')
    expect(existsSync(plain.path) || existsSync(squashed.path)).toBe(false)
    expect(branches()).toEqual(['main'])
    expect(await putAway(squashed)).toBe('gone')
  })

  it('stays with anything unsaved, whatever its age, and with a process working in it', async () => {
    const c = await opened('meio')
    writeFileSync(join(c.path, 'new.txt'), 'x')
    expect(await putAway(c, true)).toBe('kept')
    rmSync(join(c.path, 'new.txt'))
    writeFileSync(join(c.path, 'a.txt'), 'x')
    expect(await putAway(c, true)).toBe('kept')
    git(c.path, 'checkout', '-q', 'a.txt')
    const server = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30_000)'], { cwd: c.path })
    await new Promise((r) => server.once('spawn', r))
    expect(await putAway(c, true)).toBe('kept')
    server.kill()
    await new Promise((r) => server.once('close', r))
    expect(await putAway(c)).toBe('kept') // nothing done in it yet: a day
    expect(await putAway(c, true)).toBe('removed')
  })

  it('keeps a branch it didn’t make, one the agent moved to, and everything when the repository can’t be asked', async () => {
    git(mine, 'branch', 'dela')
    const c = await opened('segue', 'dela')
    expect(await putAway(c, true)).toBe('removed')
    expect(branches()).toContain('dela')
    const moved = await opened('troca')
    git(moved.path, 'checkout', '-qb', 'outro')
    commit(moved.path, 'g.txt', 'g\n')
    git(moved.path, 'checkout', '-q', 'troca')
    expect(await putAway(moved, true)).toBe('removed')
    expect(branches()).toContain('outro')
    const off = await opened('fora')
    commit(off.path, 'h.txt', 'h\n')
    git(off.path, 'push', '-q', 'origin', 'HEAD:main')
    git(mine, 'remote', 'set-url', 'origin', join(root, 'gone.git'))
    expect(await putAway(off, true)).toBe('kept')
  })

  it('left for days, it loses what was installed in it, and nothing that Git doesn’t ignore or that isn’t in the copy', async () => {
    const c = await opened('parado')
    installed(c)
    mkdirSync(join(c.path, 'venv')) // not ignored here: someone's folder with that name
    writeFileSync(join(c.path, 'venv', 'mine.txt'), 'x')
    writeFileSync(join(c.path, '.env'), 'KEY=1')
    untouched(c, COPY_TRIM_DAYS - 1, 'node_modules', '.env', 'venv/mine.txt')
    expect(await look(c)).toEqual({ state: 'kept', fresh: true })
    expect(existsSync(join(c.path, 'node_modules'))).toBe(true)
    untouched(c, COPY_TRIM_DAYS, '.env', 'venv/mine.txt')
    expect(await look(c)).toEqual({ state: 'kept', fresh: true }) // the dependencies came in today
    untouched(c, COPY_TRIM_DAYS, 'node_modules', '.env', 'venv/mine.txt')
    expect(await look(c)).toEqual({ state: 'kept', fresh: true, trimmed: true })
    expect(existsSync(join(c.path, 'node_modules'))).toBe(false)
    expect(existsSync(join(c.path, '.env')) && existsSync(join(c.path, 'venv', 'mine.txt'))).toBe(true)

    const linked = await opened('ligado')
    const theirs = join(root, 'their modules')
    mkdirSync(theirs)
    writeFileSync(join(theirs, 'keep.js'), 'x')
    writeFileSync(join(linked.path, 'w.txt'), 'x')
    symlinkSync(theirs, join(linked.path, 'node_modules'), 'junction')
    untouched(linked, COPY_TRIM_DAYS, 'w.txt', 'node_modules')
    await look(linked)
    expect(existsSync(join(theirs, 'keep.js'))).toBe(true)
  })

  it('left for longer: asks about what exists only in it, and goes by itself when the server has all of it', async () => {
    const c = await opened('largado')
    commit(c.path, 'l.txt', 'l\n')
    commit(c.path, 'm.txt', 'm\n')
    writeFileSync(join(c.path, 'n.txt'), 'n')
    untouched(c, COPY_ASK_DAYS - 1, 'n.txt')
    expect((await look(c))?.only).toBeUndefined()
    untouched(c, COPY_ASK_DAYS, 'n.txt')
    expect(await look(c)).toEqual({ state: 'kept', only: { files: 1, commits: 2 } })
    expect(await look(c)).toEqual({ state: 'kept', only: { files: 1, commits: 2 } }) // looking isn't working in it
    git(c.path, 'push', '-q', 'origin', 'HEAD:refs/heads/outro-nome')
    untouched(c, COPY_ASK_DAYS, 'n.txt')
    expect((await look(c))?.only).toEqual({ files: 1, commits: 0 })
    rmSync(join(c.path, 'n.txt'))
    untouched(c, COPY_ASK_DAYS)
    expect(await putAway(c)).toBe('removed')
    expect(branches()).toContain('largado')

    const off = await opened('sem rede')
    commit(off.path, 'o.txt', 'o\n')
    git(mine, 'remote', 'set-url', 'origin', join(root, 'gone.git'))
    untouched(off, COPY_ASK_DAYS)
    expect(await look(off)).toEqual({ state: 'kept' }) // it can't tell: nobody is asked
  })

  it('goes when its pull request was closed, and not when it is open or has more than was sent', async () => {
    const bin = join(root, 'bin')
    mkdirSync(bin)
    const c = await opened('fechado')
    commit(c.path, 'p.txt', 'p\n')
    const says = (state: string, head: string): void => writeFileSync(join(bin, 'gh'), `#!/bin/sh\necho "${state} ${head}"\n`, { mode: 0o755 })
    const path = env['PATH']
    env['PATH'] = `${bin}${process.platform === 'win32' ? ';' : ':'}${path}`
    try {
      says('OPEN', git(c.path, 'rev-parse', 'HEAD'))
      expect(await putAway(c, true)).toBe('kept')
      says('CLOSED', git(c.path, 'rev-parse', 'HEAD~1'))
      expect(await putAway(c, true)).toBe('kept')
      says('CLOSED', git(c.path, 'rev-parse', 'HEAD'))
      writeFileSync(join(c.path, 'q.txt'), 'q')
      expect(await putAway(c, true)).toBe('kept')
      rmSync(join(c.path, 'q.txt'))
      expect(await putAway(c)).toBe('removed')
    } finally {
      env['PATH'] = path
    }
  })

  it('thrown away on the person’s word, unless it changed after the question', async () => {
    const c = await opened('fora')
    commit(c.path, 'r.txt', 'r\n')
    writeFileSync(join(c.path, 's.txt'), 's')
    const discard = async (minutes: number): Promise<string | undefined> => parsePutAway(await sh(discardScript({ ...c, ours: true }, minutes)))?.state
    expect(await discard(60)).toBe('kept')
    untouched(c, 1, 'r.txt', 's.txt')
    expect(await discard(60)).toBe('removed')
    expect(existsSync(c.path)).toBe(false)
    expect(branches()).toEqual(['main'])
    const said = askAbout([{ copy: { ...c, id: 'x', agentId: 'a', conversationId: 'c', ours: true, createdAt: 0 }, only: { files: 1, commits: 2 } }])
    expect(said.text).toContain('Um trabalho meu está parado há 5 dias')
    expect(said.text).toContain('- my loja · fora: 1 arquivo não salvo e 2 mudanças salvas que nunca foram enviadas')
    expect(said.decision.options).toEqual([{ label: 'Jogar fora my loja · fora', description: '1 arquivo não salvo e 2 mudanças salvas que nunca foram enviadas' }])
  })
})
