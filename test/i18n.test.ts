// The catalogs in locales/ and the code that reads them stay in step: every id the code asks
// for exists, with the values its message names; every message parses; Portuguese and English
// are complete; a translation names only the values its message has; nothing is left over.
// `npm run i18n:check` runs this file alone.
import { parse } from '@babel/parser'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { argumentsOf, formatParts, parseMessage } from '../src/shared/icu'
import { L, LANGS, PSEUDO, SOURCE_LANG, catalogs, inLang, isLang, lang, langName, langOf, setLang } from '../src/shared/lang'

const ROOT = join(__dirname, '..')
const LOCALES = join(ROOT, 'locales')
const COMPLETE = ['pt', 'en'] // the two the app has always had: never a message short
const ID = /^[a-z][A-Za-z0-9]*(\.[A-Za-z0-9_-]+)+$/

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [join(dir, e.name)] : []))

const onDisk = readdirSync(LOCALES)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''))
const all = catalogs()
const source = all[SOURCE_LANG]!
const groups = new Set(Object.keys(source).map((id) => id.split('.')[0]))

// The values each message names, in any of the complete catalogs.
const declared = new Map<string, Set<string>>()
for (const id of Object.keys(source)) {
  const names = new Set<string>()
  for (const code of COMPLETE)
    try {
      for (const name of argumentsOf(parseMessage(all[code]?.[id] ?? ''), new Map()).keys()) names.add(name)
    } catch {
      // reported by the parse test
    }
  declared.set(id, names)
}

type Call = { file: string; line: number; id?: string; keys?: string[]; old: boolean }
const calls: Call[] = []
const literals = new Set<string>()
// Every literal in src/ shaped like a message id, with its location. L(anId) hides the id from the
// call check below when it comes from a map or a helper; this catches those too. Catalog ids have at
// least three parts, so "core.js" (a Node built-in) is not one.
const idLiterals = new Map<string, string>()
for (const file of files(join(ROOT, 'src'))) {
  const src = readFileSync(file, 'utf8')
  const ast = parse(src, { sourceType: 'module', plugins: file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'] })
  const where = relative(ROOT, file)
  const literal = (value: string, n: unknown): void => {
    literals.add(value)
    const parts = value.split('.')
    if (ID.test(value) && parts.length > 2 && groups.has(parts[0]!)) idLiterals.set(value, `${where}:${(n as { loc: { start: { line: number } } }).loc.start.line}`)
  }
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return
    const node = n as { type?: string; [k: string]: unknown }
    if (node.type === 'StringLiteral') literal(node['value'] as string, node)
    if (node.type === 'TemplateElement') literal((node['value'] as { cooked: string }).cooked, node)
    if (node.type === 'CallExpression') {
      const callee = node['callee'] as { type: string; name?: string }
      const args = node['arguments'] as { type: string; value?: string; properties?: { type: string; key?: { type: string; name?: string; value?: string } }[] }[]
      if (callee.type === 'Identifier' && callee.name === 'L' && args.length) {
        const line = (node['loc'] as { start: { line: number } }).start.line
        const [a, b] = args
        const old = args.length === 2 && b!.type !== 'ObjectExpression'
        const keys = b?.type === 'ObjectExpression' && b.properties!.every((p) => p.type === 'ObjectProperty') ? b.properties!.map((p) => p.key!.name ?? p.key!.value ?? '') : undefined
        calls.push({ file: where, line, id: a!.type === 'StringLiteral' ? a!.value : undefined, keys: keys ?? (args.length === 1 ? [] : undefined), old })
      }
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue
      if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') walk(v)
    }
  }
  walk(ast.program)
}

describe('the catalogs', () => {
  it('are each a language the app lists', () => {
    expect(new Set(onDisk), 'a catalog in locales/ that src/shared/lang.ts does not import (add it to CATALOGS)').toEqual(new Set(LANGS))
    for (const code of LANGS) expect(isLang(code)).toBe(true)
  })

  it('hold only valid ids and strings', () => {
    const bad: string[] = []
    for (const [code, catalog] of Object.entries(all))
      for (const [id, text] of Object.entries(catalog)) if (!ID.test(id) || typeof text !== 'string') bad.push(`${code}: ${id}`)
    expect(bad).toEqual([])
  })

  it('have every message in Portuguese and English, and nothing the source lacks in any language', () => {
    const problems: string[] = []
    for (const code of COMPLETE) for (const id of Object.keys(source)) if (all[code]?.[id] === undefined) problems.push(`${code} is missing ${id}`)
    for (const [code, catalog] of Object.entries(all)) for (const id of Object.keys(catalog)) if (source[id] === undefined) problems.push(`${code} has ${id}, which ${SOURCE_LANG}.json doesn't`)
    expect(problems).toEqual([])
  })

  it('parse, and name only the values their message has', () => {
    const problems: string[] = []
    for (const [code, catalog] of Object.entries(all))
      for (const [id, text] of Object.entries(catalog)) {
        try {
          const names = [...argumentsOf(parseMessage(text)).keys()]
          const extra = names.filter((n) => !declared.get(id)?.has(n))
          if (extra.length) problems.push(`${code} ${id}: {${extra.join('}, {')}} is not one of this message's values (${[...(declared.get(id) ?? [])].join(', ') || 'none'})`)
        } catch (e) {
          problems.push(`${code} ${id}: ${(e as Error).message}`)
        }
      }
    expect(problems).toEqual([])
  })
})

describe('the code', () => {
  it('has no L(pt, en) left (npm run i18n:migrate moves them)', () => {
    expect(calls.filter((c) => c.old).map((c) => `${c.file}:${c.line}`)).toEqual([])
  })

  it('asks only for ids the catalogs have, with the values each names', () => {
    const problems: string[] = []
    for (const c of calls) {
      if (c.old || c.id === undefined) continue
      if (source[c.id] === undefined) {
        problems.push(`${c.file}:${c.line} ${c.id} is not in locales/${SOURCE_LANG}.json`)
        continue
      }
      if (!c.keys) continue
      const want = [...(declared.get(c.id) ?? [])]
      const missing = want.filter((n) => !c.keys!.includes(n))
      const unused = c.keys.filter((n) => !want.includes(n))
      if (missing.length) problems.push(`${c.file}:${c.line} ${c.id} needs {${missing.join('}, {')}}`)
      if (unused.length) problems.push(`${c.file}:${c.line} ${c.id} has no {${unused.join('}, {')}}`)
    }
    // The loop above skips L(anId): its id is a value in a map or an argument to a helper that calls
    // L(). Check every catalog-shaped literal in src/ instead, so a typo fails here rather than printing
    // the raw id at runtime.
    const direct = new Set(calls.map((c) => c.id).filter((id): id is string => id !== undefined))
    for (const [id, at] of idLiterals) if (!direct.has(id) && source[id] === undefined) problems.push(`${at} ${id} is not in locales/${SOURCE_LANG}.json`)
    expect(problems).toEqual([])
  })

  it('asks each bundle only for the groups it carries (electron.vite.config.ts)', () => {
    // shared/ runs in both, so only its own; the window carries ui and shared; the rest, all but ui. The server's own
    // pages (server.*, src/server only) ride in the same bundle.
    const carried = (file: string): string[] =>
      file.startsWith('src/shared/') ? ['shared'] : file.startsWith('src/renderer/') ? ['ui', 'shared'] : file.startsWith('src/server/') ? ['server', 'core', 'main', 'shared'] : ['core', 'main', 'shared']
    const wrong = calls.filter((c) => c.id && !carried(c.file.split('\\').join('/')).includes(c.id.slice(0, c.id.indexOf('.'))))
    expect(wrong.map((c) => `${c.file}:${c.line} ${c.id}`)).toEqual([])
  })

  it('uses every message (an id is named somewhere in src/)', () => {
    expect(Object.keys(source).filter((id) => !literals.has(id))).toEqual([])
  })
})

describe('L()', () => {
  it('fills in values, plurals and selects in each language', () => {
    try {
      setLang('pt')
      expect(L('core.agentImport.nSkillsBeyondSkills', { n: 1, skills: 50 })).toBe('1 skill além de 50')
      expect(L('core.agentImport.nChannelsBeyondChannels', { n: 3, channels: 20 })).toBe('3 canais além de 20')
      setLang('en')
      expect(L('core.agentImport.nSkillsBeyondSkills', { n: 3, skills: 50 })).toBe('3 skills beyond 50')
      expect(L('core.agentImport.nMemoriesBeyondMemories', { n: 1, memories: 9 })).toBe('1 memory beyond 9')
    } finally {
      setLang('pt')
    }
  })

  it('speaks English in a language it has no catalog for, and gives the id for a message no catalog has', () => {
    try {
      setLang('xx')
      expect(L('core.agentImport.pictureTooBig')).toBe('the picture (too big)')
      setLang('pt')
      expect(L('no.such.message')).toBe('no.such.message')
    } finally {
      setLang('pt')
    }
  })

  it('speaks another language for a moment, and goes back to the one there was, even when it throws', () => {
    try {
      setLang('pt')
      expect(inLang('en', () => L('core.agentImport.pictureTooBig'))).toBe('the picture (too big)')
      expect(lang()).toBe('pt')
      expect(() =>
        inLang('en', () => {
          throw new Error('boom')
        })
      ).toThrow('boom')
      expect(lang()).toBe('pt')
      // A code with no catalog speaks English inside, as setLang does.
      expect(inLang('xx', () => lang())).toBe(SOURCE_LANG)
      expect(lang()).toBe('pt')
    } finally {
      setLang('pt')
    }
  })

  it('pseudolocalizes the English text, values left as they are', () => {
    try {
      setLang(PSEUDO)
      expect(L('core.agentImport.nSkillsBeyondSkills', { n: 2, skills: 50 })).toMatch(/^⟦2 skílls béýöñd 50·+⟧$/)
    } finally {
      setLang('pt')
    }
  })

  it('recognizes Simplified Chinese without matching Traditional Chinese locales', () => {
    expect(langName('zh-Hans')).toBe('简体中文')
    for (const tag of ['zh', 'zh-CN', 'zh_SG', 'zh-Hans', 'zh-Hans-CN']) expect(langOf(tag)).toBe('zh-Hans')
    for (const tag of ['zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant-CN']) expect(langOf(tag)).not.toBe('zh-Hans')
    expect(inLang('zh-Hans', () => L('ui.pages.save'))).toBe('保存')
  })

  it('names languages in themselves, and starts a new install in the system language it has', () => {
    expect(langName('pt')).toBe('Português')
    expect(langName('en')).toBe('English')
    expect(langOf(undefined)).toBe('pt')
    expect(langOf('pt-PT')).toBe('pt')
    expect(langOf('en-GB')).toBe('en')
    expect(langOf('de-DE')).toBe('en')
    expect(langOf('qps')).toBe(PSEUDO)
  })
})

describe('icu', () => {
  const fmt = (text: string, values: Record<string, unknown> = {}, locale = 'en-US'): string => formatParts(parseMessage(text), values, locale)
  it('reads apostrophes as ICU does', () => {
    expect(fmt("isn't")).toBe("isn't")
    expect(fmt("'{'name'}' is {name}", { name: 'x' })).toBe('{name} is x')
    expect(fmt("it''s {n}", { n: 1 })).toBe("it's 1")
    expect(fmt("{n, plural, one {# item '#'1} other {# items}}", { n: 1 })).toBe('1 item #1')
  })
  it('picks exact, then the language’s plural category, then other', () => {
    const m = '{n, plural, =0 {none} one {# skill} other {# skills}}'
    expect([0, 1, 2].map((n) => fmt(m, { n }))).toEqual(['none', '1 skill', '2 skills'])
    expect(fmt('{n, plural, one {# dia} other {# dias}}', { n: 0 }, 'pt-BR')).toBe('0 dia')
  })
  it('selects on a value, else other', () => {
    expect(fmt('{on, select, true {yes} other {no}}', { on: true })).toBe('yes')
    expect(fmt('{on, select, true {yes} other {no}}', { on: false })).toBe('no')
  })
  it('rejects a broken message', () => {
    expect(() => parseMessage('{n, plural, one {x}}')).toThrow()
    expect(() => parseMessage('{name')).toThrow()
    expect(() => parseMessage('a } b')).toThrow()
  })
})
