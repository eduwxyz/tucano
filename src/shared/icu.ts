// The part of ICU MessageFormat the catalogs in locales/ use: {name} for a value,
// {n, plural, one {…} other {…}} (with # for the number) and {x, select, a {…} other {…}}.
// An apostrophe quotes a brace, a # or another apostrophe ('{', '#', ''); anywhere else it is
// just an apostrophe, so "isn't" needs no escaping. It is the same syntax translation tools
// (Weblate, Crowdin, Lokalise) edit, kept to what the app uses rather than a library.

export type Part = string | { arg: string } | { arg: string; kind: 'plural' | 'select'; branches: Record<string, Part[]> } | { pound: true }
export type Values = Record<string, unknown>

export class MessageSyntaxError extends Error {}

export const parseMessage = (text: string): Part[] => {
  let i = 0
  const fail = (why: string): never => {
    throw new MessageSyntaxError(`${why} at ${i} in: ${text.length > 80 ? `${text.slice(0, 80)}…` : text}`)
  }
  const space = (): void => {
    while (i < text.length && /\s/.test(text[i]!)) i++
  }
  const word = (): string => {
    space()
    const start = i
    while (i < text.length && /[^\s{},]/.test(text[i]!)) i++
    if (i === start) fail('Expected a name')
    return text.slice(start, i)
  }
  // inPlural: # is the number; end: stop at the } that closes a branch.
  const parts = (inPlural: boolean, end: boolean): Part[] => {
    const out: Part[] = []
    let lit = ''
    const flush = (): void => {
      if (lit) out.push(lit)
      lit = ''
    }
    while (i < text.length) {
      const c = text[i]!
      if (c === "'") {
        const next = text[i + 1]
        if (next === "'") {
          lit += "'"
          i += 2
        } else if (next === '{' || next === '}' || next === '|' || (next === '#' && inPlural)) {
          // Quoted until the next lone apostrophe ('' inside stays one apostrophe).
          i++
          while (i < text.length) {
            if (text[i] === "'") {
              if (text[i + 1] === "'") {
                lit += "'"
                i += 2
                continue
              }
              i++
              break
            }
            lit += text[i]
            i++
          }
        } else {
          lit += c
          i++
        }
      } else if (c === '{') {
        flush()
        i++
        out.push(argument())
      } else if (c === '}') {
        if (!end) fail('Unmatched }')
        break
      } else if (c === '#' && inPlural) {
        flush()
        out.push({ pound: true })
        i++
      } else {
        lit += c
        i++
      }
    }
    flush()
    return out
  }
  const argument = (): Part => {
    const arg = word()
    space()
    if (text[i] === '}') {
      i++
      return { arg }
    }
    if (text[i] !== ',') fail('Expected , or }')
    i++
    const kind = word()
    if (kind !== 'plural' && kind !== 'select') fail(`Unknown argument type ${kind}`)
    space()
    if (text[i] !== ',') fail('Expected ,')
    i++
    const branches: Record<string, Part[]> = {}
    for (;;) {
      space()
      if (text[i] === '}') {
        i++
        break
      }
      const key = word()
      space()
      if (text[i] !== '{') fail('Expected {')
      i++
      branches[key] = parts(kind === 'plural', true)
      if (text[i] !== '}') fail('Unclosed branch')
      i++
    }
    if (!branches['other']) fail(`${arg} has no "other"`)
    return { arg, kind: kind as 'plural' | 'select', branches }
  }
  const out = parts(false, false)
  if (i < text.length) fail('Unexpected }')
  return out
}

// The values a message names, and how: a plural needs a number.
export const argumentsOf = (parts: Part[], into = new Map<string, 'value' | 'plural' | 'select'>()): Map<string, 'value' | 'plural' | 'select'> => {
  for (const p of parts) {
    if (typeof p === 'string' || 'pound' in p) continue
    if ('kind' in p) {
      into.set(p.arg, p.kind)
      for (const b of Object.values(p.branches)) argumentsOf(b, into)
    } else if (!into.has(p.arg)) into.set(p.arg, 'value')
  }
  return into
}

const rules = new Map<string, Intl.PluralRules>()
const pluralOf = (locale: string, n: number): string => {
  let r = rules.get(locale)
  if (!r) rules.set(locale, (r = new Intl.PluralRules(locale)))
  return r.select(n)
}

export const formatParts = (parts: Part[], values: Values, locale: string, count?: { n: number; text: string }): string => {
  let out = ''
  for (const p of parts) {
    if (typeof p === 'string') out += p
    else if ('pound' in p) out += count?.text ?? ''
    else if (!('kind' in p)) out += String(values[p.arg] ?? '')
    else if (p.kind === 'select') {
      const v = String(values[p.arg] ?? '')
      out += formatParts(p.branches[v] ?? p.branches['other']!, values, locale, count)
    } else {
      const n = Number(values[p.arg] ?? 0)
      const text = String(values[p.arg] ?? 0)
      out += formatParts(p.branches[`=${n}`] ?? p.branches[pluralOf(locale, n)] ?? p.branches['other']!, values, locale, { n, text })
    }
  }
  return out
}
