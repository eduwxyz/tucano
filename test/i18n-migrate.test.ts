// scripts/i18n/migrate.mjs: an L('Português', 'English') call becomes a catalog entry with the same
// text in each language, whatever the template did (values, plurals, picks, fallbacks).
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain script, without types
import { makeIds, migrateSource } from '../scripts/i18n/migrate.mjs'
import { formatParts, parseMessage } from '../src/shared/icu'

const FILE = join(__dirname, '..', 'src', 'core', 'sample-file.ts')
const HEAD = "import { L } from '../shared/lang'\n"

const run = (body: string, catalogs = { en: {} as Record<string, string>, pt: {} as Record<string, string> }) => {
  const r = migrateSource(HEAD + body, FILE, makeIds(catalogs)) as { code: string; done: number; left: { line: number }[] }
  return { ...r, code: r.code.slice(HEAD.length), catalogs }
}
const say = (text: string | undefined, values: Record<string, unknown>, locale: string): string => formatParts(parseMessage(text!), values, locale)

describe('i18n:migrate', () => {
  it('gives a pair an id from the English, grouped by its file', () => {
    const r = run("const a = L('Salvar', 'Save')\nconst b = L('Salvar', 'Save')")
    expect(r.code).toBe("const a = L('core.sampleFile.save')\nconst b = L('core.sampleFile.save')")
    expect(r.catalogs).toEqual({ en: { 'core.sampleFile.save': 'Save' }, pt: { 'core.sampleFile.save': 'Salvar' } })
  })

  it('names the values and turns the plural ternaries into ICU plurals', () => {
    const r = run('const s = (n: number, cap: number) => L(`${n} skill${n > 1 ? \'s\' : \'\'} além de ${cap}`, `${n} skill${n > 1 ? \'s\' : \'\'} beyond ${cap}`)')
    expect(r.code).toBe("const s = (n: number, cap: number) => L('core.sampleFile.nSkillsBeyondCap', { n, cap })")
    const { en, pt } = r.catalogs
    expect(en['core.sampleFile.nSkillsBeyondCap']).toBe('{n} skill{n, plural, one {} other {s}} beyond {cap}')
    expect(say(en['core.sampleFile.nSkillsBeyondCap'], { n: 1, cap: 5 }, 'en-US')).toBe('1 skill beyond 5')
    expect(say(pt['core.sampleFile.nSkillsBeyondCap'], { n: 3, cap: 5 }, 'pt-BR')).toBe('3 skills além de 5')
  })

  it('keeps n === 1 as exactly one', () => {
    const r = run("const s = (n: number) => L(`${n} ${n === 1 ? 'ação' : 'ações'}`, `${n} ${n === 1 ? 'action' : 'actions'}`)")
    expect(Object.values(r.catalogs.pt)).toEqual(['{n} {n, plural, =1 {ação} other {ações}}'])
    expect(say(Object.values(r.catalogs.pt)[0], { n: 0 }, 'pt-BR')).toBe('0 ações')
  })

  it('reads a value inside a branch only when that branch is taken', () => {
    const r = run("const s = (r: { why?: string }) => L(`Parou${r.why ? `: ${r.why.trim()}` : ''}.`, `Stopped${r.why ? `: ${r.why.trim()}` : ''}.`)")
    expect(r.code).toContain('hasWhy: !!r.why, why: r.why ? r.why.trim() : undefined')
    expect(say(r.catalogs.en['core.sampleFile.stopped'], { hasWhy: false }, 'en-US')).toBe('Stopped.')
    expect(say(r.catalogs.en['core.sampleFile.stopped'], { hasWhy: true, why: 'tired' }, 'en-US')).toBe('Stopped: tired.')
  })

  it('turns a fallback into a pick of the message’s own', () => {
    const r = run("const s = (name?: string) => L(`Feito por ${name ?? 'um agente'}`, `Done by ${name ?? 'an agent'}`)")
    expect(r.code).toBe("const s = (name?: string) => L('core.sampleFile.doneByAnAgent', { name, hasName: name != null })")
    expect(say(r.catalogs.pt['core.sampleFile.doneByAnAgent'], { hasName: false }, 'pt-BR')).toBe('Feito por um agente')
  })

  it('splits a pair of ternaries on the same test into two messages', () => {
    const r = run("const s = (copied: boolean) => L(copied ? 'Copiado' : 'Copiar', copied ? 'Copied' : 'Copy')")
    expect(r.code).toBe("const s = (copied: boolean) => (copied ? L('core.sampleFile.copied') : L('core.sampleFile.copy'))")
  })

  it('escapes braces and keeps apostrophes as they read', () => {
    const r = run('const s = L(\'Responda com {"ok": true}\', "Answer with {\\"ok\\": true}, it\'s JSON")')
    const en = Object.values(r.catalogs.en)[0]!
    expect(say(en, {}, 'en-US')).toBe('Answer with {"ok": true}, it\'s JSON')
  })

  it('leaves what is not text for a person to move, and changes nothing the second time', () => {
    const first = run('const s = (pt: string, en: string) => L(pt, en)')
    expect(first.left).toHaveLength(1)
    expect(first.code).toBe('const s = (pt: string, en: string) => L(pt, en)')
    const done = run("const a = L('Salvar', 'Save')")
    expect(run(done.code, done.catalogs).done).toBe(0)
  })
})
