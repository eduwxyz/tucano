// What a piece of work changed in files, for the person to see (Run.changes): the patch of each separate copy of a
// project it worked in (src/core/work-copies.ts), read from Git when the reply ends, and what it wrote with the file
// tools anywhere else. The list of files goes with the message; the patches are kept apart, like a step's output, for
// whoever asked for the work and for admins.
import { gunzipSync, constants } from 'node:zlib'
import { basename } from 'node:path'
import { parsePatch, type ChangeSet, type FileChange } from '../shared/patch'
import type { Message, Run, Step } from '../shared/types'
import { isCopyScript, type WorkCopy } from './work-copies'

const MARK = 'TUCANO_CHANGES'
const MAX_FILES = 60
const PATCH_BYTES = 600_000 // of patch, before it is packed
const PACKED = 24_000 // characters: what a command prints comes back cut past 30,000
const FILE_PATCH = 60_000 // characters kept of one file's patch
export const EDITS = 'edits' // the set of what the file tools wrote outside any copy

// Where the patches of one set are kept, among the message's step outputs.
export const changesKey = (setId: string): string => `changes:${setId}`

const sq = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`

// Read only: it never touches the copy's index, so nothing the agent is doing there changes under it.
export function changesScript(c: Pick<WorkCopy, 'path' | 'base' | 'commit'>): string {
  return [
    '# Tucano: what this work changed',
    'export GIT_OPTIONAL_LOCKS=0',
    `cd ${sq(c.path)} 2>/dev/null || exit 0`,
    'g() { git -c core.quotepath=off -c color.ui=never "$@"; }',
    `b=$(g merge-base HEAD ${sq(c.base)} 2>/dev/null) || b=${sq(c.commit)}`,
    `echo ${MARK}`,
    'g diff --no-ext-diff --numstat -M "$b" -- | head -n 400',
    'g ls-files --others --exclude-standard | head -n 100 | sed "s/^/new\t/"',
    `echo ${MARK}_AGES`,
    // How long ago each one was written, by that computer's own clock: whose work it is (touchedBy).
    'now=$(date +%s); { g diff --no-ext-diff --name-only --no-renames -z "$b" --; g ls-files -z --others --exclude-standard; } | head -c 40000 | while IFS= read -r -d "" f; do m=$(date -r "./$f" +%s 2>/dev/null) && printf "%s\t%s\n" $((now-m)) "$f"; done | head -n 400',
    `echo ${MARK}_PATCH`,
    '{ g diff --no-ext-diff -M "$b" --; g ls-files -z --others --exclude-standard | head -c 20000 | xargs -0 -n 1 git -c core.quotepath=off -c color.ui=never diff --no-ext-diff --no-index -- /dev/null 2>/dev/null; } ' +
      `| head -c ${PATCH_BYTES} | gzip -c | base64 | tr -d '\\r\\n' | head -c ${PACKED}`,
    'echo; true'
  ].join('\n')
}

// "src/{a => b}/x.ts" and "a.ts => b.ts" → where the file is now.
const renamed = (p: string): string => (p.includes(' => ') ? p.replace(/\{[^{}]* => ([^{}]*)\}/, '$1').replace(/^.* => /, '').replaceAll('//', '/') : p)

// Packed text cut short still opens up to where it was cut.
function unpack(b64: string): string {
  if (!b64) return ''
  try {
    return gunzipSync(Buffer.from(b64, 'base64'), { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8')
  } catch {
    return ''
  }
}

export interface Read {
  files: FileChange[]
  ages?: Record<string, number> // seconds since each was last written
  more: number
  patches: Record<string, string>
}

// `mask`: the values of keys the work had, and anything that reads as a secret, never get to a screen.
export function parseChanges(text: string, mask: (t: string) => string = (t) => t): Read | undefined {
  const out = text.replace(/\r/g, '')
  const from = out.indexOf(`${MARK}\n`)
  const at = out.indexOf(`${MARK}_PATCH`)
  if (from < 0 || at < from) return undefined
  const patch = unpack((out.slice(at).split('\n')[1] ?? '').trim())
  // Split before it is read, so each file keeps its own piece as Git wrote it.
  const pieces = new Map<string, { file: FileChange; text: string }>()
  for (const piece of patch.split(/^(?=diff --git )/m)) {
    const [read] = parsePatch(piece)
    if (!read) continue
    const { lines: _lines, cut: _cut, ...file } = read
    pieces.set(file.path, { file, text: mask(piece.length > FILE_PATCH ? piece.slice(0, FILE_PATCH) : piece) })
  }
  const files: FileChange[] = []
  const split = out.indexOf(`${MARK}_AGES`)
  const ages = Object.fromEntries((split < 0 ? '' : out.slice(split, at)).split('\n').flatMap((l) => (/^-?\d+\t./.test(l) ? [[l.slice(l.indexOf('\t') + 1), Number.parseInt(l, 10)]] : [])))
  for (const line of out.slice(from + MARK.length + 1, split < 0 ? at : split).split('\n')) {
    const added = /^new\t(.+)$/.exec(line)
    const m = added ? undefined : /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line)
    const path = added?.[1] ?? (m ? renamed(m[3]!) : undefined)
    if (!path || files.some((f) => f.path === path)) continue
    const known = pieces.get(path)?.file
    // The count is Git's own: a patch cut short would tell a smaller one.
    files.push(m ? { path, adds: Number(m[1]) || 0, dels: Number(m[2]) || 0, state: known?.state ?? 'changed', ...(m[1] === '-' ? { binary: true as const } : {}) } : (known ?? { path, adds: 0, dels: 0, state: 'new' }))
  }
  const kept = files.slice(0, MAX_FILES)
  return { files: kept, ages, more: files.length - kept.length, patches: Object.fromEntries(kept.flatMap((f) => (pieces.has(f.path) ? [[f.path, pieces.get(f.path)!.text]] : []))) }
}

export const setOf = (c: Pick<WorkCopy, 'id' | 'main' | 'branch'>, read: Read, mine: string[], now: number): ChangeSet => ({ id: c.id, name: basename(c.main), branch: c.branch, files: read.files.map((f) => (read.ages?.[f.path] === undefined ? f : { ...f, at: now - read.ages[f.path]! * 1000 })), ...(read.more ? { more: read.more } : {}), whole: true, ...(mine.length < read.files.length ? { mine } : {}) })

// The files a reply changed itself, of all that changed in the place: written while something of its own ran, and among
// several agents at once in one copy, the ones its own steps name. One taken away has no date: a step that names it says so.
// The dates are in whole seconds, and were asked for at some moment between `asked` and `now`.
const SLACK_MS = 1_000
export function touchedBy(m: Pick<Message, 'run'>, read: Read, now: number, asked = now): string[] {
  const ran = (m.run?.steps ?? []).filter((s) => s.tool && s.at !== undefined && s.kind !== 'steer' && !isCopyScript(s.input))
  const said = ran.map((s) => slashed(`${s.input ?? ''} ${s.detail ?? ''}`)).join('\n')
  const named = (f: FileChange): boolean => said.includes(slashed(f.path).split('/').pop()!)
  const during = read.files.filter((f) => {
    if (f.state === 'gone') return named(f) && /\b(rm|del|unlink|mv)\b/.test(said)
    const age = read.ages?.[f.path]
    if (age === undefined) return false
    const [from, to] = [asked - age * 1000 - SLACK_MS, now - age * 1000 + SLACK_MS]
    return ran.some((s) => to >= s.at! && from <= (s.status === 'running' || s.ms === undefined ? now : s.at! + s.ms))
  })
  const own = during.filter(named)
  return (own.length ? own : during).map((f) => f.path)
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
  // Without what sits inside a separate copy, once Git told the whole of it.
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
// A path written from the agent's folder ("copies/loja-x/a.ts") is in the copy too.
export const inside = (path: string, copy: string): boolean => slashed(path).startsWith(`${slashed(copy)}/`) || slashed(path).includes(`copies/${slashed(copy).split('/').pop()!}/`)

// The copies a reply worked in: the ones its steps name, by path or by folder.
export const workedInCopies = (run: Pick<Run, 'steps'> | undefined, copies: readonly WorkCopy[]): WorkCopy[] => {
  const said = (run?.steps ?? []).filter((s: Step) => s.kind !== 'steer').map((s) => slashed(`${s.input ?? ''} ${s.detail ?? ''} ${s.output ?? ''}`)).join('\n')
  return copies.filter((c) => said.includes(slashed(c.path)) || said.includes(`copies/${slashed(c.path).split('/').pop()!}`))
}
