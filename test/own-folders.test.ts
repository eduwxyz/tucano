// Tidying up what the work itself made isn't a delete that waits for a person (src/core/own-folders.ts).
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { foldersRemoved, madeSinceScript, mayBring, saidMadeSince } from '../src/core/own-folders'
import { mayName, onlyChecks, onlyLooks, takenAway, writesTo } from '../src/shared/actions'
import { isWin, shellCommand } from '../src/core/platform'

describe('which folders a command takes away', () => {
  const of = (c: string) => foldersRemoved(c)?.paths
  it('told by its names and the folder it goes into', () => {
    expect(of('D=~/dev/apoio; T=$D/t1; rm -rf $T; mkdir -p $T/home; cd $T && ls')).toEqual(['~/dev/apoio/t1'])
    expect(of('cd ~/dev/loja && B=~/dev/apoio/novo && mkdir -p $B && cp a.ts $B/a.ts && npm test; rm -rf $B')).toEqual(['~/dev/apoio/novo'])
    expect(of("cd ~/dev/loja && python3 - <<'EOF'\nprint(1)\nEOF\nnpm test; rm -rf ../apoio/antigo")).toEqual(['~/dev/loja/../apoio/antigo'])
    expect(of('git add -A && git commit -qm "x" ; D=~/a; rm -rf "$D/t1" $D/h2')).toBeUndefined() // named halfway: maybe never
    expect(of('set -euo pipefail\nR=~/a\ncd "$R" && ls && rm -rf ~/b')).toEqual(['~/b'])
    expect(of('D=~/a; git commit -qm "x"; rm -rf "$D/t1" ${D}/h2')).toEqual(['~/a/t1', '~/a/h2'])
  })
  it('and not when anything about it can’t be read for sure', () => {
    for (const c of [
      'rm -rf $T', 'rm -rf ~', 'rm -rf .', 'rm -rf ..', 'rm -rf /', 'rm -rf ~/dev/*', 'rm -rf "$(pwd)"', 'T=~/a; T=~/b; rm -rf $T', 'T=~/a; for T in x y; do rm -rf $T; done',
      'T=~/a; read T; rm -rf $T', 'T=~/a; T+=/b; rm -rf $T', 'T=(~/a ~/b); T[0]=~/c; rm -rf $T', 'while T=$(next); do rm -rf $T; done', 'T=~/a; printf -v T %s ~/b; rm -rf $T', 'mv ~/docs ~/a; rm -rf ~/a', 'cd a; ls; cd b; rm -rf c', 'eval "x"; rm -rf ~/a', 'bash -c "rm -rf ~/a"', 'find ~/a -delete', 'ls | xargs rm -rf', 'rm -rf ~/a; git clean -fd', 'rm -rf ~/a; git stash drop', 'sudo rm -rf ~/a', 'cd -; rm -rf a', 'rm -rf ~/a/..'
    ])
      expect(of(c), c).toBeUndefined()
  })
})

describe('what the person deciding is told goes', () => {
  it('in words they can check', () => {
    expect(takenAway('cd ~/dev && D=~/a; T=$D/t1; rm -rf $T "$X/y"; git stash drop -q; git commit -m "rm -rf z"')).toEqual(['~/a/t1', '$X/y', 'git stash drop -q'])
    expect(takenAway('npm test')).toEqual([])
  })
})

describe('a command that only looks', () => {
  it('and one that may change something', () => {
    for (const c of ['cd ~/a && cat x.ts | head -20 2>/dev/null', 'git -C ~/a log --oneline -3; git diff', "sed -n '1,9p' x.ts 2>&1", 'grep -n "() => x" a.ts', 'for f in a b; do echo $f; cat $f; done', 'if [ -f a ]; then cat a; else echo no; fi', 'cat l | while IFS= read -r f; do wc -l "$f"; done', 'if [[ -f a ]]; then cat a; else exit 1; fi', 'while :; do cat a; break; done', 'if command -v rg; then rg x; fi', 'find . -name x | xargs grep y', 'ls | xargs -n 1', 'sleep 10 && cat x.ts', 'until grep -q ok x.log; do sleep 1; done', 'time cat x.ts', 'time -p cat x.ts']) expect(onlyLooks(c), c).toBe(true)
    for (const c of ['cat > x.ts <<EOF\na\nEOF', 'echo a >> x.ts', "sed -i '' s/a/b/ x.ts", 'python3 x.py', 'git checkout x.ts', 'cat a | tee x.ts', 'npm test', 'find . -delete', 'for f in *.ts; do sed -i s/a/b/ $f; done', 'if [ -f a ]; then rm a; else touch a; fi', 'while read f; do prettier --write $f; done < l', 'until make; do sleep 1; done', '! make', 'time make', 'grep -rl a . | xargs sed -i s/a/b/', 'sort -uo x.ts x.ts', "awk -i inplace '{print}' x.ts", 'git diff --output=x.ts', 'command make', 'find . -name x -fprint out', '']) expect(onlyLooks(c), c).toBe(false)
  })

  it.each(['npx vitest run a.test.ts', 'CI=1 npm test -- a.ts | tail -5', 'npm run lint', 'pnpm typecheck && cat a', './node_modules/.bin/eslint a.ts', 'npx playwright test a', 'go test ./...', "git add -A && git commit -qm 'a b'", 'python3 -m pytest a.py', 'for f in a b; do npx tsc --noEmit; done', 'timeout -k 5 120 npx vitest run a > /tmp/out.log 2>&1', 'env CI=1 npx jest a | tee out.log', 'source .venv/bin/activate && pytest a.py', 'uv run pytest a.py', 'node --test a.mjs', 'npx prettier --check a.ts', 'time -p npx vitest run a.ts'])('known, when it at most tests, lints or saves in Git: %s', (c) => {
    expect(onlyChecks(c)).toBeTruthy()
  })

  it.each(['npx eslint --fix a.ts', 'npm run lint:fix', 'npx vitest run -u a.test.ts', 'npx prettier a.ts', 'node a.mjs', 'npm run build', 'npx vitest run; make', 'python3 fix.py', 'go build', ''])('and one that may do more: %s', (c) => {
    expect(onlyChecks(c)).toBeFalsy()
  })

  it('says which files it writes', () => {
    expect(writesTo("cat > 'a b.ts' <<EOF\nx\nEOF")).toStrictEqual(['a b.ts'])
    expect(writesTo('npm test 2>&1 | tee -a out.log')).toStrictEqual(['out.log'])
    expect(writesTo("echo 'x > y.ts'; cp a.ts b.ts 2>/dev/null")).toStrictEqual(['/dev/null', 'b.ts'])
    expect(writesTo('git -C repo mv a.ts b.ts && rm -f c.ts')).toStrictEqual(['a.ts', 'b.ts', 'c.ts'])
    expect(writesTo('cp x/a.ts b.ts lib/; mv c.ts d.ts')).toStrictEqual(['lib/a.ts', 'lib/b.ts', 'd.ts', 'c.ts'])
    expect(writesTo('sed -n 1p a.ts; grep x b.ts')).toStrictEqual([])
    expect(writesTo('cp -t lib x/a.ts b.ts')).toStrictEqual(['lib/a.ts', 'lib/b.ts'])
    expect(writesTo('install --target-directory=lib/ a.ts')).toStrictEqual(['lib/a.ts'])
    expect(writesTo('npx prettier -w a.ts; gofmt -w b.go; npx biome check --apply c.ts')).toStrictEqual(['prettier', 'a.ts', 'b.go', 'biome', 'check', 'c.ts'])
    expect(writesTo('wc -w a.ts; npm -w web test b.ts; npm -w prettier test b.ts; docker run -w /app node prettier a.ts')).toStrictEqual([])
    expect(writesTo("node - <<'E'\nconst f = () => b.ts\nE")).toStrictEqual([])
  })

  it.each(['cat a.ts; cp a.ts b.ts', 'npm test a.ts > out.log', 'cd lib && rm -f a.ts', 'cat a.ts; make'])('that says all it writes: %s', (c) => {
    expect(mayName(c)).not.toContain('a.ts')
  })

  it.each(['python3 fix.py a.ts', 'F=a.ts; cp b.ts "$F"', 'F=a.ts; cat b.ts > "$F"', 'export F=a.ts; sed -i s/a/b/ "$F"', 'for f in a.ts b.ts; do sed -i s/a/b/ "$f"; done', 'find . -name a.ts | xargs sed -i s/a/b/', String.raw`python fix.py src\a.ts`])('that may write a file and not say so: %s', (c) => {
    expect(mayName(c)).toContain('a.ts')
  })
})

describe.skipIf(isWin)('whether this work made them', () => {
  const run = (paths: string[], secs: number, dir = '', plain = false): boolean => {
    const s = shellCommand(madeSinceScript({ dir, paths }, secs, plain))
    return saidMadeSince(execFileSync(s.file, s.args, { encoding: 'utf8', env: s.env }))
  }
  it('new, or not there at all; never one with something older in it, a link, or gone into a folder that isn’t there', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), "it's own-")))
    mkdirSync(join(root, 'theirs'))
    writeFileSync(join(root, 'theirs', 'thesis.txt'), 'x')
    await new Promise((r) => setTimeout(r, 3_100))
    mkdirSync(join(root, 'new', 'deep'), { recursive: true })
    mkdirSync(join(root, 'new', 'node_modules'))
    for (const f of ['deep/a.txt', 'node_modules/b.js']) writeFileSync(join(root, 'new', f), 'x')
    utimesSync(join(root, 'new', 'node_modules', 'b.js'), 1_000, 1_000) // packages come with an old date
    const [fresh, theirs] = [join(root, 'new'), join(root, 'theirs')]
    const told = run([fresh, join(root, 'nothing')], 2)
    // A disk that doesn't keep when files were made has every one of them asked about.
    if (process.platform === 'darwin') expect(told).toBe(true)
    expect(run([fresh, theirs], 2)).toBe(false)
    expect(run([fresh], 2, join(root, 'nowhere'))).toBe(false)
    symlinkSync(theirs, join(root, 'link'))
    expect(run([join(root, 'link')], 2)).toBe(false)
    renameSync(theirs, join(fresh, 'moved'))
    expect(run([fresh], 2)).toBe(false)
  }, 20_000)

  it('unpacked or copied with old dates it is still new, unless something may have been brought in', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'own-')))
    const sh = (c: string): void => void execFileSync('/bin/bash', ['-c', c], { cwd: root })
    sh('mkdir theirs src && echo x > theirs/thesis.txt && echo y > src/a.txt && touch -t 202001010000 src/a.txt src')
    await new Promise((r) => setTimeout(r, 3_100))
    sh('mkdir out && tar -cf - src | tar -xf - -C out && cp -Rp src copy')
    const at = (p: string): string => join(root, p)
    // Where a folder's dates can be read. (On a Mac they always are; without them it asks, as for any other.)
    if (process.platform === 'darwin') {
      expect([run([at('out')], 2), run([at('copy')], 2)]).toEqual([false, false])
      expect([run([at('out')], 2, '', true), run([at('copy')], 2, '', true)]).toEqual([true, true])
    }
    // The person's own folder, as it was or with everything in it written again.
    expect(run([at('theirs')], 2, '', true)).toBe(false)
    sh('echo z > theirs/new.txt && rm theirs/thesis.txt')
    expect(run([at('theirs')], 2, '', true)).toBe(false)
    sh('mkdir deep && mkdir deep/theirs2 && true')
    expect(run([at('src')], 2, '', true)).toBe(false)
  }, 20_000)
  it('what may bring something in', () => {
    for (const c of ['mv ~/docs out', 'ln a b', 'chmod -R u+w x', 'python3 -c "import shutil; shutil.move(1, 2)"', 'node -e "fs.renameSync(a, b)"', 'x'.repeat(4_000)]) expect(mayBring(c), c).toBe(true)
    for (const c of ['git archive main | tar -x -C out', 'cp -a a b', 'npm test', 'sed -i s/remove/x/ a.ts', 'ls linha']) expect(mayBring(c), c).toBe(false)
  })
})
