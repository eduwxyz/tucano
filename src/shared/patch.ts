// A patch as Git writes it, read into files and lines for a screen (what a piece of work changed: src/core/changes.ts).

export interface FileChange {
  path: string
  adds: number
  dels: number
  state: 'new' | 'changed' | 'gone'
  binary?: true
  at?: number // when it was last written, where that is known
  since?: number // when a reply at work was first seen to have changed it, if it did it again later
}
// What changed in one place: a separate copy of a project, or files edited with nothing to compare them against.
export interface ChangeSet {
  id: string // how its patch is kept (Run.changes, stepOutput)
  name: string // the project's
  branch?: string
  files: FileChange[]
  more?: number // files past the ones listed
  whole?: true // everything the work changed there so far: a later one of the same id takes its place
  mine?: string[] // of those, the ones this reply itself changed: colleagues may work in the same place at once
}

export type PatchLine = { kind: 'add' | 'del' | 'same'; text: string; n?: number } | { kind: 'gap'; same: number }
export interface FilePatch extends FileChange {
  lines: PatchLine[]
  cut?: true // the patch was longer than what is kept
}

const unquote = (p: string): string => (p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\') : p)
const nameIn = (line: string): string => {
  const p = unquote(line.slice(4).replace(/\t.*$/, ''))
  return p === '/dev/null' ? '' : p.replace(/^[ab]\//, '')
}

// Tolerates a patch cut in the middle of a line or of a file: what is there is read.
// A stretch said to start at line 0 is one whose place isn't known (src/core/changes.ts, editOf): no numbers.
export function parsePatch(text: string): FilePatch[] {
  const files: FilePatch[] = []
  let file: FilePatch | undefined
  let oldName = ''
  let left = 0 // lines the stretch still has, on each side: past them, "--- x" is a header again and not a line taken out
  let right = 0
  let a = 0
  let b = 0
  let known = true
  let lastOld = 0
  const at = (n: number): { n?: number } => (known ? { n } : {})
  for (const line of text.split('\n')) {
    if (file && (left > 0 || right > 0)) {
      const c = line[0]
      if (c === '\\') continue
      if (c === '+') {
        file.lines.push({ kind: 'add', text: line.slice(1), ...at(b++) })
        file.adds++
        right--
      } else if (c === '-') {
        file.lines.push({ kind: 'del', text: line.slice(1), ...at(a++) })
        file.dels++
        left--
      } else if (c === ' ' || line === '') {
        file.lines.push({ kind: 'same', text: line.slice(1), ...at(b++) })
        a++
        left--
        right--
      }
      if (c === '+' || c === '-' || c === ' ' || line === '') {
        lastOld = a
        continue
      }
      left = right = 0
    }
    if (line.startsWith('diff --git ')) {
      const m = /^diff --git (?:"?a\/)(.*?)"? (?:"?b\/)(.*?)"?$/.exec(line)
      file = { path: m?.[2] ?? '', adds: 0, dels: 0, state: 'changed', lines: [] }
      files.push(file)
      oldName = ''
      lastOld = 0
    } else if (!file) continue
    else if (line.startsWith('new file')) file.state = 'new'
    else if (line.startsWith('deleted file')) file.state = 'gone'
    else if (line.startsWith('rename to ')) file.path = unquote(line.slice(10))
    else if (line.startsWith('Binary files')) file.binary = true
    else if (line.startsWith('--- ')) oldName = nameIn(line)
    else if (line.startsWith('+++ ')) file.path = nameIn(line) || oldName || file.path
    else if (line.startsWith('@@')) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (!m) continue
      const between = file.lines.length > 0
      a = Number(m[1])
      b = Number(m[3])
      left = m[2] === undefined ? 1 : Number(m[2])
      right = m[4] === undefined ? 1 : Number(m[4])
      known = !(a === 0 && left > 0) && !(b === 0 && right > 0)
      const same = !known ? 0 : between ? a - lastOld : a - 1
      if (same > 0 || (between && !known)) file.lines.push({ kind: 'gap', same: Math.max(0, same) })
    }
  }
  return files.filter((f) => f.path)
}

// The words that changed between a line taken out and the one put in its place: the stretch between what both start
// and end with. Nothing when they have too little in common for it to help.
export function changedPart(del: string, add: string): { del: [number, number]; add: [number, number] } | undefined {
  let start = 0
  while (start < del.length && start < add.length && del[start] === add[start]) start++
  let end = 0
  while (end < del.length - start && end < add.length - start && del[del.length - 1 - end] === add[add.length - 1 - end]) end++
  const shared = del.slice(0, start).trim().length + del.slice(del.length - end).trim().length
  if (shared < 4 || shared < Math.min(del.trim().length, add.trim().length) * 0.25) return undefined
  return { del: [start, del.length - end], add: [start, add.length - end] }
}

// The ones that changed most first, with tests after what they test: past a few, a list of files is told by its first ones.
const isTest = (path: string): boolean => /(^|[\\/])(tests?|__tests__|specs?)[\\/]|[._-](test|spec)\.[^.\\/]+$/i.test(path)
export const mostFirst = <T extends Pick<FileChange, 'adds' | 'dels' | 'path'>>(files: readonly T[]): T[] => [...files].sort((a, b) => Number(isTest(a.path)) - Number(isTest(b.path)) || b.adds + b.dels - (a.adds + a.dels) || (a.path < b.path ? -1 : 1))

export const totals = (files: readonly FileChange[]): { adds: number; dels: number } => files.reduce((t, f) => ({ adds: t.adds + f.adds, dels: t.dels + f.dels }), { adds: 0, dels: 0 })
