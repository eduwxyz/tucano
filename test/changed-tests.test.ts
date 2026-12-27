import { describe, expect, it } from 'vitest'
import { changedLabels, testsFor, touchesAll } from '../scripts/lib/changed-tests'

// A small repository in memory: what each file says now, and what the changed ones said before.
const NOW: Record<string, string> = {
  'locales/en.json': '{"ui.side.board":"Board","ui.board.empty":"Nothing"}',
  'src/shared/lang.ts': "import en from '../../locales/en.json'\nexport const L = (id) => en[id]",
  'src/renderer/Side.tsx': "import { L } from '../shared/lang'\nexport const side = () => L('ui.side.board')",
  'src/renderer/Board.tsx': "import { L } from '../shared/lang'\nexport const board = () => L('ui.board.empty')",
  'src/renderer/styles.css': '.a{}',
  'src/server/index.ts': 'export const WEB = 1',
  'src/core/guide/limits.md': '# Limits',
  'test/helpers/open.ts': "import { side } from '../../src/renderer/Side'\nexport const open = side",
  'test/side.test.ts': "import { open } from './helpers/open'",
  'test/board.test.ts': "import { board } from '../src/renderer/Board'",
  'test/style.test.ts': "readFileSync(new URL('../src/renderer/styles.css', import.meta.url))",
  'test/web.test.ts': "readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'))",
  'test/other-index.test.ts': "expect(name).toBe('index.ts')",
  'test/guide.test.ts': "const pages = import.meta.glob('../src/core/guide/*.md', { eager: true })",
  'test/labels.test.ts': "for (const f of readdirSync(join(root, '../src/renderer'))) check(f)",
  'test/folders.test.ts': "import { x } from '../src/server/index'\nexpect(readdirSync(dir)).toEqual([])"
}

const picked = async (before: Record<string, string | null>, now: Record<string, string | null> = {}): Promise<string[]> => {
  const all = Object.fromEntries(Object.entries({ ...NOW, ...now }).filter(([, text]) => text !== null)) as Record<string, string>
  const strip = async (_: string, text: string): Promise<string> => text.replace(/\/\/.*$/gm, '').replace(/^type .*$/gm, '').trim()
  const code = new Map<string, string>()
  for (const [path, text] of Object.entries(all)) if (/\.tsx?$/.test(path)) code.set(path, await strip(path, text))
  const r = await testsFor({ files: Object.keys(all), code, changed: Object.keys(before), before: (p) => before[p] ?? null, after: (p) => all[p] ?? null, strip })
  // The one that reads a folder of the repository goes with any change; the tests below are about the rest.
  expect(r.tests).toContain('test/labels.test.ts')
  return r.tests.filter((t) => t !== 'test/labels.test.ts').map((t) => t.slice(5, -8))
}

describe('the tests a change reaches', () => {
  it('follows imports, through a test’s helper too', async () => {
    expect(await picked({ 'src/renderer/Side.tsx': 'export const side = 1' })).toEqual(['side'])
  })

  it('counts a label for the files that use it, not for everything that shows text', async () => {
    expect(await picked({ 'locales/en.json': '{"ui.side.board":"Tasks","ui.board.empty":"Nothing"}' })).toEqual(['side'])
  })

  it('leaves out an edit that changes only types or comments', async () => {
    expect(await picked({ 'src/shared/lang.ts': `// Old words.\ntype Id = string\n${NOW['src/shared/lang.ts']}` })).toEqual([])
  })

  it('finds a test that opens the file by its path, whole or in pieces', async () => {
    expect(await picked({ 'src/renderer/styles.css': '' })).toEqual(['style'])
    expect(await picked({ 'src/server/index.ts': '' })).toEqual(['web', 'folders'])
  })

  it('finds a test that loads a folder’s files, a new or a deleted one included', async () => {
    expect(await picked({ 'src/core/guide/limits.md': '# Old' })).toEqual(['guide'])
    expect(await picked({ 'src/core/guide/new.md': null }, { 'src/core/guide/new.md': '# New' })).toEqual(['guide'])
    expect(await picked({ 'src/core/guide/limits.md': '# Old' }, { 'src/core/guide/limits.md': null })).toEqual(['guide'])
  })

  it('runs a test that changed itself', async () => {
    expect(await picked({ 'test/board.test.ts': '' })).toEqual(['board'])
  })

  it('picks every test when what they all run on changed', async () => {
    const r = await testsFor({ files: Object.keys(NOW), code: new Map(), changed: ['vitest.config.ts'], before: () => null, after: () => null, strip: async (_, t) => t })
    expect(r).toMatchObject({ all: 'vitest.config.ts' })
    expect(r.tests).toHaveLength(8)
    expect(['package-lock.json', 'test/helpers/run-temp.ts', 'vendor/keytar/index.js'].every(touchesAll)).toBe(true)
    expect(touchesAll('test/helpers/open.ts')).toBe(false)
  })

  it('compares a catalog label by label, the plural forms too', () => {
    expect([...changedLabels('{"a":"1","b":{"one":"x"},"c":"3"}', '{"a":"1","b":{"one":"y"},"d":"4"}')]).toEqual(['b', 'c', 'd'])
  })
})
