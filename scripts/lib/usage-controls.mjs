// The name each control of the window has in the code, for the usage data (docs/telemetry.md): what lets a click be
// told without reading what is on the screen, which may hold something of the person's. The build writes it on the
// control (data-ui="Skills.newSkill") and gives the core the list of all of them, so a name that isn't a control of
// this version never leaves. Nobody writes these names: they come from where the control is (its file and component)
// and from what it says in the catalog (the id in locales/, never the text), or else from the call it makes.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseSync } from 'vite'

// The build bundles this file into its own config, elsewhere: there, the repository is where it runs.
const UI = [join(import.meta.dirname, '../../src/renderer/src'), join(process.cwd(), 'src/renderer/src')].find((d) => existsSync(d))
export const VIRTUAL = 'virtual:usage-controls'

// What a person presses or types in.
const TAGS = new Set(['button', 'a', 'input', 'textarea', 'select', 'summary'])
const PRESSED = /^on(Click|MouseDown|PointerDown|DoubleClick|Change|Submit)$/
// Shared pieces drawn by many screens: each takes the name of where it is used (`data-ui`) and puts it on what it draws.
export const NAMED_BY_USE = new Set(['Toggle', 'Select', 'NumberInput', 'AccessPill', 'ModelPicker', 'ModelSelect'])
// Which of its words names a control, best first.
const SAYS = ['aria-label', 'label', 'title', 'placeholder', 'tooltip', 'alt']

const isNode = (n) => !!n && typeof n === 'object' && typeof n.type === 'string'
function* children(node) {
  for (const [k, v] of Object.entries(node)) {
    if (k === 'type' || k === 'start' || k === 'end') continue
    if (Array.isArray(v)) for (const x of v) isNode(x) && (yield x)
    else if (isNode(v)) yield v
  }
}
const tagOf = (el) => (el.openingElement.name.type === 'JSXIdentifier' ? el.openingElement.name.name : '')
const attrsOf = (el) => el.openingElement.attributes.filter((a) => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier')
const attrOf = (el, name) => attrsOf(el).find((a) => a.name.name === name)?.value
const isControl = (el) => {
  const tag = tagOf(el)
  if (NAMED_BY_USE.has(tag)) return true
  if (!/^[a-z]/.test(tag)) return false
  if (tag === 'input' && attrOf(el, 'type')?.value === 'hidden') return false
  return TAGS.has(tag) || attrsOf(el).some((a) => PRESSED.test(a.name.name))
}

// The first message of the catalog said in here, not going into another control: L('ui.skills.newSkill'). What only
// shows now and then ({stopped && L('…')}) is a note on the control, not its name.
function messageIn(node, top = true) {
  if (!isNode(node)) return undefined
  if (!top && node.type === 'JSXElement' && isControl(node)) return undefined
  if (node.type === 'LogicalExpression' && node.operator === '&&') return undefined
  if (node.type === 'ConditionalExpression') {
    const [one, other] = [messageIn(node.consequent, false), messageIn(node.alternate, false)]
    // One of two things it says (Show, Hide), or a word in place of a picture; not a note in place of nothing, nor of a name.
    const drawn = (n) => n.type === 'JSXElement' && /^(Icon$|[a-z])/.test(tagOf(n))
    return one && other ? one : drawn(one ? node.alternate : node.consequent) ? (one ?? other) : undefined
  }
  if (node.type === 'CallExpression' && node.callee.name === 'L' && typeof node.arguments[0]?.value === 'string') return node.arguments[0].value
  for (const c of children(node)) {
    const found = messageIn(c, false)
    if (found) return found
  }
  return undefined
}
// What it calls: onClick={close}, onClick={() => openDm(a.id)}, and with which of its words: patch({ name }) is
// patch_name, call('saveRoutine') is call_saveRoutine. All of it as written in the code, nothing it holds when it runs.
function callIn(node) {
  if (!isNode(node)) return undefined
  if (node.type === 'JSXExpressionContainer') return callIn(node.expression)
  if (node.type === 'Identifier') return node.name
  if (node.type === 'MemberExpression') return node.property.name
  if (node.type === 'CallExpression') {
    const called = callIn(node.callee)
    const first = node.arguments[0]
    const about = first?.type === 'ObjectExpression' ? first.properties.find((p) => p.type === 'Property' && p.key.type === 'Identifier')?.key.name : typeof first?.value === 'string' && /^[A-Za-z]\w{2,30}$/.test(first.value) ? first.value : undefined
    return called && about ? `${called}_${about}` : called
  }
  for (const c of children(node)) {
    // What it does, not what it is given nor what it asks first: dm ? openIt(dm) : makeIt().
    if ((node.type.includes('Function') && node.params.includes(c)) || c === node.test || (node.type === 'LogicalExpression' && c === node.left)) continue
    const found = callIn(c)
    if (found && !NOTHING.has(found)) return found
  }
  return undefined
}
const NOTHING = new Set(['e', 'stopPropagation', 'preventDefault'])
const word = (s) => (s ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)

function nameOf(el) {
  const use = attrOf(el, 'data-use')?.value
  if (typeof use === 'string') return { what: use }
  const inside = el.children.map((c) => messageIn(c, false)).find(Boolean)
  const message = inside ?? SAYS.map((a) => messageIn(attrOf(el, a))).find(Boolean)
  if (message) return { what: message.split('.').at(-1), message }
  const call = attrsOf(el).filter((a) => /^on[A-Z]/.test(a.name.name)).sort((a, b) => Number(PRESSED.test(b.name.name)) - Number(PRESSED.test(a.name.name))).map((a) => callIn(a.value)).find(Boolean)
  if (call) return { what: call }
  const cls = attrOf(el, 'className')
  const text = typeof cls?.value === 'string' ? cls.value : (cls?.expression?.quasis?.[0]?.value.cooked ?? '')
  return { what: text.trim().split(/\s+/)[0] || tagOf(el) }
}

// Every control in a file: its name, the message it says (to show it by its words), and where its tag's name ends.
export function controlsIn(code, file) {
  if (!code.includes('<')) return []
  const { program, errors } = parseSync(file, code, { lang: 'tsx' })
  if (errors?.length) return []
  const where = word(basename(file).replace(/\.tsx$/, ''))
  const found = []
  const times = new Map()
  const walk = (node, component) => {
    let inside = component
    const own = node.type === 'FunctionDeclaration' ? node.id?.name : node.type === 'VariableDeclarator' && node.init ? node.id?.name : undefined
    if (own && /^[A-Z][a-z]/.test(own)) inside = own
    if (node.type === 'JSXElement' && isControl(node)) {
      const { what, message } = nameOf(node)
      const base = [where, ...(inside && inside !== where ? [word(inside)] : []), word(what) || 'control'].join('.')
      const n = (times.get(base) ?? 0) + 1
      times.set(base, n)
      found.push({ id: n === 1 ? base : `${base}~${n}`, ...(message ? { message } : {}), tag: tagOf(node), at: node.openingElement.name.end })
    }
    for (const c of children(node)) walk(c, inside)
  }
  walk(program, undefined)
  return found
}

export const named = (code, controls) => [...controls].sort((a, b) => b.at - a.at).reduce((s, c) => `${s.slice(0, c.at)} data-ui="${c.id}"${s.slice(c.at)}`, code)

export function allControls() {
  return readdirSync(UI, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.tsx'))
    .sort()
    .flatMap((f) => controlsIn(readFileSync(join(UI, f), 'utf8'), f).map((c) => ({ ...c, file: f })))
}

// The window's build: the names on the controls. Each stays on its tag's line, so a stack still points at the right one.
export const nameControls = () => ({
  name: 'tucano-usage-controls',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0].replaceAll('\\', '/')
    if (!file.endsWith('.tsx') || !file.includes('/renderer/src/')) return null
    const controls = controlsIn(code, file)
    return controls.length ? { code: named(code, controls), map: null } : null
  }
})

// The core's build: the list of the names there are.
export const controlList = () => ({
  name: 'tucano-usage-control-list',
  resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
  load: (id) => (id === `\0${VIRTUAL}` ? `export default ${JSON.stringify([...new Set(allControls().map((c) => c.id))])}` : null)
})
