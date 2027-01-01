// What a piece of work changed in files, for the person to see (Run.changes): in each separate copy of a project the app
// opened for it (src/core/work-copies.ts), in any other repository its commands or its file tools went into, and what it
// wrote with the file tools anywhere else. Git says what changed, as the work goes on and when each reply ends. The list
// of files goes with the message; the patches are kept apart, like a step's output, for whoever asked for the work and
// for admins.
import { gunzipSync, constants } from 'node:zlib'
import { basename } from 'node:path'
import { parsePatch, type ChangeSet, type FileChange } from '../shared/patch'
import { mayName, onlyChecks, onlyLooks, waits, writesTo } from '../shared/actions'
import type { Message, Run, Step } from '../shared/types'
import { isCopyScript, type WorkCopy } from './work-copies'

const MARK = 'TUCANO_CHANGES'
const MAX_FILES = 150
const PATCH_BYTES = 600_000 // of patch, before it is packed
const PACKED = 24_000 // characters each time: what a command prints comes back cut past 30,000
const MAX_PIECES = 16
const FILE_PATCH = 60_000 // characters kept of one file's patch
export const EDITS = 'edits' // the set of what the file tools wrote outside any copy

// Where the patches of one set are kept, among the message's step outputs.
export const changesKey = (setId: string): string => `changes:${setId}`

const sq = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`

const SETUP = ['export GIT_OPTIONAL_LOCKS=0', 'g() { git -c core.quotepath=off -c color.ui=never "$@"; }']

// Read only: it never touches the place's index, so nothing the agent is doing there changes under it. What it tells
// goes packed; what is too long for one command's answer is asked for in pieces, each from a character on and by the
// clock of the first, so that they fit together.
export interface Piece {
  from: number
  clock: number
}
const packed = (cd: string, body: string[], next?: Piece): string =>
  [
    '# Tucano: what this work changed',
    ...SETUP,
    `cd ${sq(cd)} 2>/dev/null || exit 0`,
    // How long ago each file of a list (NUL between them) was written, by that computer's own clock: whose work it is (touchedBy).
    next ? `now=${next.clock}` : 'now=$(date +%s)',
    'ages() { head -c 40000 | while IFS= read -r -d "" f; do m=$(date -r "./$f" +%s 2>/dev/null) && printf "%s\t%s\n" $((now-m)) "$f"; done | head -n 400; }',
    'fresh() { while IFS= read -r -d "" f; do git -c core.quotepath=off -c color.ui=never diff --no-ext-diff --no-index -- /dev/null "$f" 2>/dev/null; done; }',
    'tell() {',
    ...body,
    '}',
    "z=$(tell | gzip -nc | base64 | tr -d '\\r\\n')",
`echo "${MARK} \${#z} $now $(printf '%s' "$z" | cksum | cut -d' ' -f1)"; printf '%s\n' "\${z:${next?.from ?? 0}:${PACKED}}"; true`
  ].join('\n')

// A copy the app opened: everything in it since it left the main branch is the work's.
export const changesScript = (c: Pick<WorkCopy, 'path' | 'base' | 'commit'>, next?: Piece): string =>
  packed(
    c.path,
    [
      `b=$(g merge-base HEAD ${sq(c.base)} 2>/dev/null) || b=${sq(c.commit)}`,
      'g diff --no-ext-diff --numstat -M "$b" -- | head -n 400',
      'g ls-files --others --exclude-standard | head -n 100 | sed "s/^/new\t/"',
      `echo ${MARK}_AGES`,
      '{ g diff --no-ext-diff --name-only --no-renames -z "$b" --; g ls-files -z --others --exclude-standard; } | ages',
      `echo ${MARK}_PATCH`,
      `{ g diff --no-ext-diff -M "$b" --; g ls-files -z --others --exclude-standard | head -c 20000 | fresh; } | head -c ${PATCH_BYTES}`
    ],
    next
  )

// Any other repository, which may be the person's own folder with work of theirs in it: only the files committed there
// from `since` on, or written since and not committed. What Git itself brought (a pull, a merge, a branch looked at) is
// nobody's change. They are compared with where the first of those commits left from; brought up to date with the main
// branch on the way, with that. `since` is a moment of that computer's own clock, in seconds, and not "so long ago": it
// may be long until this runs, and what the work did first would be left out.
export const repoScript = (path: string, since: number, next?: Piece): string =>
  packed(
    path,
    [
      `since=${Math.floor(since)}; empty=$(git hash-object -t tree /dev/null); head=$(git rev-parse -q --verify HEAD) || head=$empty`,
      COMMITS,
      'b=; if [ $head != $empty ]; then',
      '  while read -r t c; do [ -n "$c" ] && git merge-base --is-ancestor $c $head 2>/dev/null || continue; b=$(git rev-parse -q --verify "$c^") || b=$empty; break; done <<< "$log"',
      '  r=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD); [ -n "$r" ] || for x in main master; do [ -n "$r" ] || ! git show-ref --quiet --verify refs/remotes/origin/$x || r=origin/$x; done',
      '  m=; [ -z "$r" ] || m=$(git merge-base HEAD "$r" 2>/dev/null)',
      '  if [ -n "$m" ] && [ "$m" != $head ] && [ -n "$log" ]; then if [ -z "$b" ] || { [ "$b" != $empty ] && git merge-base --is-ancestor $b $m; }; then b=$m; fi; fi',
      'fi; [ -n "$b" ] || b=$head',
      // Each file of those commits: when it was written, if that is still its date, else when it was committed.
      'touched() { while read -r t c; do [ -n "$c" ] || continue; git diff-tree --root --no-commit-id --name-only --no-renames -r -z $c | while IFS= read -r -d "" f; do m=$(date -r "./$f" +%s 2>/dev/null) && [ $m -ge $since ] && [ $m -le $t ] || m=$t; printf "%s\t%s\n" $((now-m)) "$f"; done; done <<< "$log" | head -n 2000',
      '  { if [ $head != $empty ]; then g diff --no-ext-diff --name-only --no-renames -z HEAD --; else g ls-files -z; fi; g ls-files -z --others --exclude-standard; } | head -c 60000 | while IFS= read -r -d "" f; do if m=$(date -r "./$f" +%s 2>/dev/null); then [ $m -ge $since ] && printf "%s\t%s\n" $((now-m)) "$f"; else printf "gone\t%s\n" "$f"; fi; done; }',
      'l=$(touched); fs=(); while IFS= read -r f; do [ -z "$f" ] || fs+=("$f"); done < <(printf "%s\n" "$l" | cut -f2- | sort -u | head -n 400)',
      '[ ${#fs[@]} -gt 0 ] || return 0',
'news=(); while IFS= read -r f; do [ -z "$f" ] || news+=("$f"); done < <(g --literal-pathspecs ls-files --others --exclude-standard -- "${fs[@]}")',
      'g --literal-pathspecs diff --no-ext-diff --numstat -M "$b" -- "${fs[@]}"',
      '[ ${#news[@]} = 0 ] || printf "new\t%s\n" "${news[@]}"',
      `echo ${MARK}_AGES; printf "%s\n" "$l"`,
      `echo ${MARK}_PATCH`,
      `{ g --literal-pathspecs diff --no-ext-diff -M "$b" -- "\${fs[@]}"; [ \${#news[@]} = 0 ] || printf "%s\\0" "\${news[@]}" | fresh; } | head -c ${PATCH_BYTES}`
    ],
    next
  )

// The commits made here since then, oldest first: "when sha". Read from what the branch in use was moved by, so a commit
// that came from somewhere else isn't one.
const COMMITS = `log=$(git log -g --date=unix --format='%gd %H %gs' HEAD 2>/dev/null | sed -nE 's/^[^{]*[{]([0-9]+)[}] ([0-9a-f]+) (commit|commit [(](amend|initial)[)]|cherry-pick|revert|am):.*/\\1 \\2/p' | while read -r t c; do [ $t -lt $since ] || echo "$t $c"; done | head -n 200 | sed -n '1!G;h;$p')`

export interface RepoFound {
  path: string
  main: string // the project it is part of: the repository itself, or the one it is a separate folder of
  branch: string
}
const REPO = 'TUCANO_REPO'
const CLOCK = 'TUCANO_CLOCK'

// Which repositories these paths are in, and what of the work may be there: `~` is that computer's, a path that isn't
// from the root is from the folder the agent's commands start in, and one gone by now counts as the folder it was in.
// Never the person's home folder nor the ones in `known`.
export function reposScript(paths: readonly string[], known: readonly string[] = []): string {
  return [
    '# Tucano: the projects this work went into',
    ...SETUP,
    `known=(${known.map(sq).join(' ')}); seen='|'; n=0; here=$PWD`,
    `for p in ${paths.map(sq).join(' ')}; do cd "$here"`,
    `  case "$p" in "~") p=$HOME;; "~/"*) p="$HOME/\${p#??}";; esac`,
    '  while [ ! -d "$p" ]; do case "$p" in */*) p=${p%/*}; [ -n "$p" ] || p=/;; *) p=.;; esac; done',
    '  case "$seen" in *"|$p|"*) continue;; esac; seen="$seen$p|"',
    '  top=$(cd "$p" 2>/dev/null && git rev-parse --show-toplevel 2>/dev/null) && [ -n "$top" ] && [ "$top" != / ] && [ ! "$top" -ef "$HOME" ] || continue',
    '  case "$seen" in *"|top:$top|"*) continue;; esac; seen="${seen}top:$top|"',
    '  for k in "${known[@]}"; do [ ! "$top" -ef "$k" ] || continue 2; done',
    '  cd "$top" || continue',
    `  echo "${REPO} $top"; echo "main=$(git worktree list --porcelain | sed -n '1s/^worktree //p')"; echo "branch=$(git branch --show-current)"`,
    '  n=$((n+1)); [ $n -lt 12 ] || break',
    `done; echo "${CLOCK} $(date +%s)"`
  ].join('\n')
}

export function parseRepos(text: string): RepoFound[] {
  return text.replace(/\r/g, '').split(new RegExp(`^${REPO} `, 'm')).slice(1).map((t) => {
    const [path = '', ...rest] = t.split('\n')
    const one = (k: string): string => rest.find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1) ?? ''
    return { path, main: one('main').replace(/\/\.git$/, '') || path, branch: one('branch') }
  })
}

// How far that computer's clock is ahead of the server's, in ms, by what `reposScript` told and when that came. It says the
// time last, with only the answer left to come. By as long as that takes, this is less than it is and what is looked for
// begins earlier: it may bring in what was saved right before the work, where the other way round the work's own would be
// lost. Undefined when the time isn't there, and then the rest may not be whole either.
export function aheadBy(text: string, came: number): number | undefined {
  const clock = new RegExp(String.raw`^${CLOCK} (\d+)\r?$`, 'mu').exec(text)?.[1]
  return clock === undefined ? undefined : Number(clock) * 1000 - came
}

// The places on a computer that commands and file tools name: whole paths, and folders gone into from where they start.
const PATH = /(?:"((?:~|\$HOME|[A-Za-z]:)?[\\/][^"\n$`]*)"|'((?:~|[A-Za-z]:)?[\\/][^'\n]*)'|(?<![\w.)}/~:-])((?:~|\$HOME|\$\{HOME\}|[A-Za-z]:)?[\\/][^\s'"`;|&()<>,$*?{}[\]]+))/g
const INTO = /(?:^|[\s;&|(])(?:cd|pushd|git -C|git clone(?: -\S+)* \S+)\s+(?:"([^"$`\n]+)"|'([^'\n]+)'|([^\s'"`;|&()<>$*?{}[\]]+))/g
const CLONED = /git clone\b[^;&|\n]*?[/:]([\w.-]+?)(?:\.git)?\/?["']?(?=\s*(?:$|[;&|\n]))/g
const MAX_PATHS = 120
export class Places {
  private into = new Set<string>()
  private named = new Set<string>()
  add(text: string): void {
    for (const m of text.matchAll(INTO)) this.into.add(tidyPath(m[1] ?? m[2] ?? m[3]!))
    for (const m of text.matchAll(CLONED)) this.into.add(m[1]!)
    for (const m of text.matchAll(PATH)) this.named.add(tidyPath(m[1] ?? m[2] ?? m[3]!))
  }
  file(path: string): void {
    this.named.add(tidyPath(path))
  }
  // The folders gone into first, then the newest of the rest.
  get paths(): string[] {
    return [...new Set([...this.into, ...[...this.named].reverse()])].filter((p) => p && !/^(-|\/(dev|proc|sys)(\/|$))/.test(p)).slice(0, MAX_PATHS)
  }
}
const tidyPath = (p: string): string => p.trim().replace(/^\$(?:HOME|\{HOME\})/, '~').replace(/(.)\/+$/, '$1')

// "src/{a => b}/x.ts" and "a.ts => b.ts" → where the file is now.
const renamed = (p: string): string => (p.includes(' => ') ? p.replace(/\{[^{}]* => ([^{}]*)\}/, '$1').replace(/^.* => /, '').replaceAll('//', '/') : p)

// Packed text cut short still opens up to where it was cut.
function unpack(b64: string): string {
  if (!b64) return ''
  try {
    return gunzipSync(Buffer.from(b64, 'base64'), { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8').replace(/\r/g, '')
  } catch {
    return ''
  }
}

export interface Read {
  files: FileChange[]
  ages?: Record<string, number[]> // seconds since each was written, each time that is known, the newest first
  more: number
  patches: Record<string, string>
}

const HEAD = new RegExp(`^${MARK} (\\d+) (\\d+) (\\d+)\\r?\\n([A-Za-z0-9+/=]*)`, 'm')
// Asks for all of it, piece by piece. Something written between two of them changes what is told: it starts over, once.
// `asked` and `at`: when the first was asked for and when it came, which is what the ages in it go by.
export interface Whole {
  text: string
  asked: number
  at: number
}
export async function readWhole(ask: (next?: Piece) => Promise<string>, pieces = MAX_PIECES): Promise<Whole | undefined> {
  for (let attempt = 0; ; attempt++) {
    const asked = Date.now()
    const first = HEAD.exec(await ask())
    if (!first) return undefined
    const at = Date.now()
    let text = first[4]!
    let same = true
    for (let i = 1; same && text.length < Number(first[1]) && i < pieces; i++) {
      const next = HEAD.exec(await ask({ from: text.length, clock: Number(first[2]) }))
      same = !!next?.[4] && next[1] === first[1] && next[3] === first[3]
      if (same) text += next![4]!
    }
    if (same) return { text, asked, at }
    if (attempt) return { text: first[4]!, asked, at }
  }
}

// `mask`: the values of keys the work had, and anything that reads as a secret, never get to a screen.
export function parseChanges(whole: Pick<Whole, 'text'> | undefined, mask: (t: string) => string = (t) => t): Read | undefined {
  if (whole === undefined) return undefined
  const out = unpack(whole.text)
  const split = out.indexOf(`${MARK}_AGES\n`)
  const at = out.indexOf(`${MARK}_PATCH\n`)
  const patch = at < 0 ? '' : out.slice(at + MARK.length + 7)
  // Split before it is read, so each file keeps its own piece as Git wrote it.
  const pieces = new Map<string, { file: FileChange; text: string }>()
  for (const piece of patch.split(/^(?=diff --git )/m)) {
    const [read] = parsePatch(piece)
    if (!read) continue
    const { lines: _lines, cut: _cut, ...file } = read
    pieces.set(file.path, { file, text: mask(piece.length > FILE_PATCH ? piece.slice(0, FILE_PATCH) : piece) })
  }
  const files: FileChange[] = []
  const ages: Record<string, number[]> = {}
  const gone = new Set<string>()
  for (const l of split < 0 ? [] : out.slice(split, at < 0 ? undefined : at).split('\n')) {
    const tab = l.indexOf('\t')
    if (l.startsWith('gone\t')) gone.add(l.slice(tab + 1))
    else if (/^-?\d+\t./.test(l)) ages[l.slice(tab + 1)] = [...(ages[l.slice(tab + 1)] ?? []), Number.parseInt(l, 10)].sort((a, b) => a - b)
  }
  for (const line of (split < 0 ? out : out.slice(0, split)).split('\n')) {
    const added = /^new\t(.+)$/.exec(line)
    const m = added ? undefined : /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line)
    const path = added?.[1] ?? (m ? renamed(m[3]!) : undefined)
    if (!path || files.some((f) => f.path === path)) continue
    const known = pieces.get(path)?.file
    // The count is Git's own: a patch cut short would tell a smaller one.
    files.push(m ? { path, adds: Number(m[1]) || 0, dels: Number(m[2]) || 0, state: known?.state ?? (gone.has(path) ? 'gone' : 'changed'), ...(m[1] === '-' ? { binary: true as const } : {}) } : (known ?? { path, adds: 0, dels: 0, state: 'new' }))
  }
  const kept = files.slice(0, MAX_FILES)
  return { files: kept, ages, more: files.length - kept.length, patches: Object.fromEntries(kept.flatMap((f) => (pieces.has(f.path) ? [[f.path, pieces.get(f.path)!.text]] : []))) }
}

const dated = (read: Read, now: number): FileChange[] => read.files.map((f) => (read.ages?.[f.path]?.length ? { ...f, at: now - read.ages[f.path]![0]! * 1000 } : f))
export const setOf = (c: Pick<WorkCopy, 'id' | 'main' | 'branch'>, read: Read, mine: string[], now: number): ChangeSet => ({ id: c.id, name: basename(c.main), branch: c.branch, files: dated(read, now), ...(read.more ? { more: read.more } : {}), whole: true, ...(mine.length < read.files.length ? { mine } : {}) })

// The same for a repository the app didn't open: of what changed there, only what some reply of this work says is its
// own (`work`). What the person, or other work, changed there meanwhile isn't shown as this one's.
export function repoSet(r: RepoFound & { id: string }, read: Read, mine: string[], work: ReadonlySet<string>, now: number): { set: ChangeSet; patches: Record<string, string> } {
  const kept: Read = { ...read, files: read.files.filter((f) => work.has(f.path) || mine.includes(f.path)) }
  return { set: setOf(r, kept, mine, now), patches: Object.fromEntries(Object.entries(read.patches).filter(([p]) => kept.files.some((f) => f.path === p))) }
}

// The files a reply changed itself, of all that changed in the place: written while something of its own that may write
// ran, or while it waited for what it had left at work, unless somebody else at it then is nearer to the file: they name
// it and this one never does, or they say they write it and this one only read or tested it. When that isn't sure, both
// have it: a file shown twice misleads less than one shown nowhere. One taken away and not committed has no date: a step
// that names it says so. The dates are in whole seconds, and were asked for at some moment between `asked` and `now`: a
// place slow to tell leaves room for whoever came right after, so `others` has those too, over or not.
// `told`: what others already showed as theirs and reads the same now, by when that was written. It isn't this reply's,
// unless a step of its own that names the file came after theirs and could have written it by then.
// `began`: when the look was due. Finding the place comes first and may take long, and what is written over meanwhile
// bears the later date: a file that a step of its own may have written goes by this one. Any other doesn't, or what the
// person saved right after would be taken for the reply's.
// `place`: the folder these files are in.
const SLACK_MS = 1_000
type Worked = Pick<Message, 'run'>
type Ran = Step & { tool: string; at: number }
const ranIn = (m: Worked): Ran[] => (m.run?.steps ?? []).filter((s): s is Ran => s.tool !== undefined && s.tool !== '' && s.at !== undefined && s.kind !== 'steer' && !isCopyScript(s.input))
const textOf = (s: Step): string => slashed(`${s.input ?? ''} ${s.detail ?? ''}`)
// What it says but for what it only looked at or saved in Git, which leaves a file as it was.
const unsaved = (s: Step): string => textOf(s).replaceAll(/\bgit(?: -c \S+)* (?:add|commit|push|status|diff|show|log)\b(?:"[^"]*"|'[^']*'|[^;&|>\n"'])*/gu, ' ')
// A step cut off halfway is marked as a look too (closeThinking), so a command goes by what it says, and one kept cut
// short may write past the cut.
const COMMANDS = new Set(['bash', 'node_bash', 'start_service'])
const mayWrite = (s: Ran): boolean => {
  if (COMMANDS.has(s.tool)) {
    return s.input === undefined || s.input.endsWith('…') || !onlyLooks(s.input)
  }
  return WRITES.has(s.tool) || EDITS_TOOLS.has(s.tool) || s.work !== 'look'
}
// One that at most tests, lints or saves in Git.
const onlyTried = (s: Ran): boolean => COMMANDS.has(s.tool) && s.input !== undefined && !s.input.endsWith('…') && onlyChecks(s.input)
// The paths a step says it writes: a file tool's, or those a command sends something to.
const writtenBy = (s: Ran): string[] => (COMMANDS.has(s.tool) ? writesTo(s.input ?? '') : [s.input ?? '', ...textOf(s).split(/[\s"',]+/u)]).map((said) => slashed(said).replace(/^(?:\.\/)+/u, ''))
// What in it may name a file that it writes and doesn't say so.
const unsure = (s: Ran): string => (COMMANDS.has(s.tool) ? slashed(mayName(s.input ?? '')) : '')
// The same file, as far as that can be told: a path may be from another folder than the repository's, and in a folder
// that isn't this file's it is another one, such as a copy in /tmp.
const mayBe = (said: string, path: string): boolean => {
  const to = said.replace(/^(?:\.\.\/)+/u, '')
  const file = `/${slashed(path)}`
  return `/${to}`.endsWith(file) || (to !== '' && !/^(?:[/~$]|[a-z]:)/u.test(to) && file.endsWith(`/${to}`))
}
// This very file, enough to take it from somebody else: the whole path. One in no folder has its name in many.
const fits = (to: string, path: string): boolean => (path.includes('/') ? `/${to}`.endsWith(`/${slashed(path)}`) : to === slashed(path))
// Where a command goes, and what of it isn't under where it was.
const WENT = /(?:^|[\s;&|(])cd\s+(?:["'](?<quoted>[^"']+)["']|(?<plain>[^\s;&|)"']+))/gu
const IN_GIT = /\bgit\s+-c\s+(?:["'](?<quoted>[^"']+)["']|(?<plain>[^\s;&|)"']+))/gu
const ELSEWHERE = /^(?:[/~$]|[a-z]:|\.\.|copies\/)/u
// A command is read once, however many files there are to tell.
const once = <T extends object | boolean | string>(of: (s: Ran) => T): ((s: Ran) => T) => {
  const had = new Map<Ran, T>()
  return (s) => {
    const before = had.get(s)
    if (before !== undefined) {
      return before
    }
    const got = of(s)
    had.set(s, got)
    return got
  }
}
export interface Told {
  by: Worked
  at: ReadonlyMap<string, number>
}
export function touchedBy(m: Worked, read: Read, now: number, asked = now, others: readonly Worked[] = [], told: readonly Told[] = [], began = asked, place = ''): string[] {
  const [may, text, kept, written, mayMore, idle] = [once(mayWrite), once(textOf), once(unsaved), once(writtenBy), once(unsure), once((s) => COMMANDS.has(s.tool) && waits(s.input ?? ''))]
  const files = [...new Set(read.files.map((f) => nameOf(f.path)))]
  const namesAny = (said: string): boolean => files.some((name) => said.includes(name))
  // A step that may have written this file: it says so, or it names it and may write more than it says.
  const mayHaveWritten = (s: Ran, path: string): boolean =>
    text(s).includes(nameOf(path)) && may(s) && (written(s).some((to) => mayBe(to, path)) || mayMore(s).includes(nameOf(path)))
  // One cut off halfway keeps no time of its own: it was over when its reply was.
  const endOf = (s: Ran, w: Worked): number => {
    if (s.status === 'running' || (s.ms === undefined && w.run?.status === 'working')) {
      return now
    }
    return s.ms === undefined ? (w.run?.endedAt ?? s.at) : s.at + s.ms
  }
  const teller = (w: Worked): { names: (f: FileChange) => boolean; worksOn: (f: FileChange) => boolean; nearerThan: (named: boolean, f: FileChange) => boolean; during: (f: FileChange, first?: number) => Ran[]; took: (f: FileChange) => boolean } => {
    const ran = ranIn(w)
    const wrote = ran.filter(may)
    // What an earlier step left at work may write while it only waits.
    const left = ran.find((s) => may(s) && !onlyTried(s))?.at ?? Infinity
    const all = ran.map(text).join('\n')
    const said = wrote.filter((s) => namesAny(text(s)) && !onlyTried(s)).map(kept).join('\n')
    const names = (f: FileChange): boolean => all.includes(nameOf(f.path))
    // It may be at work in another copy, on a file of the same path: where it says so, or where it last went.
    const wentThere = place === '' || wentInto(w, place)
    const there = (to: string, s: Ran): boolean => {
      if (place === '') {
        return true
      }
      const foldersIn = (steps: string, by: RegExp): string[] => [...steps.matchAll(by)].map(({ groups: { quoted, plain } = {} }) => quoted ?? plain ?? '').filter((folder) => ELSEWHERE.test(folder))
      if (ELSEWHERE.test(to)) {
        return inside(to, place)
      }
      const last = foldersIn(ran.slice(0, ran.indexOf(s) + 1).map(text).join('\n'), WENT).at(-1)
      // With `git -C` in the same step, which of the two folders it wrote in isn't told.
      return (last === undefined ? wentThere : inside(`${last}/`, place)) && foldersIn(text(s), IN_GIT).every((folder) => inside(`${folder}/`, place))
    }
    // A step sure to have written the file: it didn't fail, and what it says fits no other file changed there better.
    const surelyWrote = (s: Ran, { path }: FileChange): boolean =>
      text(s).includes(nameOf(path)) && may(s) && s.status !== 'error' && written(s).some((to) => fits(to, path) && there(to, s) && !read.files.some((f) => f.path.length > path.length && fits(to, f.path)))
    // A step that may be at this file, and not at one of the same name in another copy.
    const atIt = (s: Ran, { path }: FileChange): boolean => {
      const named = written(s).filter((to) => nameOf(to) === nameOf(path))
      return (named.length > 0 ? named : [path]).some((to) => there(to, s))
    }
    const during = (f: FileChange, since = asked): Ran[] =>
      ran.filter(
        (s) =>
          (may(s) || (s.at >= left && idle(s))) &&
          (read.ages?.[f.path] ?? []).some((age) => {
            const [from, to] = [since - age * 1000 - SLACK_MS, now - age * 1000 + SLACK_MS]
            return to >= s.at && from <= endOf(s, w)
          })
      )
    return {
      names,
      worksOn: (f) => said.includes(nameOf(f.path)) || wrote.some((s) => mayHaveWritten(s, f.path)),
      nearerThan: (named, f) => (named ? during(f).some((s) => surelyWrote(s, f)) : names(f) && during(f).some((s) => may(s) && atIt(s, f))),
      during,
      took: (f) => names(f) && /\b(rm|del|unlink|mv)\b/.test(all)
    }
  }
  const me = teller(m)
  const rest = others.map(teller)
  const isMine = (f: FileChange): boolean => {
    const name = nameOf(f.path)
    const shown = told.filter((t) => t.at.has(f.path))
    if ((read.ages?.[f.path] ?? []).length === 0) {
      return f.state === 'gone' && me.took(f) && shown.length === 0
    }
    const then = [...new Set([...me.during(f), ...me.during(f, began).filter((s) => mayHaveWritten(s, f.path))])]
    // Theirs, when they were at it at the same time: a test run while its file was being written names it too.
    const atOnce = (s: Ran, w: Worked): boolean => ranIn(w).some((o) => may(o) && (onlyTried(s) || text(o).includes(name)) && o.at <= endOf(s, m) && s.at <= endOf(o, w))
    return (
      then.length > 0 &&
      (me.worksOn(f) || !rest.some((o) => o.nearerThan(me.names(f), f))) &&
      (shown.length === 0 || then.some((s) => kept(s).includes(name) && shown.every((t) => (t.at.get(f.path) ?? 0) + SLACK_MS >= s.at && !atOnce(s, t.by))))
    )
  }
  return read.files.filter(isMine).map((f) => f.path)
}

// ---------- what the file tools wrote ----------

const WRITES = new Set(['write_file', 'node_write_file'])
const EDITS_TOOLS = new Set(['edit_file', 'node_edit_file'])
const lines = (t: string): string[] => (t === '' ? [] : t.replace(/\r/g, '').replace(/\n$/, '').split('\n'))

// One call of a file tool, as a piece of patch. The file isn't read for it, so there are no line numbers to tell.
export function editOf(tool: string, args: Record<string, unknown>): { file: FileChange; text: string } | undefined {
  const path = typeof args['path'] === 'string' ? args['path'].trim() : ''
  if (!path) return undefined
  const [del, add] = EDITS_TOOLS.has(tool) ? [lines(String(args['old_text'] ?? '')), lines(String(args['new_text'] ?? ''))] : WRITES.has(tool) ? [[], lines(String(args['content'] ?? ''))] : [undefined, undefined]
  if (!del || !add) return undefined
  // What both start and end with is only there to find the place.
  let top = 0
  while (top < del.length && top < add.length && del[top] === add[top]) top++
  let end = 0
  while (end < del.length - top && end < add.length - top && del[del.length - 1 - end] === add[add.length - 1 - end]) end++
  const [out, in_] = [del.slice(top, del.length - end), add.slice(top, add.length - end)]
  if (!out.length && !in_.length) return undefined
  const around = [del.slice(Math.max(0, top - 3), top), del.slice(del.length - end, del.length - end + 3)] as const
  const n = around[0].length + around[1].length
  const text = [`@@ -0,${out.length + n} +0,${in_.length + n} @@`, ...around[0].map((l) => ` ${l}`), ...out.map((l) => `-${l}`), ...in_.map((l) => `+${l}`), ...around[1].map((l) => ` ${l}`)].join('\n')
  return { file: { path, adds: in_.length, dels: out.length, state: WRITES.has(tool) ? 'new' : 'changed', at: Date.now() }, text }
}

// The edits of a reply so far, one entry per file. Writing a file whole takes the place of what was written of it before.
export class Edits {
  private by = new Map<string, { file: FileChange; parts: string[] }>()
  add(tool: string, args: Record<string, unknown>): boolean {
    const e = editOf(tool, args)
    if (!e) return false
    const had = this.by.get(e.file.path)
    if (!had || WRITES.has(tool)) this.by.set(e.file.path, { file: e.file, parts: [e.text] })
    else {
      had.file = { ...had.file, adds: had.file.adds + e.file.adds, dels: had.file.dels + e.file.dels, at: e.file.at }
      had.parts.push(e.text)
    }
    return true
  }
  get paths(): string[] {
    return [...this.by.keys()]
  }
  // Without what sits inside a place Git told the whole of.
  read(copies: readonly string[] = [], mask: (t: string) => string = (t) => t): Read | undefined {
    const all = [...this.by.values()].filter((x) => !copies.some((c) => inside(x.file.path, c)))
    if (!all.length) return undefined
    const kept = all.slice(0, MAX_FILES)
    return {
      files: kept.map((x) => x.file),
      more: all.length - kept.length,
      patches: Object.fromEntries(kept.map((x) => [x.file.path, mask(`diff --git a/${x.file.path} b/${x.file.path}\n--- a/${x.file.path}\n+++ b/${x.file.path}\n${x.parts.join('\n')}`.slice(0, FILE_PATCH))]))
    }
  }
}

const slashed = (p: string): string => p.replaceAll('\\', '/').toLowerCase()
const nameOf = (path: string): string => slashed(path).split('/').at(-1) ?? ''
// A path written from the agent's folder ("copies/loja-x/a.ts") is in the copy too, and so is one from the home folder
// ("~/dev/loja/a.ts" in /Users/ana/dev/loja).
export const inside = (path: string, copy: string): boolean => {
  const [p, at] = [real(path), real(copy)]
  if (p.startsWith(`${at}/`) || p.includes(`copies/${at.split('/').pop()!}/`)) return true
  return p.startsWith('~/') && at.split('/').some((_, i, all) => i > 1 && p.startsWith(`~/${all.slice(i).join('/')}/`))
}
const real = (p: string): string => slashed(p).replace(/^\/private(?=\/(var|tmp)\/)/, '')

// Whether something a reply ran names this folder, whole: "loja" in `cd ~/dev/loja`, never in "loja-azul".
export const wentInto = (m: Worked, path: string): boolean => {
  const name = nameOf(path).replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)
  const folder = new RegExp(String.raw`(?<![\p{L}\p{N}_.-])${name}(?![\p{L}\p{N}_-])`, 'u')
  return ranIn(m).some((s) => folder.test(textOf(s)))
}

// The copies a reply worked in: the ones its steps name, by path or by folder.
export const workedInCopies = (run: Pick<Run, 'steps'> | undefined, copies: readonly WorkCopy[]): WorkCopy[] => {
  const said = (run?.steps ?? []).filter((s: Step) => s.kind !== 'steer').map((s) => slashed(`${s.input ?? ''} ${s.detail ?? ''} ${s.output ?? ''}`)).join('\n')
  return copies.filter((c) => said.includes(slashed(c.path)) || said.includes(`copies/${slashed(c.path).split('/').pop()!}`))
}
