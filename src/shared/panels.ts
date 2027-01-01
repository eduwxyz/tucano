// The panels: what the people who make Tucano say or ask inside the app, written on tucano.sh and shown with no
// update (docs/panels.md). This is the format, the same for whoever writes it (the page in src/panels-page), whoever
// serves it (site/paineis.js) and whoever shows it (core/panels.ts, renderer/src/components/Panels.tsx).
// Nothing here is code that runs: a panel is words, a drawing the app already has, and questions of the kinds below.
// No imports: the site's worker reads this file as it is.

export const PANEL_LANGS = ['pt', 'en'] as const
export type PanelLang = (typeof PANEL_LANGS)[number]
export type Words = Partial<Record<PanelLang, string>>

export const PANEL_SCENES = ['own', 'mata', 'praia', 'ipe', 'sertao', 'serra', 'cidade', 'olinda'] as const // own: the look the person uses
export const PANEL_FACES = ['tuca', 'cloud', 'star', 'rocket', 'controller', 'chat', 'lightbulb', 'magnifier', 'mug', 'sprout', 'camera', 'ghost', 'cat', 'bunny', 'shield', 'book'] as const
export const PANEL_PLACES = ['corner', 'center'] as const
export const PANEL_SCREENS = ['phone', 'models', 'servers', 'appearance', 'updates', 'connectors', 'routines', 'skills', 'store', 'feedback'] as const
export const PANEL_SURFACES = ['desktop', 'server', 'pro'] as const
export const PANEL_SYSTEMS = ['mac', 'windows', 'linux'] as const
export type PanelScene = (typeof PANEL_SCENES)[number]
export type PanelFace = (typeof PANEL_FACES)[number]
export type PanelScreen = (typeof PANEL_SCREENS)[number]

// ---------- as it is written ----------

export type AskDoc =
  | { kind: 'choice' | 'many'; options: { id: string; label: Words; go?: string }[] }
  | { kind: 'rating'; low?: Words; high?: Words; go?: string }
  | { kind: 'text'; hint?: Words }
  | { kind: 'email' }
  | { kind: 'qr'; url: string }
  | { kind: 'list'; items: Words[] }
  | { kind: 'picture'; data: string } // a small PNG, JPEG or WebP inside it, so the app fetches nothing more

export interface ButtonDoc {
  label: Words
  do: 'next' | 'open' | 'screen' | 'close'
  to?: string // next: a step (unset, the one after); open: an https address; screen: one of PANEL_SCREENS
}

export interface StepDoc {
  id: string
  title: Words
  body?: Words
  ask?: AskDoc
  buttons?: ButtonDoc[]
}

// Who it is for. Everything is decided on the person's computer: nothing of this is asked of them or told to anyone.
export interface WhoDoc {
  os?: (typeof PANEL_SYSTEMS)[number][]
  surface?: (typeof PANEL_SURFACES)[number][]
  min?: string // from this version of the app on
  max?: string // up to this one
  firstBefore?: string // only installs that started before this version
  days?: number // using it for at least so many days
  sent?: number // wrote at least so many messages
  phone?: boolean // has, or doesn't have, a phone connected
  routines?: boolean // has, or doesn't have, a routine on
  failing?: true // its agents' last replies have been ending in errors
  happy?: true // an agent has just finished well
  answered?: { panel: string; choice: string } // said this in another panel
}

export interface PanelDoc {
  id: string
  scene: PanelScene
  face: PanelFace
  color?: string // of the character
  place: (typeof PANEL_PLACES)[number]
  steps: StepDoc[]
  who: WhoDoc
  again?: number // closed without an answer, it comes back after so many days, twice at most
  first?: boolean // goes before the others
}

// ---------- checking one ----------

export const PANEL_ID = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/
const STEP_ID = /^[a-z0-9-]{1,30}$/
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/
const COLOR = /^#[0-9a-fA-F]{6}$/
const PICTURE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/
export const MAX_PICTURE = 400_000 // characters of base64: about 300 KB
export const MAX_PANELS = 20
const MAX_STEPS = 8

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const isIn = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v)

export function httpsUrl(v: unknown): string | undefined {
  if (typeof v !== 'string' || v.length > 500) return undefined
  try {
    const u = new URL(v)
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : undefined
  } catch {
    return undefined
  }
}

// What came, read field by field. Anything it doesn't know is an error, not a gap: an app that is older than a kind of
// question shows none of that panel, instead of half of it.
export function readPanel(raw: unknown): { panel?: PanelDoc; errors: string[] } {
  const errors: string[] = []
  const bad = (what: string): undefined => void errors.push(what)
  const p = record(raw)
  const words = (v: unknown, max: number, where: string, need = true): Words | undefined => {
    const out: Words = {}
    for (const l of PANEL_LANGS) {
      const t = record(v)[l]
      if (typeof t !== 'string' || !t.trim()) continue
      if (t.trim().length > max) bad(`${where}: longer than ${max}`)
      out[l] = t.trim()
    }
    if (need && !Object.keys(out).length) bad(`${where}: empty`)
    return Object.keys(out).length ? out : undefined
  }
  const steps = Array.isArray(p['steps']) ? p['steps'].map(record) : []
  const ids = steps.map((s) => s['id'])
  if (!steps.length || steps.length > MAX_STEPS) bad(`steps: 1 to ${MAX_STEPS}`)
  if (new Set(ids).size !== ids.length) bad('steps: the same id twice')
  const step = (v: unknown, where: string): { go?: string } => {
    if (v === undefined || v === '') return {}
    if (v !== 'end' && !ids.includes(v)) bad(`${where}: no step ${String(v)}`)
    return { go: String(v) }
  }
  const ask = (v: unknown, at: string): AskDoc | undefined => {
    const a = record(v)
    switch (a['kind']) {
      case 'choice':
      case 'many': {
        const options = (Array.isArray(a['options']) ? a['options'].map(record) : []).map((o, i) => {
          if (typeof o['id'] !== 'string' || !STEP_ID.test(o['id'])) bad(`${at}.options.${i}: id`)
          return { id: String(o['id']), label: words(o['label'], 80, `${at}.options.${i}`) ?? {}, ...step(o['go'], `${at}.options.${i}`) }
        })
        if (options.length < 2 || options.length > 6) bad(`${at}.options: 2 to 6`)
        if (new Set(options.map((o) => o.id)).size !== options.length) bad(`${at}.options: the same id twice`)
        return { kind: a['kind'], options }
      }
      case 'rating': {
        const low = words(a['low'], 30, `${at}.low`, false)
        const high = words(a['high'], 30, `${at}.high`, false)
        return { kind: 'rating', ...(low ? { low } : {}), ...(high ? { high } : {}), ...step(a['go'], at) }
      }
      case 'text': {
        const hint = words(a['hint'], 80, `${at}.hint`, false)
        return { kind: 'text', ...(hint ? { hint } : {}) }
      }
      case 'email':
        return { kind: 'email' }
      case 'qr':
        return { kind: 'qr', url: httpsUrl(a['url']) ?? (bad(`${at}.url`), '') }
      case 'list': {
        const items = (Array.isArray(a['items']) ? a['items'] : []).map((t, i) => words(t, 100, `${at}.items.${i}`) ?? {})
        if (!items.length || items.length > 5) bad(`${at}.items: 1 to 5`)
        return { kind: 'list', items }
      }
      case 'picture': {
        const data = a['data']
        if (typeof data !== 'string' || data.length > MAX_PICTURE || !PICTURE.test(data)) return bad(`${at}.data`)
        return { kind: 'picture', data }
      }
      default:
        return bad(`${at}.kind: ${String(a['kind'])}`)
    }
  }
  const button = (v: unknown, at: string): ButtonDoc => {
    const b = record(v)
    const label = words(b['label'], 40, at) ?? {}
    if (b['do'] === 'next') {
      const { go } = step(b['to'], at)
      return { label, do: 'next', ...(go ? { to: go } : {}) }
    }
    if (b['do'] === 'open') return { label, do: 'open', to: httpsUrl(b['to']) ?? (bad(`${at}.to`), '') }
    if (b['do'] === 'screen') return { label, do: 'screen', to: isIn(PANEL_SCREENS, b['to']) ? b['to'] : (bad(`${at}.to`), '') }
    if (b['do'] !== 'close') bad(`${at}.do: ${String(b['do'])}`)
    return { label, do: 'close' }
  }
  const read = steps.map((s, i): StepDoc => {
    const at = `steps.${i}`
    if (typeof s['id'] !== 'string' || !STEP_ID.test(s['id']) || s['id'] === 'end') bad(`${at}.id`)
    const body = words(s['body'], 400, `${at}.body`, false)
    const asked = s['ask'] === undefined ? undefined : ask(s['ask'], `${at}.ask`)
    const buttons = (Array.isArray(s['buttons']) ? s['buttons'] : []).map((b, j) => button(b, `${at}.buttons.${j}`))
    if (buttons.length > 2) bad(`${at}.buttons: 2 at most`)
    return { id: String(s['id']), title: words(s['title'], 90, `${at}.title`) ?? {}, ...(body ? { body } : {}), ...(asked ? { ask: asked } : {}), ...(buttons.length ? { buttons } : {}) }
  })
  if (typeof p['id'] !== 'string' || !PANEL_ID.test(p['id'])) bad('id')
  if (!isIn(PANEL_SCENES, p['scene'])) bad('scene')
  if (!isIn(PANEL_FACES, p['face'])) bad('face')
  if (!isIn(PANEL_PLACES, p['place'])) bad('place')
  if (p['color'] !== undefined && !(typeof p['color'] === 'string' && COLOR.test(p['color']))) bad('color')
  if (p['again'] !== undefined && !(Number.isInteger(p['again']) && Number(p['again']) >= 1 && Number(p['again']) <= 365)) bad('again')
  const panel = {
    id: String(p['id']),
    scene: p['scene'] as PanelScene,
    face: p['face'] as PanelFace,
    ...(p['color'] ? { color: String(p['color']) } : {}),
    place: p['place'] as PanelDoc['place'],
    steps: read,
    who: readWho(p['who'], bad),
    ...(p['again'] ? { again: Number(p['again']) } : {}),
    ...(p['first'] === true ? { first: true } : {})
  }
  if (!langsOf(panel).length) bad('no language has every text')
  return errors.length ? { errors } : { panel, errors }
}

function readWho(v: unknown, bad: (what: string) => void): WhoDoc {
  const w = record(v)
  const out: WhoDoc = {}
  for (const [key, value] of Object.entries(w)) {
    if (value === undefined || value === null) continue
    const list = <T extends string>(of: readonly T[]): T[] => (Array.isArray(value) && value.length && value.every((x) => isIn(of, x)) ? (value as T[]) : (bad(`who.${key}`), []))
    if (key === 'os') out.os = list(PANEL_SYSTEMS)
    else if (key === 'surface') out.surface = list(PANEL_SURFACES)
    else if (key === 'min' || key === 'max' || key === 'firstBefore') {
      if (typeof value === 'string' && VERSION.test(value)) out[key] = value
      else bad(`who.${key}`)
    } else if (key === 'days' || key === 'sent') {
      if (Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 10_000) out[key] = Number(value)
      else bad(`who.${key}`)
    } else if (key === 'phone' || key === 'routines') {
      if (typeof value === 'boolean') out[key] = value
      else bad(`who.${key}`)
    } else if (key === 'failing' || key === 'happy') {
      if (value === true) out[key] = true
    } else if (key === 'answered') {
      const a = record(value)
      if (typeof a['panel'] === 'string' && PANEL_ID.test(a['panel']) && typeof a['choice'] === 'string' && STEP_ID.test(a['choice'])) out.answered = { panel: a['panel'], choice: a['choice'] }
      else bad('who.answered')
    } else bad(`who.${key}: unknown`)
  }
  return out
}

// ---------- in the person's language ----------

const textsOf = (p: Pick<PanelDoc, 'steps'>): Words[] =>
  p.steps.flatMap((s) => [
    s.title,
    ...(s.body ? [s.body] : []),
    ...(s.buttons ?? []).map((b) => b.label),
    ...(s.ask?.kind === 'choice' || s.ask?.kind === 'many' ? s.ask.options.map((o) => o.label) : []),
    ...(s.ask?.kind === 'list' ? s.ask.items : []),
    ...(s.ask?.kind === 'rating' ? [s.ask.low, s.ask.high].filter((w): w is Words => !!w) : []),
    ...(s.ask?.kind === 'text' && s.ask.hint ? [s.ask.hint] : [])
  ])

// The languages it is whole in. One with a text missing never shows it half translated.
export const langsOf = (p: Pick<PanelDoc, 'steps'>): PanelLang[] => PANEL_LANGS.filter((l) => textsOf(p).every((w) => !!w[l]))

export type AskView =
  | { kind: 'choice' | 'many'; options: { id: string; label: string; go?: string }[] }
  | { kind: 'rating'; low?: string; high?: string; go?: string }
  | { kind: 'text'; hint?: string }
  | { kind: 'email' }
  | { kind: 'qr'; url: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'picture'; data: string }
export interface StepView {
  id: string
  title: string
  body?: string
  ask?: AskView
  buttons?: (Omit<ButtonDoc, 'label'> & { label: string })[]
}
export interface PanelView extends Pick<PanelDoc, 'id' | 'scene' | 'face' | 'color' | 'place'> {
  steps: StepView[]
}

export function panelIn(p: PanelDoc, lang: PanelLang): PanelView {
  const t = (w: Words): string => w[lang] ?? w.pt ?? w.en ?? ''
  const ask = (a: AskDoc): AskView => {
    switch (a.kind) {
      case 'choice':
      case 'many':
        return { kind: a.kind, options: a.options.map((o) => ({ ...o, label: t(o.label) })) }
      case 'rating':
        return { kind: 'rating', ...(a.low ? { low: t(a.low) } : {}), ...(a.high ? { high: t(a.high) } : {}), ...(a.go ? { go: a.go } : {}) }
      case 'text':
        return { kind: 'text', ...(a.hint ? { hint: t(a.hint) } : {}) }
      case 'list':
        return { kind: 'list', items: a.items.map(t) }
      default:
        return a
    }
  }
  return {
    id: p.id,
    scene: p.scene,
    face: p.face,
    ...(p.color ? { color: p.color } : {}),
    place: p.place,
    steps: p.steps.map((s) => ({
      id: s.id,
      title: t(s.title),
      ...(s.body ? { body: t(s.body) } : {}),
      ...(s.ask ? { ask: ask(s.ask) } : {}),
      ...(s.buttons ? { buttons: s.buttons.map((b) => ({ ...b, label: t(b.label) })) } : {})
    }))
  }
}

// ---------- which one, and when ----------

export interface PanelFacts {
  lang: PanelLang
  os: string
  surface: string
  version: string
  firstVersion: string
  days: number
  sent: number
  phone: boolean
  routines: boolean
  failing: boolean
  happy: boolean
}
export interface PanelSeen {
  shows: number
  at: number // when it was last shown
  done?: true // answered, or gone through: not shown again
  said?: string[] // the options picked, for a panel that comes after it (who.answered)
}
export type PanelsSeen = Record<string, PanelSeen>

const HOUR = 3_600_000
const DAY = 24 * HOUR
export const PANEL_EVERY_MS = 20 * HOUR // one a day, at most
const RETURNS = 2

const compare = (a: string, b: string): number => {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

export function fitsPanel(w: WhoDoc, f: Omit<PanelFacts, 'lang'>, seen: PanelsSeen): boolean {
  if (w.os && !w.os.some((o) => o === f.os)) return false
  if (w.surface && !w.surface.some((s) => s === f.surface)) return false
  if (w.min && compare(f.version, w.min) < 0) return false
  if (w.max && compare(f.version, w.max) > 0) return false
  if (w.firstBefore && compare(f.firstVersion, w.firstBefore) >= 0) return false
  if (w.days !== undefined && f.days < w.days) return false
  if (w.sent !== undefined && f.sent < w.sent) return false
  if (w.phone !== undefined && f.phone !== w.phone) return false
  if (w.routines !== undefined && f.routines !== w.routines) return false
  if (w.failing && !f.failing) return false
  if (w.happy && !f.happy) return false
  if (w.answered && !seen[w.answered.panel]?.said?.includes(w.answered.choice)) return false
  return true
}

const mayShow = (p: PanelDoc, seen: PanelSeen | undefined, now: number): boolean => {
  if (!seen) return true
  return !seen.done && p.again !== undefined && seen.shows <= RETURNS && now - seen.at >= p.again * DAY
}

// The ones still to be shown here, before anything about this Tucano is looked up.
export function panelsLeft(panels: readonly PanelDoc[], seen: PanelsSeen, now: number): PanelDoc[] {
  if (Object.values(seen).some((s) => now - s.at < PANEL_EVERY_MS)) return []
  return panels.filter((p) => mayShow(p, seen[p.id], now)).sort((a, b) => Number(!!b.first) - Number(!!a.first))
}

export function duePanel(panels: readonly PanelDoc[], f: PanelFacts, seen: PanelsSeen, now: number): PanelDoc | undefined {
  return panelsLeft(panels, seen, now).find((p) => langsOf(p).includes(f.lang) && fitsPanel(p.who, f, seen))
}
