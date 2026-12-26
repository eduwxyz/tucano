// The app's text lives in the catalogs in locales/, one JSON file per language, under ids
// grouped by where they are used: L('ui.pages.save'), or L('core.agentImport.nSkillsBeyond',
// { n, skills }) for a message with values (ICU MessageFormat, see icu.ts). English is the
// source catalog; a language that hasn't translated a message yet shows the English one.
// Each process keeps the current language here (Configurações, or the first step of the
// introduction). See locales/README.md to translate or add a language.
import en from '../../locales/en.json' with { type: 'json' }
import pt from '../../locales/pt.json' with { type: 'json' }
import tr from '../../locales/tr.json' with { type: 'json' }
import zhHans from '../../locales/zh-Hans.json' with { type: 'json' }
import { formatParts, parseMessage, type Part, type Values } from './icu'

// A new language is its catalog and one line here; nothing that calls L() changes.
const CATALOGS: Record<string, Readonly<Record<string, string>>> = { pt, en, tr, 'zh-Hans': zhHans }
export const SOURCE_LANG = 'en'
// Pseudolocalization, for development: the English text with accents, brackets and a third
// more length, to find text that isn't in a catalog and layouts that break when text grows.
export const PSEUDO = 'qps'
// The settings keep the person's choice by code; 'pt' and 'en' are the ones saved so far.
export type Lang = string

// In the order the pickers list them.
export const LANGS: readonly Lang[] = Object.keys(CATALOGS)
export const isLang = (code: unknown): code is Lang => typeof code === 'string' && (code === PSEUDO || Object.hasOwn(CATALOGS, code))

let current: Lang = 'pt'

export const setLang = (code: Lang): void => {
  current = isLang(code) ? code : SOURCE_LANG
}
export const lang = (): Lang => current

// `fn` in another language, then back to the one there was, even when it throws. Synchronous only:
// the language is the whole process's, so nothing else may run while it's swapped (a server's page
// in the visitor's language, a welcome in the language of whoever just joined).
export function inLang<T>(code: Lang, fn: () => T): T {
  const was = current
  setLang(code)
  try {
    return fn()
  } finally {
    current = was
  }
}

const BCP47: Record<string, string> = { pt: 'pt-BR', en: 'en-US', tr: 'tr-TR', [PSEUDO]: 'en-US' }
// A language's BCP 47 tag, for Intl and the page's lang attribute.
export const tagOf = (code: Lang): string => BCP47[code] ?? code
// For dates and numbers.
export const locale = (): string => tagOf(current)

// The language a new install starts in: the system's when there's a catalog for it (pt-PT
// gets pt), Portuguese when the system says nothing, English otherwise.
export const langOf = (systemLocale: string | undefined): Lang => {
  if (!systemLocale) return 'pt'
  const tag = systemLocale.replace(/_/g, '-').toLowerCase()
  if (tag === PSEUDO || tag.startsWith(`${PSEUDO}-`)) return PSEUDO
  // Prefer the explicit script. Mainland China and Singapore normally omit Hans.
  if (/^zh(?:$|-(?:hans|cn|sg)(?:-|$))/.test(tag)) return 'zh-Hans'
  return LANGS.find((l) => l.toLowerCase() === tag) ?? LANGS.find((l) => l.toLowerCase() === tag.split('-')[0]) ?? SOURCE_LANG
}

// A language's name in itself ("Português", "English"), for the pickers.
export const langName = (code: Lang): string => {
  if (code === PSEUDO) return 'Pseudo'
  let name: string | undefined
  try {
    name = new Intl.DisplayNames([BCP47[code] ?? code], { type: 'language' }).of(code)
  } catch {
    name = undefined
  }
  return name ? name[0]!.toLocaleUpperCase(BCP47[code] ?? code) + name.slice(1) : code
}

const ACCENTED: Record<string, string> = { a: 'á', e: 'é', i: 'í', o: 'ö', u: 'ü', c: 'ç', n: 'ñ', y: 'ý', A: 'Å', E: 'É', I: 'Î', O: 'Ø', U: 'Û', C: 'Ç', N: 'Ñ' }
const pseudo = (parts: Part[]): Part[] =>
  parts.map((p) =>
    typeof p === 'string' ? p.replace(/[a-zA-Z]/g, (c) => ACCENTED[c] ?? c) : 'branches' in p ? { ...p, branches: Object.fromEntries(Object.entries(p.branches).map(([k, b]) => [k, pseudo(b)])) } : p
  )
const lengthOf = (parts: Part[]): number => parts.reduce((n, p) => n + (typeof p === 'string' ? p.length : 'branches' in p ? lengthOf(p.branches['other'] ?? []) : 4), 0)

const compiled = new Map<string, Map<string, Part[]>>()
const parsed = (code: Lang, id: string): Part[] | undefined => {
  let cache = compiled.get(code)
  if (!cache) compiled.set(code, (cache = new Map()))
  let parts = cache.get(id)
  if (parts) return parts
  if (code === PSEUDO) {
    const source = parsed(SOURCE_LANG, id)
    if (!source) return undefined
    parts = ['⟦', ...pseudo(source), '·'.repeat(Math.ceil(lengthOf(source) / 3)), '⟧']
  } else {
    const text = CATALOGS[code]?.[id]
    if (text === undefined) return undefined
    try {
      parts = parseMessage(text)
    } catch {
      // The catalog checks (test/i18n.test.ts) keep this from shipping; if it does, the text as written.
      parts = [text]
    }
  }
  cache.set(id, parts)
  return parts
}

// The message `id` in the current language, with its values filled in. A message the
// language doesn't have yet comes in English; an id no catalog has (a bug the checks
// catch) comes back as the id.
export const L = (id: string, values: Values = {}): string => {
  const parts = parsed(current, id) ?? parsed(SOURCE_LANG, id)
  return parts ? formatParts(parts, values, current === PSEUDO ? 'en' : locale()) : id
}

// For the catalog checks.
export const catalogs = (): Readonly<Record<string, Readonly<Record<string, string>>>> => CATALOGS
