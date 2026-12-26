// Which test files a change can reach (scripts/test-changed.mjs). Vitest's own --changed goes by the
// import graph alone, and here that picks nearly everything: one new label touches locales/en.json,
// which every file that shows text reaches. So a change is read by what it does:
//   - a label counts for the files that use that label, not for all that load the catalog;
//   - an edit to types or comments, which leaves the JavaScript as it was, counts for nothing;
//   - a test that opens a file by its path, without importing it, counts as reaching it.
import { posix } from 'node:path'

export const isTest = (path: string): boolean => /^test\/.*\.test\.tsx?$/.test(path)
export const isCode = (path: string): boolean => /^(src|test|scripts)\/.*\.(ts|tsx|mts|mjs|js)$/.test(path) && !/\.d\.m?ts$/.test(path)
const isCatalog = (path: string): boolean => /^locales\/[\w-]+\.json$/.test(path)

// What every test runs on: nobody can say which ones a change here leaves alone.
export const touchesAll = (path: string): boolean => /^(package-lock\.json|vitest\.config\.ts|tsconfig\.json|vendor\/.*|test\/helpers\/(run-temp|worker-temp|shards|last-failures|test-runs)\.ts)$/.test(path)

const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*["'`](\.[^"'`\n]+)["'`]/g
const GLOB = /import\.meta\.glob(?:<[^(]*>)?\(\s*(["'`])(\.[^"'`\n]+)\1/g
const TEXT = /(["'`])((?:\\.|(?!\1)[^\\\n])*)\1/g
const ENDINGS = ['', '.ts', '.tsx', '.mts', '.mjs', '.js', '/index.ts', '/index.tsx']

function target(from: string, spec: string, files: Set<string>): string | undefined {
  const path = posix.join(posix.dirname(from), spec.replace(/\?.*$/, ''))
  return ENDINGS.map((end) => path + end).find((p) => files.has(p)) ?? (files.has(path.replace(/\.js$/, '.ts')) ? path.replace(/\.js$/, '.ts') : undefined)
}

// "./guide/*.md" as a test on whole paths. Vite's patterns here use only * and **.
function globbed(from: string, pattern: string): (path: string) => boolean {
  const path = posix.join(posix.dirname(from), pattern).replace(/[.+^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^${path.replace(/\*\*\/|\*/g, (stars) => (stars === '*' ? '[^/]*' : '(?:.*/)?'))}$`)
  return (p) => re.test(p)
}

// Does a file write this path, to open it? In one text ("../src/server/index.ts"), or in the pieces of a
// join ('src', 'server', 'index.ts'), where the name of a code file alone says too little.
function names(words: Set<string>, path: string): boolean {
  const name = posix.basename(path)
  const folder = posix.basename(posix.dirname(path))
  for (const word of words) if (word.endsWith(`${folder}/${name}`)) return true
  return words.has(name) && (!isCode(path) || words.has(folder))
}

const texts = (code: string): string[] => [...code.matchAll(TEXT)].map((m) => m[2]!)

/** The labels that are not the same in the two versions of a catalog. */
export function changedLabels(before: string | null, after: string | null): Set<string> {
  const [a, b] = [before, after].map((json) => (json ? (JSON.parse(json) as Record<string, unknown>) : {})) as [Record<string, unknown>, Record<string, unknown>]
  return new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])))
}

export type Change = {
  files: string[] // every file there is now
  code: Map<string, string> // the JavaScript of each code file: no types, no comments that matter
  changed: string[] // the paths that differ from the base, deleted ones too
  before: (path: string) => string | null // the text a path had at the base
  after: (path: string) => string | null
  strip: (path: string, text: string) => Promise<string>
}

/** The tests to run, or 'all' with the path that asks for them. */
export async function testsFor(c: Change): Promise<{ tests: string[]; all?: string }> {
  const all = c.files.filter(isTest)
  const base = c.changed.find(touchesAll)
  if (base) return { tests: all, all: base }

  const hit = new Set<string>() // the files whose own behavior may be another
  const opened = new Set<string>() // what may be opened by its path
  const labels = new Set<string>()
  for (const path of c.changed) {
    const [was, is] = [c.before(path), c.after(path)]
    opened.add(path)
    if (isCatalog(path)) for (const label of changedLabels(was, is)) labels.add(label)
    else if (isCode(path) && was !== null && is !== null && (await c.strip(path, was)) === c.code.get(path)) continue
    else hit.add(path)
  }

  const uses = new Map<string, string[]>()
  const walkers: string[] = []
  const files = new Set(c.files)
  const everything = [...new Set([...c.files, ...opened])]
  for (const [path, code] of c.code) {
    const loads = [...code.matchAll(IMPORT)].map((m) => target(path, m[1]!, files)).filter((p) => p !== undefined)
    for (const [, , pattern] of code.matchAll(GLOB)) loads.push(...everything.filter(globbed(path, pattern!)))
    for (const file of loads) uses.set(file, [...(uses.get(file) ?? []), path])
    const words = new Set(texts(code))
    if (labels.size && [...words].some((w) => labels.has(w))) hit.add(path)
    if (!path.startsWith('test/')) continue
    if ([...opened].some((file) => names(words, file))) hit.add(path)
    // One that goes through the repository's folders (every component, every catalog) reads what changed too.
    const outside = code.replace(/^\s*(import|export)\b.*$/gm, '')
    if (/\breaddirSync\b|\bls-files\b/.test(outside) && texts(outside).some((w) => /^(\.\.?\/)*(src|locales|scripts|docs)(\/|$)/.test(w))) walkers.push(path)
  }

  const seen = new Set([...hit, ...(opened.size ? walkers : [])])
  const queue = [...seen]
  for (let path = queue.pop(); path; path = queue.pop()) {
    for (const user of uses.get(path) ?? []) if (!seen.has(user)) seen.add(user), queue.push(user)
  }
  return { tests: all.filter((t) => seen.has(t)) }
}
