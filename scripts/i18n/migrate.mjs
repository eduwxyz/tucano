// Moves inline translations, L('Português', 'English'), into the catalogs in locales/:
// each pair gets an id (locales/en.json and locales/pt.json) and the call becomes L('id') or
// L('id', { values }). Interpolations become named values, and the ternaries that picked a
// word's plural (`skill${n > 1 ? 's' : ''}`) become ICU plurals, so a third language can
// write its own. Run it on a branch that still has L(pt, en) calls (after a rebase, say):
//
//   npm run i18n:migrate            every file under src/
//   npm run i18n:migrate -- a.tsx   only these files
//
// A call it can't turn into a message (a variable passed straight through, say) is left
// as it is and listed: move that one by hand. Running it twice changes nothing.

import { parse } from '@babel/parser'
import MagicString from 'magic-string'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const LOCALES = path.join(ROOT, 'locales')
const SOURCE = 'en'
const SECOND = 'pt'

const readCatalog = (code) => {
  const file = path.join(LOCALES, `${code}.json`)
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
}
export const writeCatalog = (code, catalog) => {
  const sorted = Object.fromEntries(Object.keys(catalog).sort().map((k) => [k, catalog[k]]))
  fs.mkdirSync(LOCALES, { recursive: true })
  fs.writeFileSync(path.join(LOCALES, `${code}.json`), JSON.stringify(sorted, null, 2) + '\n')
}

// ---- Where a message lives: its group is the file it's written in ----------------------

const camel = (s) => s.replace(/[-_.\s]+(.)?/g, (_, c) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toLowerCase())

export const groupOf = (file) => {
  const rel = path.relative(path.join(ROOT, 'src'), file).replace(/\\/g, '/').replace(/\.(tsx?|mjs)$/, '')
  let parts = rel.split('/')
  if (parts[0] === 'renderer') parts = ['ui', ...parts.slice(2).filter((p) => p !== 'components')]
  return parts.map(camel).join('.')
}

// ---- ICU text -----------------------------------------------------------------------------

// A message is a list of tokens: { lit }, { arg }, or { arg, kind, branches }.
const escapeLit = (s, inPlural, last) => {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '{' || c === '}' || (c === '#' && inPlural)) out += `'${c}'`
    else if (c === "'") {
      const next = s[i + 1]
      // Doubled wherever the next character could open a quote; '' is always one apostrophe.
      out += next === undefined ? (last ? "'" : "''") : /[{}#|']/.test(next) ? "''" : "'"
    } else out += c
  }
  return out
}

const merge = (tokens) => {
  const out = []
  for (const t of tokens) {
    if (t.lit !== undefined && out.length && out[out.length - 1].lit !== undefined) out[out.length - 1] = { lit: out[out.length - 1].lit + t.lit }
    else if (t.lit !== '') out.push(t)
  }
  return out
}

const serialize = (tokens, inPlural = false, top = true) => {
  tokens = merge(tokens)
  return tokens
    .map((t, i) => {
      if (t.lit !== undefined) return escapeLit(t.lit, inPlural, top && i === tokens.length - 1)
      if (t.pound) return '#'
      if (!t.kind) return `{${t.arg}}`
      const keys = Object.keys(t.branches)
      return `{${t.arg}, ${t.kind}, ${keys.map((k) => `${k} {${serialize(t.branches[k], t.kind === 'plural' || inPlural, false)}}`).join(' ')}}`
    })
    .join('')
}

// What a message says with its values left out, for its id.
const gist = (tokens) => tokens.map((t) => (t.lit !== undefined ? t.lit : t.pound ? ' n ' : t.kind ? gist(t.branches.other ?? []) : ` ${t.arg} `)).join('')

const STOP = new Set(['a', 'an', 'the'])
export const slugOf = (text) => {
  const words = (text.replace(/['’]/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[A-Za-z0-9]+/g) ?? []).filter((w, i) => i > 0 || !STOP.has(w.toLowerCase()))
  let slug = ''
  for (const w of words) {
    const next = slug ? slug + w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()
    if (slug && next.length > 40) break
    slug = next
    if (slug.length >= 24 && words.length > 4) break
  }
  if (!slug) slug = 'text'
  return /^[0-9]/.test(slug) ? `n${slug}` : slug
}

// ---- From the TypeScript to a message -----------------------------------------------------

class Unsupported extends Error {}

const isCallTo = (n, name) => n?.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === name
const isOldCall = (n) => isCallTo(n, 'L') && n.arguments.length === 2 && n.arguments[1].type !== 'ObjectExpression'
const unwrap = (n) => (n && (n.type === 'TSNonNullExpression' || n.type === 'TSAsExpression' || n.type === 'ParenthesizedExpression') ? unwrap(n.expression) : n)
const isJoin = (n) =>
  n?.type === 'CallExpression' &&
  n.callee.type === 'MemberExpression' &&
  !n.callee.computed &&
  n.callee.property.name === 'join' &&
  n.callee.object.type === 'ArrayExpression' &&
  n.arguments.length <= 1 &&
  (n.arguments.length === 0 || n.arguments[0].type === 'StringLiteral') &&
  n.callee.object.elements.every((e) => e && e.type !== 'SpreadElement')

// plural(n, 'ação', 'ações') and n(count, 'memória', 'memórias'): "3 ações".
const isPluralHelper = (n) =>
  n?.type === 'CallExpression' && n.callee.type === 'Identifier' && (n.callee.name === 'plural' || n.callee.name === 'n') && n.arguments.length === 3 && n.arguments[1].type === 'StringLiteral' && n.arguments[2].type === 'StringLiteral'
// name ?? 'um agente': the value, or a word of the message's own.
const isFallback = (n) => n?.type === 'LogicalExpression' && (n.operator === '??' || n.operator === '||') && !isText(n.left) && isText(n.right) && !(unwrap(n.right).type === 'StringLiteral' && !unwrap(n.right).value)

const isText = (raw) => {
  const n = unwrap(raw)
  if (!n) return false
  if (n.type === 'StringLiteral' || n.type === 'TemplateLiteral') return true
  if (n.type === 'BinaryExpression' && n.operator === '+') return isText(n.left) || isText(n.right)
  if (isJoin(n) || isPluralHelper(n) || isFallback(n)) return true
  // to ? first(to.name) : 'Quem é dono': one side is words of the message's own.
  if (n.type === 'ConditionalExpression') return isText(n.consequent) || isText(n.alternate)
  return false
}

const COMPARE = new Set(['===', '!==', '==', '!=', '<', '>', '<=', '>='])
// Expressions that read the same with an operator next to them.
const SIMPLE = new Set(['Identifier', 'MemberExpression', 'OptionalMemberExpression', 'CallExpression', 'OptionalCallExpression', 'StringLiteral', 'NumericLiteral', 'BooleanLiteral', 'TemplateLiteral', 'ThisExpression', 'TSNonNullExpression'])

// n > 1 ? many : one, n === 1 ? one : many…: the subject and which side is "one".
const pluralOf = (test) => {
  const t = unwrap(test)
  if (t?.type !== 'BinaryExpression' || !COMPARE.has(t.operator)) return null
  const num = (x) => (unwrap(x)?.type === 'NumericLiteral' ? unwrap(x).value : null)
  let subject = t.left
  let op = t.operator
  let k = num(t.right)
  if (k === null) {
    k = num(t.left)
    subject = t.right
    op = { '<': '>', '>': '<', '<=': '>=', '>=': '<=' }[op] ?? op
  }
  if (k === null || num(subject) !== null) return null
  // n === 1 is exactly one (=1); n > 1 puts 0 with 1, which is Portuguese's "one" and, in
  // English, a plural the old code got wrong ("0 skill").
  const exact = (op === '===' || op === '==' || op === '!==' || op === '!=') && k === 1
  const many = (op === '>' && k === 1) || (op === '>=' && k === 2) || ((op === '!==' || op === '!=') && k === 1)
  const one = ((op === '===' || op === '==') && k === 1) || (op === '<' && k === 2) || (op === '<=' && k === 1)
  if (!many && !one) return null
  return { subject, consequent: many ? 'other' : 'one', key: exact ? '=1' : 'one' }
}

const isBooleanish = (raw) => {
  const n = unwrap(raw)
  if (n.type === 'BooleanLiteral') return true
  if (n.type === 'UnaryExpression' && n.operator === '!') return true
  if (n.type === 'BinaryExpression' && (COMPARE.has(n.operator) || n.operator === 'in' || n.operator === 'instanceof')) return true
  if (n.type === 'LogicalExpression' && n.operator !== '??') return isBooleanish(n.left) && isBooleanish(n.right)
  return false
}

const WRAPPERS = new Set(['join', 'toLocaleString', 'toString', 'toFixed', 'trim', 'toLowerCase', 'toUpperCase', 'padStart', 'padEnd', 'slice', 'replace', 'replaceAll', 'map', 'filter'])
const nameFor = (raw) => {
  const n = unwrap(raw)
  switch (n?.type) {
    case 'Identifier':
      return n.name
    case 'MemberExpression':
    case 'OptionalMemberExpression':
      if (n.computed) return unwrap(n.property).type === 'StringLiteral' && /^[A-Za-z_]\w*$/.test(unwrap(n.property).value) ? unwrap(n.property).value : nameFor(n.object)
      if (n.property.name === 'length') return `${nameFor(n.object)}Count`
      return n.property.name
    case 'CallExpression':
    case 'OptionalCallExpression': {
      const c = unwrap(n.callee)
      if ((c.type === 'MemberExpression' || c.type === 'OptionalMemberExpression') && !c.computed && WRAPPERS.has(c.property.name)) return nameFor(c.object)
      if (c.type === 'Identifier' && (c.name === 'String' || c.name === 'Number') && n.arguments[0]) return nameFor(n.arguments[0])
      if (c.type === 'MemberExpression' && !c.computed) return c.property.name
      if (c.type === 'Identifier') return c.name
      return 'value'
    }
    case 'LogicalExpression':
      return nameFor(n.left)
    case 'ConditionalExpression':
      return nameFor(n.consequent)
    case 'UnaryExpression':
      return n.operator === '!' ? `not${cap(nameFor(n.argument))}` : nameFor(n.argument)
    case 'BinaryExpression':
      return nameFor(n.left)
    case 'AwaitExpression':
      return nameFor(n.argument)
    default:
      return 'value'
  }
}
const cap = (s) => s[0].toUpperCase() + s.slice(1)
const clean = (s) => {
  const c = /^[A-Z0-9_]+$/.test(s) ? camel(s.toLowerCase()) : camel(s.replace(/[^A-Za-z0-9_]/g, '_'))
  return /^[A-Za-z_]/.test(c) ? c : `v${c}`
}

// Conditions as lists of terms that all hold, any list enough: [a, b] and [a, !b] are [a];
// a list that starts with a shorter one adds nothing to it.
const simplify = (lists) => {
  let out = lists.map((l) => [...l])
  for (let changed = true; changed; ) {
    changed = false
    out = out.filter((l, i) => !out.some((o, j) => j !== i && o.length < l.length && o.every((t, k) => t === l[k])))
    out = out.filter((l, i) => out.findIndex((o) => o.join('\0') === l.join('\0')) === i)
    for (let i = 0; i < out.length && !changed; i++)
      for (let j = i + 1; j < out.length && !changed; j++) {
        const a = out[i]
        const b = out[j]
        if (a.length !== b.length || !a.length || !a.slice(0, -1).every((t, k) => t === b[k])) continue
        const x = a.at(-1)
        const y = b.at(-1)
        if (x === `!${y}` || y === `!${x}`) {
          out[i] = a.slice(0, -1)
          out.splice(j, 1)
          changed = true
        }
      }
  }
  return out
}

// Converts one call; `render` gives a node's source with any L() calls inside it converted too.
const makeConverter = ({ src, group, ids, render }) => {
  const convertPair = (ptNode, enNode) => {
    // name -> { src, loose, under }: under lists the conditions each use sits behind, since a
    // value written inside `a ? … : …` was only computed when its branch was taken (and may
    // not be safe to compute otherwise: r.why.slice() when r.why is missing).
    const values = new Map()
    const byKey = new Map() // kind + source -> name
    const nameOf = (key, wanted, valueSrc, node, guards) => {
      let name = byKey.get(key)
      if (!name) {
        name = clean(wanted)
        for (let i = 2; values.has(name); i++) name = `${clean(wanted)}${i}`
        values.set(name, { src: valueSrc, loose: SIMPLE.has(unwrap(node)?.type), safe: unwrap(node)?.type === 'Identifier', under: [] })
        byKey.set(key, name)
      }
      values.get(name).under.push(guards)
      return name
    }
    const norm = (n) => src.slice(n.start, n.end).replace(/\s+/g, ' ')
    const tight = (n, text = render(n)) => (SIMPLE.has(unwrap(n).type) ? text : `(${text})`)
    const value = (n, g) => ({ arg: nameOf(`v:${norm(n)}`, nameFor(n), render(n), n, g) })
    const side = (n, g) => (isText(n) ? pieces(n, g) : [value(n, g)])
    const pieces = (raw, g) => {
      const n = unwrap(raw)
      if (n.type === 'StringLiteral') return [{ lit: n.value }]
      if (n.type === 'TemplateLiteral') {
        const out = []
        n.quasis.forEach((q, i) => {
          if (q.value.cooked === null || q.value.cooked === undefined) throw new Unsupported('bad escape')
          out.push({ lit: q.value.cooked })
          if (i < n.expressions.length) out.push(...(isText(n.expressions[i]) ? pieces(n.expressions[i], g) : [value(n.expressions[i], g)]))
        })
        return out
      }
      if (n.type === 'BinaryExpression' && n.operator === '+' && isText(n)) return [...(isText(n.left) ? pieces(n.left, g) : [value(n.left, g)]), ...(isText(n.right) ? pieces(n.right, g) : [value(n.right, g)])]
      if (isPluralHelper(n)) {
        const [count, one, many] = n.arguments
        const name = nameOf(`v:${norm(count)}`, nameFor(count), render(count), count, g)
        return [{ arg: name, kind: 'plural', branches: { '=1': [{ pound: true }, { lit: ` ${one.value}` }], other: [{ pound: true }, { lit: ` ${many.value}` }] } }]
      }
      if (isFallback(n)) {
        const name = nameOf(`v:${norm(n.left)}`, nameFor(n.left), render(n.left), n.left, g)
        const left = tight(n.left)
        const present = n.operator === '??' ? `${left} != null` : `!!${left}`
        const has = nameOf(`h:${norm(n.left)}:${n.operator}`, `has${cap(clean(nameFor(n.left)))}`, present, null, g)
        return [{ arg: has, kind: 'select', branches: { true: [{ arg: name }], other: pieces(n.right, [...g, n.operator === '??' ? `${left} == null` : `!${left}`]) } }]
      }
      if (isJoin(n)) {
        const sep = n.arguments[0]?.value ?? ','
        const out = []
        n.callee.object.elements.forEach((e, i) => {
          if (i) out.push({ lit: sep })
          out.push(...(isText(e) ? pieces(e, g) : [value(e, g)]))
        })
        return out
      }
      if (n.type === 'ConditionalExpression' && isText(n)) {
        const test = tight(n.test)
        const yes = [...g, test]
        const no = [...g, `!${test}`]
        const p = pluralOf(n.test)
        if (p) {
          const name = nameOf(`v:${norm(p.subject)}`, nameFor(p.subject), render(p.subject), p.subject, g)
          const one = p.consequent === 'one' ? side(n.consequent, yes) : side(n.alternate, no)
          const other = p.consequent === 'one' ? side(n.alternate, no) : side(n.consequent, yes)
          return [{ arg: name, kind: 'plural', branches: { [p.key]: one, other } }]
        }
        const t = unwrap(n.test)
        // mode === 'chat' ? … : …  selects on the value itself.
        if (t.type === 'BinaryExpression' && (t.operator === '===' || t.operator === '==') && unwrap(t.right).type === 'StringLiteral' && /^[A-Za-z0-9_-]+$/.test(unwrap(t.right).value) && unwrap(t.right).value !== 'other') {
          const name = nameOf(`v:${norm(t.left)}`, nameFor(t.left), render(t.left), t.left, g)
          return [{ arg: name, kind: 'select', branches: { [unwrap(t.right).value]: side(n.consequent, yes), other: side(n.alternate, no) } }]
        }
        const testSrc = render(n.test)
        const name = nameOf(`b:${norm(n.test)}`, isBooleanish(n.test) ? nameFor(n.test) : `has${cap(clean(nameFor(n.test)))}`, isBooleanish(n.test) ? testSrc : `!!${tight(n.test, testSrc)}`, isBooleanish(n.test) ? n.test : null, g)
        return [{ arg: name, kind: 'select', branches: { true: side(n.consequent, yes), other: side(n.alternate, no) } }]
      }
      return [value(n, g)]
    }
    if (!isText(ptNode) || !isText(enNode)) throw new Unsupported('an argument is not text')
    const pt = pieces(ptNode, [])
    const en = pieces(enNode, [])
    const messages = { [SECOND]: serialize(pt), [SOURCE]: serialize(en) }
    const id = ids.idFor(group, messages, gist(merge(en)).trim() ? gist(merge(en)) : gist(merge(pt)), { [SECOND]: pt, [SOURCE]: en })
    if (!values.size) return `L('${id}')`
    const entries = [...values].map(([name, v]) => {
      let text = v.src
      const under = simplify(v.under.map((g) => [...new Set(g)]))
      // A variable is safe to read anywhere; anything else is read only where it was.
      if (!v.safe && !under.some((g) => g.length === 0) && !(under.length === 1 && under[0].join(' && ') === text)) {
        const when = [...new Set(under.map((g) => g.join(' && ')))]
        const cond = when.length === 1 ? when[0] : when.map((w) => (w.includes(' && ') ? `(${w})` : w)).join(' || ')
        text = `${cond} ? ${v.loose ? text : `(${text})`} : undefined`
      }
      return name === text ? name : `${name}: ${text}`
    })
    return `L('${id}', { ${entries.join(', ')} })`
  }

  return (call, parent) => {
    const [a, b] = call.arguments.map(unwrap)
    // copied ? L('Copiado', …) : … reads better as two messages than as one select.
    if (a.type === 'ConditionalExpression' && b.type === 'ConditionalExpression' && src.slice(a.test.start, a.test.end) === src.slice(b.test.start, b.test.end) && [a.consequent, a.alternate, b.consequent, b.alternate].every(isText) && !pluralOf(a.test)) {
      const inner = `${render(a.test)} ? ${convertPair(a.consequent, b.consequent)} : ${convertPair(a.alternate, b.alternate)}`
      return parent?.type === 'JSXExpressionContainer' ? inner : `(${inner})`
    }
    return convertPair(a, b)
  }
}

// ---- Ids ------------------------------------------------------------------------------------

export const makeIds = (catalogs) => {
  const known = new Map() // group + messages -> id
  const taken = new Set(Object.keys(catalogs[SOURCE]))
  for (const id of taken) known.set(`${id.slice(0, id.lastIndexOf('.'))}\0${catalogs[SECOND][id]}\0${catalogs[SOURCE][id]}`, id)
  return {
    idFor(group, messages, gist) {
      const key = `${group}\0${messages[SECOND]}\0${messages[SOURCE]}`
      if (known.has(key)) return known.get(key)
      const base = `${group}.${slugOf(gist)}`
      let id = base
      for (let i = 2; taken.has(id); i++) id = `${base}${i}`
      taken.add(id)
      known.set(key, id)
      catalogs[SOURCE][id] = messages[SOURCE]
      catalogs[SECOND][id] = messages[SECOND]
      return id
    }
  }
}

// ---- Files ------------------------------------------------------------------------------------

const PARSE = { sourceType: 'module', plugins: ['typescript', 'jsx'] }

const importsL = (ast) =>
  ast.program.body.some((s) => s.type === 'ImportDeclaration' && /\/lang$|^\.\/lang$/.test(s.source.value) && s.specifiers.some((sp) => sp.type === 'ImportSpecifier' && sp.imported.name === 'L'))

export const migrateSource = (src, file, ids) => {
  const ast = parse(src, { ...PARSE, plugins: file.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'] })
  if (!importsL(ast)) return { code: src, done: 0, left: [] }
  const calls = []
  const walk = (n, parent) => {
    if (!n || typeof n.type !== 'string') return
    if (isOldCall(n)) calls.push({ node: n, parent })
    for (const k of Object.keys(n)) {
      if (k === 'loc' || k === 'extra' || k === 'leadingComments' || k === 'trailingComments' || k === 'innerComments') continue
      const v = n[k]
      if (Array.isArray(v)) v.forEach((c) => walk(c, n))
      else if (v && typeof v === 'object' && typeof v.type === 'string') walk(v, n)
    }
  }
  walk(ast.program, null)
  const left = []
  const cache = new Map()
  const group = groupOf(file)
  // A node's source with the calls inside it converted (a call nested in another's value).
  const render = (node) => {
    const inner = calls.filter((c) => c.node.start >= node.start && c.node.end <= node.end && c.node !== node)
    const outer = inner.filter((c) => !inner.some((o) => o !== c && o.node.start <= c.node.start && o.node.end >= c.node.end))
    let out = ''
    let at = node.start
    for (const c of outer.sort((x, y) => x.node.start - y.node.start)) {
      out += src.slice(at, c.node.start) + replacement(c)
      at = c.node.end
    }
    return out + src.slice(at, node.end)
  }
  const convert = makeConverter({ src, group, ids, render })
  const replacement = (c) => {
    if (cache.has(c.node)) return cache.get(c.node)
    let r
    try {
      r = convert(c.node, c.parent)
    } catch (e) {
      if (!(e instanceof Unsupported)) throw e
      r = render(c.node)
      if (!left.some((l) => l.start === c.node.start)) left.push({ start: c.node.start, line: c.node.loc.start.line, why: e.message })
    }
    cache.set(c.node, r)
    return r
  }
  const s = new MagicString(src)
  const top = calls.filter((c) => !calls.some((o) => o !== c && o.node.start <= c.node.start && o.node.end >= c.node.end))
  let done = 0
  for (const c of top) {
    const r = replacement(c)
    if (r !== src.slice(c.node.start, c.node.end)) {
      s.overwrite(c.node.start, c.node.end, r)
      done++
    }
  }
  return { code: s.toString(), done, left: left.map(({ line, why }) => ({ line, why })) }
}

const sourceFiles = (dir) => {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...sourceFiles(p))
    else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

const main = () => {
  const args = process.argv.slice(2)
  const files = args.length ? args.map((f) => path.resolve(f)) : sourceFiles(path.join(ROOT, 'src'))
  const catalogs = { [SOURCE]: readCatalog(SOURCE), [SECOND]: readCatalog(SECOND) }
  const ids = makeIds(catalogs)
  let total = 0
  const left = []
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8')
    if (!/\bL\(/.test(src)) continue
    const r = migrateSource(src, file, ids)
    if (r.code !== src) fs.writeFileSync(file, r.code)
    total += r.done
    for (const l of r.left) left.push(`${path.relative(ROOT, file)}:${l.line}  ${l.why}`)
  }
  // Over all of src/, a message nothing names any more goes (from every catalog).
  let pruned = 0
  if (!args.length) {
    const text = sourceFiles(path.join(ROOT, 'src'))
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('\n')
    const others = fs.readdirSync(LOCALES).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((c) => c !== SOURCE && c !== SECOND)
    const extra = Object.fromEntries(others.map((c) => [c, readCatalog(c)]))
    for (const id of Object.keys(catalogs[SOURCE])) {
      if ([`'${id}'`, `"${id}"`, `\`${id}\``].some((q) => text.includes(q))) continue
      for (const c of [catalogs[SOURCE], catalogs[SECOND], ...Object.values(extra)]) delete c[id]
      pruned++
    }
    for (const c of others) writeCatalog(c, extra[c])
  }
  writeCatalog(SOURCE, catalogs[SOURCE])
  writeCatalog(SECOND, catalogs[SECOND])
  console.log(`Moved ${total} call${total === 1 ? '' : 's'} into locales/.${pruned ? ` Removed ${pruned} message${pruned === 1 ? '' : 's'} nothing uses.` : ''}`)
  if (left.length) console.log(`Left as they are, to move by hand:\n  ${left.join('\n  ')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
