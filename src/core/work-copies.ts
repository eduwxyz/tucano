// A separate copy of a project for each piece of work that changes its code (`work_copy`): a git worktree on a branch
// of its own, off what the repository has now, in the agent's working folder on the computer the project is on. The
// person's own folder, and any other work under way in the project, stay as they are.
//
// The app opens it and puts it away. Opened, it goes through the same terminal, and is judged the same way, as any
// command of that agent (runs.ts). It is taken away only when nothing in it could be missed: nothing unsaved, no
// process working in it, and everything it changed already in the repository (or nothing ever done in it, for a day).
// Work left halfway stays, and so does its branch.
import { basename } from 'node:path'
import { L } from '../shared/lang'
import type { ToolDef } from './gateway'

const MARK = 'TUCANO_COPY'
const HEAD = '# Tucano: a separate copy of the project for this work'
export const COPY_IDLE_MS = 86_400_000 // one nothing was done in goes after this

export interface WorkCopy {
  id: string // the path, with the computer it is on
  agentId: string
  conversationId: string
  connectorId?: string // the lent computer it is on; unset, the agent's own
  main: string // the project it is a copy of
  path: string
  branch: string
  ours: boolean // the branch was made for it, and goes with it
  base: string // the branch of the repository it started from: origin/main
  commit: string // where it started
  createdAt: number
}

export const WORK_COPY: ToolDef = {
  name: 'work_copy',
  get description() {
    return L('core.workCopy.description')
  },
  get inputSchema() {
    return {
      type: 'object' as const,
      properties: {
        project: { type: 'string', description: L('core.workCopy.project') },
        topic: { type: 'string', description: L('core.workCopy.topic') },
        branch: { type: 'string', description: L('core.workCopy.branch') }
      },
      required: ['project', 'topic']
    }
  }
}

// ---------- the commands, in bash ----------

const sq = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`
export const slugOf = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '') || 'work'
export const goodBranch = (b: string): boolean => /^[A-Za-z0-9][\w./+@-]{0,199}$/.test(b) && !/\.\.|\/\/|@\{|\/$|\.lock$|\.$/.test(b)

// `git fetch` that never asks for a password and gives up after a while: `ok` says how it went.
const FETCH = [
  'GIT_TERMINAL_PROMPT=0 git fetch --quiet "$r" > /dev/null 2>&1 < /dev/null & f=$!; n=0',
  'while kill -0 $f 2>/dev/null && [ $n -lt 300 ]; do sleep 0.2; n=$((n+1)); done',
  'if kill -0 $f 2>/dev/null; then kill $f 2>/dev/null; ok=0; elif wait $f; then ok=1; else ok=0; fi'
]
const REMOTE = 'r=origin; git remote get-url origin > /dev/null 2>&1 || r=$(git remote | head -n 1)'

export function openCopyScript(o: { project: string; topic: string; branch?: string }): string {
  return [
    HEAD,
    // On Windows, a path every tool of the agent can open (C:/…), and not only this shell (/c/…).
    `here=$(cygpath -l -m "$PWD" 2>/dev/null) || here=$PWD; p=${sq(o.project.trim())}; s=${sq(slugOf(o.topic))}; want=${sq(o.branch ?? '')}`,
    `case "$p" in "~") p=$HOME;; "~/"*) p="$HOME/\${p#??}";; esac`,
    `say() { echo "${MARK} $1"; exit 0; }`,
    '[ -d "$p" ] || say missing',
    'cd "$p" && top=$(git rev-parse --show-toplevel 2>/dev/null) && [ -n "$top" ] || say nogit',
    'main=$(git worktree list --porcelain | sed -n "1s/^worktree //p")',
    REMOTE,
    '[ -n "$r" ] || say noremote',
    ...FETCH,
    'b=$(git symbolic-ref --quiet --short "refs/remotes/$r/HEAD")',
    '[ -n "$b" ] || for x in main master; do [ -n "$b" ] || ! git show-ref --quiet --verify "refs/remotes/$r/$x" || b="$r/$x"; done',
    '[ -n "$b" ] || say nobase',
    `name=$(basename "$main" .git | tr -c 'A-Za-z0-9._\\n-' '-')`,
    'd="$here/copies/$name-$s"; br=$s; i=2',
    'if [ -n "$want" ]; then br=$want',
    `  at=$(git worktree list --porcelain | awk -v b="branch refs/heads/$br" '/^worktree /{w=substr($0,10)} $0==b{print w}')`,
    '  case "$at" in "") ;; */copies/*) echo "' + MARK + ' reused"; d=$at;; *) echo "' + MARK + ' busy"; echo "path=$at"; exit 0;; esac',
    '  if [ -z "$at" ]; then while [ -e "$d" ]; do d="$here/copies/$name-$s-$i"; i=$((i+1)); done; fi',
    'else at=',
    '  while [ -e "$d" ] || git show-ref --quiet --verify "refs/heads/$br" || git show-ref --quiet --verify "refs/remotes/$r/$br"; do br="$s-$i"; d="$here/copies/$name-$br"; i=$((i+1)); done',
    'fi',
    'if [ -z "$at" ]; then mkdir -p "$here/copies"',
    '  add() { git -c core.hooksPath=/dev/null worktree add --quiet "$@" 2>&1; }',
    '  if [ -z "$want" ]; then e=$(add --no-track -b "$br" "$d" "$b")',
    '  elif git show-ref --quiet --verify "refs/heads/$br"; then e=$(add "$d" "$br")',
    '  elif git show-ref --quiet --verify "refs/remotes/$r/$br"; then e=$(add --track -b "$br" "$d" "$r/$br")',
    '  else say nobranch; fi',
    `  [ $? = 0 ] || { echo "${MARK} failed"; echo "$e"; exit 0; }`,
    `  echo "${MARK} opened"`,
    'fi',
    'echo "made=$([ -z "$want" ] && echo 1)"; echo "path=$d"; echo "main=$main"; echo "branch=$br"; echo "base=$b"; echo "commit=$(git -C "$d" rev-parse HEAD)"; echo "fetched=$ok"',
    'echo "unsaved=$(git -C "$top" status --porcelain 2>/dev/null | wc -l | tr -d " ")"; echo "ahead=$(git -C "$top" rev-list --count "$b..HEAD" 2>/dev/null)"; echo "on=$(git -C "$top" branch --show-current)"',
    `git -C "$top" ls-files --others --ignored --exclude-standard --directory 2>/dev/null | grep -E '(^|/)\\.env[^/]*$' | head -n 20 | sed 's/^/env=/'; true`
  ].join('\n')
}

export const isCopyScript = (command: unknown): command is string => typeof command === 'string' && command.startsWith(`${HEAD}\n`)

export type Opened =
  | { state: 'opened' | 'reused'; made: boolean; path: string; main: string; branch: string; base: string; commit: string; fetched: boolean; unsaved: number; ahead: number; on: string; env: string[] }
  | { state: 'missing' | 'nogit' | 'noremote' | 'nobase' | 'nobranch' }
  | { state: 'busy'; path: string }
  | { state: 'failed'; why: string }

export function parseOpened(text: string): Opened | undefined {
  const m = new RegExp(`^${MARK} (opened|reused|missing|nogit|noremote|nobase|nobranch|busy|failed)[ \\r]*$`, 'm').exec(text)
  if (!m) return undefined
  const state = m[1] as Opened['state']
  const rest = text.slice(m.index + m[0].length).replace(/\r/g, '').trim()
  if (state === 'failed') return { state, why: rest.slice(0, 600) }
  const all = (k: string): string[] => rest.split('\n').flatMap((l) => (l.startsWith(`${k}=`) ? [l.slice(k.length + 1)] : []))
  const one = (k: string): string => all(k)[0] ?? ''
  if (state === 'busy') return { state, path: one('path') }
  if (state !== 'opened' && state !== 'reused') return { state }
  if (!one('path') || !one('commit')) return undefined
  return { state, made: one('made') === '1', path: one('path'), main: one('main'), branch: one('branch'), base: one('base'), commit: one('commit'), fetched: one('fetched') === '1', unsaved: Number(one('unsaved')) || 0, ahead: Number(one('ahead')) || 0, on: one('on'), env: all('env') }
}

export function openedText(o: Opened, asked: { project: string; branch?: string }): string {
  if (o.state === 'busy') return L('core.workCopy.busy', { branch: asked.branch ?? '', path: o.path })
  if (o.state === 'failed') return L('core.workCopy.failed', { why: o.why })
  if (o.state !== 'opened' && o.state !== 'reused') return L('core.workCopy.no', { state: o.state, project: asked.project, branch: asked.branch ?? '' })
  return [
    L('core.workCopy.opened', { path: o.path, branch: o.branch, base: o.base, reused: o.state === 'reused' }),
    o.fetched ? '' : L('core.workCopy.notFetched', { base: o.base }),
    o.state === 'opened' && !asked.branch && (o.unsaved || o.ahead) ? L('core.workCopy.leftOut', { main: o.main, unsaved: o.unsaved, ahead: o.ahead, on: o.on || '-', base: o.base }) : '',
    L('core.workCopy.setUp', { env: o.env.join(', '), hasEnv: !!o.env.length, main: o.main })
  ]
    .filter(Boolean)
    .join('\n')
}

// Takes the copy away if nothing in it could be missed; `idle`: it is old enough to go with nothing ever done in it.
// The branch's own commits count as in the repository when they are in its base, when putting them there again would
// change nothing (a pull request merged as one commit), or when GitHub says the pull request with exactly them was merged.
export function putAwayScript(c: Pick<WorkCopy, 'path' | 'main' | 'branch' | 'ours' | 'base' | 'commit'>, idle: boolean): string {
  return [
    `d=${sq(c.path)}; m=${sq(c.main)}; b=${sq(c.base)}; r=${sq(c.base.split('/')[0]!)}`,
    `say() { echo "${MARK} $1"; exit 0; }`,
    '[ -d "$m" ] || say gone',
    '[ -d "$d" ] || { git -C "$m" worktree prune; say gone; }',
    'cd "$d" && [ "$(git rev-parse --show-toplevel 2>/dev/null)" -ef "$d" ] || say kept',
    's=$(git status --porcelain 2>&1) && [ -z "$s" ] || say kept',
    'h=$(git rev-parse HEAD) || say kept; now=$(git branch --show-current)',
    `if [ "$h" = ${sq(c.commit)} ]; then [ ${idle ? 1 : 0} = 1 ] || say kept`,
    'else',
    ...FETCH.map((l) => `  ${l}`),
    '  [ $ok = 1 ] || say kept',
    '  if git merge-base --is-ancestor "$h" "$b" 2>/dev/null; then :',
    '  elif t=$(git merge-tree --write-tree "$b" "$h" 2>/dev/null) && [ "$t" = "$(git rev-parse "$b^{tree}")" ]; then :',
    `  elif [ -n "$now" ] && [ "$(gh pr view "$now" --json state,headRefOid --jq '.state+" "+.headRefOid' 2>/dev/null < /dev/null)" = "MERGED $h" ]; then :`,
    '  else say kept; fi',
    'fi',
    // A server or a test still working in it, or a terminal someone opened there.
    'real=$(pwd -P); cd "$m"',
    'if [ -d /proc/self ]; then for x in /proc/[0-9]*/cwd; do w=$(readlink "$x" 2>/dev/null); case "$w/" in "$real/"*) say kept;; esac; done',
    'elif command -v lsof > /dev/null 2>&1; then lsof -w -d cwd -Fn 2>/dev/null | sed -n "s/^n//p" | while IFS= read -r w; do case "$w/" in "$real/"*) echo busy; break;; esac; done | grep -q busy && say kept; fi',
    // Windows: neither sees a program of its own (node.exe), but a folder one works in can't be renamed there.
    'if command -v cygpath > /dev/null 2>&1; then mv "$d" "$d.away" 2>/dev/null && mv "$d.away" "$d" || say kept; fi',
    // Without --force: git itself refuses when there is something in it that isn't saved.
    'git worktree remove "$d" > /dev/null 2>&1 || say kept',
    ...(c.ours ? [`[ "$now" != ${sq(c.branch)} ] || git branch -D "$now" > /dev/null 2>&1`] : []),
    'say removed'
  ].join('\n')
}

export function parsePutAway(text: string): 'gone' | 'kept' | 'removed' | undefined {
  return new RegExp(`^${MARK} (gone|kept|removed)[ \\r]*$`, 'm').exec(text)?.[1] as 'gone' | 'kept' | 'removed' | undefined
}

// What an agent is told of the copies it has open here (live context).
export const copiesSection = (copies: WorkCopy[], place: (connectorId: string) => string | undefined): string =>
  copies.length
    ? [L('core.workCopy.title'), L('core.workCopy.open'), ...copies.map((c) => `- ${basename(c.main)} · ${c.branch} · ${c.path}${c.connectorId ? ` (${place(c.connectorId) ?? '?'})` : ''}`)].join('\n')
    : ''
