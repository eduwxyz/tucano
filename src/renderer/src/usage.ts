// How the app is moved around in, for the usage data (docs/telemetry.md): which screen, by which door, for how
// long and whether anything was done there; which windows are closed without being used; what is pressed; and the
// signs that someone doesn't find what they want. Also the path itself:
// each control used, in order, by the name it has in the code (scripts/lib/usage-controls.mjs writes it on the
// control as data-ui). Ids from closed lists (src/shared/usage-actions.ts), never a name someone gave, a text or
// which conversation. Kept here a few seconds, then handed to the core, which checks each one
// and sends it. Nothing is even kept while the data is off.
import type { Door, LostSign, UsageFeature, UsageScreen, UsageWindow } from '../../shared/usage-actions'
import { FEATURES } from '../../shared/usage-actions'
import type { HOWS } from '../../shared/usage-telemetry'
import { call } from './rpc'
import { onboardingControl } from './usage-onboarding'
import { agentById, getState, isLeve, subscribe, type State } from './store'

const SEND_EVERY_MS = 10_000
const PER_MINUTE = 240 // events from one window: past it, the rest of that minute is let go
const DOOR_MS = 1_500 // a press opens a screen within this, or the app went there by itself
const IDLE_MS = 5 * 60_000 // without a press or a key, a screen left open isn't being looked at

type UsageEvent = { name: 'screen_viewed' | 'window_closed' | 'feature_used' | 'change_asked' | 'lost_signal' | 'screen_opened' | 'window_opened' | 'control_used' | 'display_daily'; props: Record<string, string | number | boolean>; at: number }

let kept: UsageEvent[] = []
let minute = { at: 0, n: 0 }
let lastAt = 0
const now = (): number => Date.now()

export function usageOn(s: Pick<State, 'ready' | 'settings'> = getState()): boolean {
  return s.ready && s.settings.telemetryOn === true && s.settings.onboarding?.done !== false
}

function keep(name: UsageEvent['name'], props: UsageEvent['props']): void {
  if (!usageOn()) return
  if (now() - minute.at > 60_000) minute = { at: now(), n: 0 }
  if (++minute.n > PER_MINUTE) return
  // No two at the same time: what one press does (a button, the screen it opens) is told in the order it happened.
  lastAt = Math.max(now(), lastAt + 1)
  kept.push({ name, props, at: lastAt })
}

export function sendUsage(): void {
  if (!kept.length) return
  // How long ago, not when: a phone's or a browser's clock isn't the core's.
  const events = kept.splice(0, 100).map(({ name, props, at }) => ({ name, props, ago: Math.max(0, now() - at) }))
  void call('trackUsage', { events }).catch(() => {})
}

// ---------- where the person is ----------

// The pages of Settings, and the older names a link may still open one by (settings-structure.ts), under the names
// the numbers have had since before it was a window.
const SETTINGS: Record<string, UsageScreen> = {
  geral: 'settings_you',
  voce: 'settings_you',
  conta: 'settings_you',
  aparencia: 'settings_you',
  agentes: 'settings_agents',
  modelos: 'settings_models',
  computador: 'settings_connections',
  celular: 'settings_connections',
  conexoes: 'settings_connections',
  integracoes: 'settings_connections',
  servidores: 'settings_connections',
  harnesses: 'settings_connections',
  avancado: 'settings_connections',
  dados: 'settings_workspace',
  workspace: 'settings_workspace',
  pessoas: 'settings_workspace',
  atividade: 'settings_workspace'
}
const AGENT: Record<string, UsageScreen> = { canais: 'agent_channels', skills: 'agent_channels', conectores: 'agent_tools', autonomia: 'agent_tools', internet: 'agent_tools', computador: 'agent_tools', memoria: 'agent_memory' }

export function screenOf(s: Pick<State, 'view' | 'conversations' | 'agents' | 'tabs'>): UsageScreen | undefined {
  const v = s.view
  if (!v) return undefined
  switch (v.kind) {
    case 'conversation': {
      const c = s.conversations.find((x) => x.id === v.id)
      if (!c) return undefined
      if (c.pair) return 'chat_person'
      if (c.kind === 'channel') return 'chat_channel'
      return agentById(s as State, c.name)?.kind === 'tuca' ? 'chat_tuca' : 'chat_agent'
    }
    case 'tuca':
      return v.making || v.byHand ? 'agent_new' : 'chat_tuca' // the same screen makes an agent
    case 'agent':
      return AGENT[s.tabs['agent'] ?? ''] ?? 'agent_profile'
    case 'new-agent':
      return 'agent_new'
    case 'settings':
      return SETTINGS[s.tabs['settings'] ?? 'geral'] ?? 'settings_you'
    case 'wiki':
      return v.edit ? 'wiki_edit' : v.tab === 'sources' || v.source ? 'wiki_sources' : v.tab === 'pending' ? 'wiki_changes' : v.tab === 'review' ? 'wiki_review' : v.title ? 'wiki_page' : 'wiki_map'
    case 'store':
      return v.item ? 'store_item' : v.tab === 'mine' ? 'store_mine' : 'store'
    case 'app':
      return 'mini_app'
    case 'apps':
      return 'mini_apps'
    case 'home':
      return 'leve_home'
    case 'pedidos':
      return 'leve_requests'
    case 'feito':
      return 'leve_done'
    case 'rotina':
      return 'leve_routine'
    case 'arquivos':
      return 'leve_files'
    case 'decide':
      return 'leve_decide'
    case 'conversas':
      return 'leve_chats'
    case 'time':
      return 'leve_team'
    case 'pessoas':
      return 'leve_people'
    case 'espera':
      return 'leve_waiting'
    case 'pergunta':
      return 'leve_question'
    default:
      return v.kind
  }
}

type Visit = { screen: UsageScreen; from?: UsageScreen; door: Door; seconds: number; used: boolean }
let here: Visit | undefined
let steps: { screen: UsageScreen; at: number; used: boolean }[] = []
let lastPress: { door: Door; at: number } = { door: 'auto', at: 0 }
let lastInput = 0
let mark = 0
let looking = true

// The time since it was last counted, for as long as the window was being looked at.
function count(): void {
  const t = now()
  if (here && looking) here.seconds += Math.max(0, Math.min(t, lastInput + IDLE_MS) - mark) / 1000
  mark = t
}

function leave(): void {
  if (!here) return
  count()
  const { screen, from, door, seconds, used } = here
  keep('screen_viewed', { screen, ...(from ? { from } : {}), door, seconds: Math.round(seconds), used, mode: isLeve(getState()) ? 'leve' : 'completo' })
  steps.push({ screen, at: now(), used })
  steps = steps.filter((x) => now() - x.at < 60_000).slice(-12)
  here = undefined
}

// The store changed (or a tab of Settings): another screen, or the same one still.
export function look(): void {
  const s = getState()
  const screen = usageOn(s) ? screenOf(s) : undefined
  if (screen === here?.screen) return
  const from = here?.screen
  leave()
  if (!screen) return
  const pressed = now() - lastPress.at < DOOR_MS
  here = { screen, ...(from ? { from } : {}), door: pressed ? lastPress.door : 'auto', seconds: 0, used: false }
  keep('screen_opened', { screen, ...(from ? { from } : {}), door: here.door, mode: isLeve(s) ? 'leve' : 'completo' })
  mark = now()
  if (from) lostIn(screen)
}

// ---------- not finding it ----------

const said = new Map<LostSign, number>()
function lost(sign: LostSign, screen = here?.screen): void {
  if (now() - (said.get(sign) ?? 0) < 2 * 60_000) return // the same wandering isn't told at each step
  said.set(sign, now())
  keep('lost_signal', { sign, ...(screen ? { screen } : {}) })
}
// Four screens in twenty seconds without doing anything on any; or the same one for the third time in a minute
// (but a conversation: going between two of them is how they're used).
function lostIn(screen: UsageScreen): void {
  const last = steps.slice(-4)
  if (last.length === 4 && last.every((x) => !x.used && now() - x.at < 20_000)) lost('wandering', screen)
  else if (!screen.startsWith('chat_') && steps.filter((x) => x.screen === screen).length >= 2) lost('back_and_forth', screen)
}

// The search closed: what was typed led somewhere, matched nothing, or was given up on. Never what it was.
export function searchClosed(how: 'picked' | 'nothing' | 'left' | 'empty'): void {
  if (how === 'picked') used('search_pick')
  else if (how === 'nothing') lost('search_nothing')
  else if (how === 'left') lost('search_left')
}

// ---------- what is pressed ----------

export function used(feature: UsageFeature): void {
  keep('feature_used', { feature, ...(here ? { screen: here.screen } : {}) })
}

// A change asked for by pointing at it (a line of code, a spot on a picture), sent: on what, and how many went together.
export function askedForChange(on: 'code' | 'picture', notes: number, files?: number): void {
  keep('change_asked', { on, notes, ...(files === undefined ? {} : { files }) })
}

// A control used: its name in the code, never what it says. A shared one (a switch, a list, a model picker) goes with
// the name of where it is (`of`), so that a hundred switches aren't one. What isn't a control of the app has no name.
let typedIn: Element | null = null
function control(el: Element, how: (typeof HOWS)[number]): void {
  const name = (at: string): string | null | undefined => el.closest(`[${at}]`)?.getAttribute(at)
  const own = name('data-ui')
  const of = name('data-ui-of')
  if (!own && !of) return
  const props = { ...(own ? { control: own } : {}), ...(of ? { of } : {}), how }
  const s = getState()
  // The introduction asks at its end: until then this stays with its steps, and goes or not with them.
  if (s.ready && s.settings.onboarding?.done === false) return onboardingControl(props)
  const window = open.at(-1)
  keep('control_used', { ...props, ...(here ? { screen: here.screen } : {}), ...(window ? { window } : {}) })
}
// Picked from a list the system draws: no press inside it is seen.
export function onChange(e: Pick<Event, 'target'>): void {
  const el = e.target as Element | null
  if (el?.tagName === 'SELECT') control(el, 'choose')
}

const DOOR_OF: [string, Door][] = [
  ['.notices', 'notices'],
  ['.workspace-picker__menu', 'account_menu'],
  ['.search', 'search'],
  ['.toast', 'toast'],
  ['[data-door="back"]', 'back'],
  ['[role="tab"], .tabs', 'tabs'],
  ['.modal', 'window'],
  ['.sidebar, .lv-side', 'sidebar']
]
const doorOf = (el: Element): Door => DOOR_OF.find(([where]) => el.closest(where))?.[1] ?? 'link'
// What answers a press. Anything else pressed again and again was taken for something it isn't.
const ANSWERS = 'button, a, input, textarea, select, label, summary, [role], [tabindex], [contenteditable], [draggable="true"], video, audio, canvas, svg, img'

let pokes: { x: number; y: number; at: number }[] = []
export function onPress(e: Pick<MouseEvent, 'target' | 'clientX' | 'clientY'> & { detail?: number }): void {
  lastInput = now()
  const el = e.target as Element | null
  if (!el?.closest) return
  lastPress = { door: doorOf(el), at: now() }
  typedIn = null
  control(el, el.closest('[role="option"], [role="radio"]') ? 'choose' : e.detail === 0 ? 'keyboard' : 'press')
  const feature = el.closest('[data-use]')?.getAttribute('data-use')
  if (feature && (FEATURES as readonly string[]).includes(feature)) used(feature as UsageFeature)
  const answers = !!el.closest(ANSWERS)
  if (answers && el.closest(IN_PANEL) && !el.closest(PANEL_HEAD)) panelUsed = true
  if (here && answers && !['sidebar', 'account_menu', 'notices', 'search', 'back'].includes(lastPress.door)) here.used = true
  if (answers || window.getSelection?.()?.isCollapsed === false) return void (pokes = [])
  pokes = [...pokes.filter((p) => now() - p.at < 1_500 && Math.hypot(p.x - e.clientX, p.y - e.clientY) < 24), { x: e.clientX, y: e.clientY, at: now() }]
  if (pokes.length < 4) return
  pokes = []
  lost('dead_clicks')
}

export function onKey(e: Pick<KeyboardEvent, 'target' | 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>): void {
  lastInput = now()
  const el = e.target as Element | null
  const typing = !!el?.closest?.('input, textarea, [contenteditable]')
  if (el && typing && here && !el.closest('.search') && !e.metaKey && !e.ctrlKey) here.used = true
  // The first key in a field, once each time it's gone into: that it was filled, never with what.
  if (el && typing && el !== typedIn && !e.metaKey && !e.ctrlKey && (e.key.length === 1 || e.key === 'Backspace')) {
    typedIn = el
    control(el, 'type')
  }
  const back = (e.metaKey && e.key === '[') || (e.altKey && e.key === 'ArrowLeft')
  if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Enter') lastPress = { door: back ? 'back' : el?.closest?.('.search') ? 'search' : 'keyboard', at: now() }
}

// ---------- windows over the app ----------

// A window opened: what it hands back is told whether anything in it was used when it closes. A card of the app's own
// (an offer, a request) is one too: its name in WINDOWS, this when it shows, the other when it goes. That is shown,
// used and closed, and what was pressed in it in between.
const open: UsageWindow[] = []
export function openedWindow(name: UsageWindow): (used: boolean) => void {
  const at = now()
  keep('window_opened', { window: name, ...(here ? { screen: here.screen } : {}) })
  open.push(name)
  return (was) => {
    if (open.includes(name)) open.splice(open.lastIndexOf(name), 1)
    // Mounted and gone at once is a window drawn twice, not one anybody saw.
    if (now() - at > 150) keep('window_closed', { window: name, ...(here ? { screen: here.screen } : {}), seconds: Math.round((now() - at) / 1000), used: was })
  }
}

// The screen the app is on, once a day: its size, and the graphics card the browser names.
const DISPLAY_DAY = 'tucano.usage.display'
let displayTold = false
function display(): void {
  if (displayTold || !usageOn()) return
  displayTold = true
  setTimeout(() => {
    try {
      const day = new Date().toDateString()
      if (localStorage.getItem(DISPLAY_DAY) === day) return
      localStorage.setItem(DISPLAY_DAY, day)
    } catch {} // no storage: the core tells it once a day anyway
    keep('display_daily', { width: screen.width, height: screen.height, scale: Math.round(devicePixelRatio * 100), touch: navigator.maxTouchPoints > 0, card: graphicsCard() })
  }, 5_000)
}
function graphicsCard(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const named = gl?.getExtension('WEBGL_debug_renderer_info')
    const card = gl && named ? String(gl.getParameter(named.UNMASKED_RENDERER_WEBGL)) : ''
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return card
  } catch {
    return ''
  }
}

// What opens beside the conversation. A piece of work says by itself which button opened it (WorkCard.tsx); it and a
// picture are also windows: how long they stay open, and whether anything in them was used.
const PANELS: Record<string, { feature?: UsageFeature; window?: UsageWindow }> = {
  thread: { feature: 'thread_open' },
  artifact: { feature: 'file_open' },
  service: { feature: 'service_open' },
  browser: { feature: 'browser_open' },
  work: { window: 'work' },
  picture: { feature: 'picture_open', window: 'picture' }
}
const IN_PANEL = '.side-panel--work'
const PANEL_HEAD = '.work-panel__head' // its close button and its way back
let panelUsed = false

// From here on, for as long as the window is open. Returns what stops it.
export function startUsage(): () => void {
  let panel = getState().panel
  let panelClosed: ((used: boolean) => void) | undefined
  const closePanel = (): void => {
    panelClosed?.(panelUsed)
    panelClosed = undefined
  }
  const changed = (): void => {
    const s = getState()
    if (s.panel !== panel) {
      const was = panel
      panel = s.panel
      if (panel?.kind !== was?.kind) {
        closePanel()
        const opened = panel && PANELS[panel.kind]
        if (opened?.feature) used(opened.feature)
        panelUsed = false
        if (opened?.window && usageOn()) panelClosed = openedWindow(opened.window)
      }
    }
    look()
    display()
  }
  const focus = (on: boolean) => (): void => {
    count()
    looking = on
    if (on) lastInput = now()
    else sendUsage()
  }
  const [came, went] = [focus(true), focus(false)]
  const gone = (): void => (closePanel(), leave(), sendUsage())
  const off = subscribe(changed)
  const timer = setInterval(sendUsage, SEND_EVERY_MS)
  lastInput = mark = now()
  window.addEventListener('click', onPress, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('change', onChange, true)
  window.addEventListener('focus', came)
  window.addEventListener('blur', went)
  window.addEventListener('pagehide', gone)
  look()
  display()
  return () => {
    off()
    clearInterval(timer)
    window.removeEventListener('click', onPress, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('change', onChange, true)
    window.removeEventListener('focus', came)
    window.removeEventListener('blur', went)
    window.removeEventListener('pagehide', gone)
  }
}

// For the tests: what is kept, and starting over.
export const keptUsage = (): readonly UsageEvent[] => kept
export function resetUsage(): void {
  kept = []
  lastAt = 0
  here = undefined
  steps = []
  pokes = []
  said.clear()
  minute = { at: 0, n: 0 }
  panelUsed = false
  typedIn = null
  open.length = 0
  lastPress = { door: 'auto', at: 0 }
  lastInput = mark = now()
  looking = true
}
