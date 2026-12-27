// Which folders a command takes away, when that can be told by reading it, and whether they were made by the work under
// way: tidying up after itself (a test's folder, a copy to compare with) isn't deleting anything of the person's.
// It errs on the side of asking: anything not plain to read, or older than the work, is a delete like any other.
import { commandKinds, REGENERABLE, simpleCommands } from '../shared/actions'

export interface Removed {
  dir: string // the folder the command goes into first; '' where the agent's commands start
  paths: string[]
}

const ASSIGN = /^([A-Za-z_]\w*)=(.*)$/s
// They give a name another value, or put in a folder what was somewhere else, past what is read here.
const BLIND = new Set(['eval', 'source', '.', 'mv', 'ln', 'rsync', 'mount', 'pushd', 'popd', 'alias', 'function', 'trap'])
const NAMES = new Set(['read', 'export', 'declare', 'typeset', 'local', 'unset', 'for', 'select', 'readonly', 'mapfile', 'getopts', 'printf'])
const join = (dir: string, p: string): string => (/^([~/]|[A-Za-z]:)/.test(p) || !dir ? p : `${dir}/${p}`)

export function foldersRemoved(command: string): Removed | undefined {
  const all = simpleCommands(command)
  if (all.flat().some((x) => /^[A-Za-z_]\w*(\+=|\[)/.test(x))) return undefined // a name added to, or a list
  const vars = new Map<string, string | undefined>()
  const expand = (t: string): string | undefined => {
    let known = true
    const out = t.replace(/\$(?:\{(\w+)\}|(\w+))/g, (_, a?: string, b?: string) => {
      const name = a ?? b!
      if (name === 'HOME' && !vars.has(name)) return '~'
      const v = vars.get(name)
      if (v === undefined) known = false
      return v ?? ''
    })
    return known && !/[$`*?[\]{}]/.test(out) && !/.~/.test(out) ? out : undefined
  }
  let dir = ''
  let i = 0
  for (; i < all.length; i++) {
    const w = all[i]!
    if (w.length && w.every((x) => ASSIGN.test(x)))
      for (const x of w) {
        const [, name, value] = ASSIGN.exec(x)!
        if (vars.has(name!)) return undefined
        vars.set(name!, expand(value!))
      }
    else if (w[0] === 'set' && w.slice(1).every((x) => /^[-+][a-z]+$|^pipefail$/.test(x))) continue
    else if (w[0] === 'cd' && w.length === 2) {
      const to = expand(w[1]!)
      if (!to || to === '-') return undefined
      dir = join(dir, to)
    } else break
  }
  const paths: string[] = []
  let moved = false // it goes into another folder on the way
  for (const w of all.slice(i)) {
    const head = w[0] ?? ''
    if (BLIND.has(head)) return undefined
    if (head === 'cd') moved = true
    // A name given another value from here on can't be told any more.
    for (const x of w) if (ASSIGN.test(x)) vars.set(ASSIGN.exec(x)![1]!, undefined)
    if (NAMES.has(head)) for (const x of w.slice(1)) vars.set(x.replace(/=.*$/s, ''), undefined)
    if (!commandKinds(w, 0).includes('delete')) continue
    if (head !== 'rm') return undefined
    for (const raw of w.slice(1).filter((x) => !x.startsWith('-'))) {
      if (REGENERABLE.test(raw)) continue
      const p = expand(raw)
      if (!p || (moved && join('', p) === p && !/^([~/]|[A-Za-z]:)/.test(p))) return undefined
      const at = join(dir, p).replace(/(.)\/+$/, '$1')
      if (/^([~/.]|[A-Za-z]:|\.\.)$/.test(at) || /(^|\/)\.\.?$/.test(at)) return undefined
      paths.push(at)
    }
  }
  return paths.length ? { dir, paths } : undefined
}

const MARK = 'TUCANO_MADE'
const sq = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`
const at = (p: string): string => (p === '~' ? '"$HOME"' : p.startsWith('~/') ? `"$HOME"/${sq(p.slice(2))}` : sq(p))

// Says so only if every one of them is gone already, or it and all that is in it came to be in the last `secs`. By when
// each was created: what is moved or copied with its dates into one is still seen as older. (Packages come with old
// dates of their own, and one command brings them back.)
export function madeSinceScript(r: Removed, secs: number): string {
  return [
    '# Tucano: whether this work made what it takes away',
    ...(r.dir ? [`[ -d ${at(r.dir)} ] || exit 0`] : []),
    `s=$(($(date +%s)-${Math.max(0, Math.ceil(secs))})); t=$(date -d "@$s" +%Y%m%d%H%M.%S 2>/dev/null || date -r "$s" +%Y%m%d%H%M.%S) || exit 0`,
    'f=$(mktemp) && touch -t "$t" "$f" || exit 0',
    'made() { [ ! -L "$1" ] || return 1; [ -e "$1" ] || return 0; [ -z "$(find "$1" -name node_modules -prune -o ! -newerBm "$f" -print 2>&1 | head -n 1)" ]; }',
    `ok=1; for p in ${r.paths.map(at).join(' ')}; do made "$p" || ok=0; done; rm -f "$f"; echo "${MARK} $ok"`
  ].join('\n')
}
export const saidMadeSince = (text: string): boolean => new RegExp(`^${MARK} 1\\r?$`, 'm').test(text)
