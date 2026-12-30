// Usage data (Settings › "Ajudar a melhorar o Tucano"): what each event may carry, checked
// right before it leaves. Every property is from a closed list, a bounded count, a version or a yes/no;
// anything else is dropped, so a name, a text, a path, an id or an error message can't get through even
// by mistake. docs/telemetry.md lists the same, for people.
import { CAPTCHA_VENDORS } from './captcha'
import { LANGS } from './lang'
import { SKINS } from './skins'
import { CATALOG } from './connector-catalog'
import { ENGINE_IDS, modelInfo, MODELS } from './types'
import { cardForUsage, chipForUsage } from './usage-hardware'
import { modelNameForUsage } from './usage-model'
import { DOORS, FEATURES, LOST_SIGNS, SCREENS, USAGE_ACTIONS, USAGE_SETTINGS, WINDOWS } from './usage-actions'

// What the person was told goes, when they said yes; every event says it as its `schema`. 1: numbers, screens and marked buttons. 2: also the path (each
// control pressed, in order, in one visit), the computer and the model's name. A yes to the first is no yes to the
// second: until they're asked again, an install sends only what it said yes to (the rest, fullRules below, is dropped).
export const USAGE_TERMS = 2

// Where the link the onboarding and Settings show goes.
export const USAGE_PRIVACY_URL = 'https://tucano.sh/privacidade#telemetria'

export const SURFACES = ['desktop', 'server', 'pro'] as const
export const OSES = ['mac', 'windows', 'linux'] as const
export const CLIENTS = ['desktop', 'web', 'ios', 'android', 'unknown'] as const
export const MODES = ['leve', 'completo'] as const
export const THEMES = ['system', 'light', 'dark'] as const
export const ACTION_KINDS = ['message', 'approval', 'answer'] as const
export const WHERES = ['dm', 'channel', 'thread', 'whatsapp', 'telegram', 'phone', 'other'] as const
export const ATTACHMENT_KINDS = ['image', 'document', 'spreadsheet', 'zip', 'audio', 'other'] as const
// The introduction's screens (renderer/src/components/Intro.tsx).
export const ONBOARDING_STEPS = ['welcome', 'ai', 'goal', 'agent', 'adjust', 'manual', 'view'] as const
export const ONBOARDING_ACTIONS = ['viewed', 'next', 'back', 'skipped'] as const
export const METHODS = ['subscription', 'api_key', 'oauth', 'none'] as const
export const RESULTS = ['ok', 'failed', 'cancelled'] as const
export const COMPUTERS = ['none', 'linux', 'mac'] as const
export const SOURCES = ['tuca', 'store', 'manual', 'import', 'template'] as const
export const EFFORT_IDS = ['low', 'medium', 'high', 'xhigh', 'none'] as const
export const ORIGINS = ['person', 'routine', 'agent', 'webhook', 'other'] as const
export const END_STATES = ['done', 'error', 'stopped'] as const
// 'event': a routine a connector's new item set off (a poll trigger).
// A site checking for robots, met by an agent's browser, and how it ended (core/browser.ts).
export const BOT_CHECKS = ['challenge', 'blocked', 'captcha'] as const
export const BROWSER_EXITS = ['direct', 'home', 'proxy'] as const // straight out, through the person's computer, through their proxy
export const BOT_CHECK_RESULTS = ['passed', 'ticked', 'solved', 'stuck'] as const
export const TRIGGERS = ['schedule', 'webhook', 'manual', 'event'] as const
// What a person pointed at to ask for a change: a line of code or a spot on a picture.
export const CHANGE_ON = ['code', 'picture'] as const
// How a control was used: pressed, by the keyboard, typed in (once each time it's gone into), or picked from a list.
export const HOWS = ['press', 'keyboard', 'type', 'choose'] as const
export const ARCHS = ['arm64', 'x64'] as const
export const ERROR_AREAS = ['turn', 'action', 'connector', 'engine'] as const
// What kind of error a person was shown, never its text (shared/errors.ts errorKind).
export const ERROR_CODES = [
  'auth',
  'quota',
  'offline',
  'timeout',
  'service_down',
  'busy',
  'missing_command',
  'permission',
  'not_found',
  'disk_full',
  'network',
  'refused',
  'limit',
  'loop',
  'stalled',
  'computer',
  'unexpected'
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]
export type Client = (typeof CLIENTS)[number]
export type Surface = (typeof SURFACES)[number]

type Rule =
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'set'; values: readonly string[] }
  | { kind: 'count'; max: number }
  | { kind: 'bool' }
  | { kind: 'version' }
  | { kind: 'uuid' }
  | { kind: 'control' } // the name of a control in the code, one of those of this version (nameControls)
  | { kind: 'model' } // a model's name, less what isn't from a published one (usage-model.ts)
  | { kind: 'chip' }
  | { kind: 'card' }
  | { kind: 'release' } // a system's version: 26.1, 11
  | { kind: 'slug' } // the name of a panel or of a step in it, as tucano.sh wrote it (shared/panels.ts); the core alone fills it

const oneOf = (values: readonly string[]): Rule => ({ kind: 'enum', values })
const count = (max: number): Rule => ({ kind: 'count', max })
const HOUR_MS = 60 * 60_000
const MS = count(24 * HOUR_MS) // a day, at most: a reply or a run longer than that is not a number worth sending
const SECONDS = count(24 * 60 * 60)
const TOKENS = count(1_000_000_000)

const engines = (): readonly string[] => ENGINE_IDS
const models = (): readonly string[] => [...MODELS.map((m) => m.id), 'custom']

// What every event carries, filled in by the core: never by a caller.
const COMMON: Record<string, Rule> = {
  install_id: { kind: 'uuid' },
  surface: oneOf(SURFACES),
  app_version: { kind: 'version' },
  os: oneOf(OSES),
  schema: count(1_000)
}

// The events and what each may carry. Read once, when first asked (the lists come from other modules).
let events: Record<string, Record<string, Rule>> | undefined
function eventRules(): Record<string, Record<string, Rule>> {
  return (events ??= {
    app_opened: { client: oneOf(CLIENTS), mode: oneOf(MODES), lang: oneOf(LANGS), skin: oneOf(SKINS), theme: oneOf(THEMES) },
    skin_chosen: { skin: oneOf(SKINS) },
    person_action: { kind: oneOf(ACTION_KINDS), where: oneOf(WHERES), attachment_kinds: { kind: 'set', values: ATTACHMENT_KINDS } },
    onboarding_step: { step: oneOf(ONBOARDING_STEPS), action: oneOf(ONBOARDING_ACTIONS), flow: oneOf(MODES) },
    onboarding_completed: { flow: oneOf(MODES), engine: oneOf([...engines(), 'none']) },
    engine_connected: { engine: oneOf(engines()), method: oneOf(METHODS), result: oneOf(RESULTS) },
    agent_created: { engine: oneOf(engines()), model: oneOf(models()), computer: oneOf(COMPUTERS), source: oneOf(SOURCES) },
    turn_completed: {
      engine: oneOf(engines()),
      model: oneOf(models()),
      effort: oneOf(EFFORT_IDS),
      origin: oneOf(ORIGINS),
      status: oneOf(END_STATES),
      duration_ms: MS,
      first_output_ms: MS,
      queue_ms: MS,
      start_ms: MS,
      input_tokens: TOKENS,
      output_tokens: TOKENS,
      cache_read_tokens: TOKENS,
      cache_write_tokens: TOKENS,
      tool_calls: count(100_000),
      compacted: { kind: 'bool' },
      helpers: { kind: 'bool' }
    },
    work_done: {
      status: oneOf(END_STATES),
      duration_ms: MS,
      waited_ms: MS,
      agents: count(1_000),
      subjects: count(1_000),
      stages: count(1_000),
      files: count(100_000),
      lines: count(10_000_000),
      pictures: count(10_000),
      left_running: count(1_000),
      copies: count(1_000)
    },
    change_asked: { on: oneOf(CHANGE_ON), notes: count(1_000), files: count(1_000) },
    bot_check: { kind: oneOf(BOT_CHECKS), vendor: oneOf(CAPTCHA_VENDORS), result: oneOf(BOT_CHECK_RESULTS), window: { kind: 'bool' }, exit: oneOf(BROWSER_EXITS) },
    routine_run: { trigger: oneOf(TRIGGERS), status: oneOf(END_STATES), duration_ms: MS },
    connector_added: { type: oneOf([...CATALOG.map((c) => c.id), 'custom']), result: oneOf(['ok', 'failed']) },
    error_shown: { area: oneOf(ERROR_AREAS), code: oneOf(ERROR_CODES), action: oneOf(USAGE_ACTIONS) },
    inventory_daily: {
      agents: count(100_000),
      channels: count(100_000),
      routines_enabled: count(100_000),
      connectors: count(100_000),
      skills: count(100_000),
      people: count(100_000),
      workspaces: count(1_000),
      mode: oneOf(MODES)
    },
    app_updated: { from_version: { kind: 'version' }, to_version: { kind: 'version' } },
    action_done: { action: oneOf(USAGE_ACTIONS) },
    setting_changed: { setting: oneOf(USAGE_SETTINGS) },
    screen_viewed: { screen: oneOf(SCREENS), from: oneOf(SCREENS), door: oneOf(DOORS), seconds: SECONDS, used: { kind: 'bool' }, mode: oneOf(MODES) },
    window_closed: { window: oneOf(WINDOWS), screen: oneOf(SCREENS), seconds: SECONDS, used: { kind: 'bool' } },
    feature_used: { feature: oneOf(FEATURES), screen: oneOf(SCREENS) },
    lost_signal: { sign: oneOf(LOST_SIGNS), screen: oneOf(SCREENS) },
    unclean_exit: {},
    telemetry_disabled: {}
  })
}

// What came of a panel: which one and on which step, never what was answered.
export const PANEL_DEEDS = ['shown', 'answered', 'button', 'finished', 'closed'] as const

// What goes only with a yes to the second terms: events of their own, and more on the ones above.
const MODEL_NAME: Rule = { kind: 'model' }
let full: Record<string, Record<string, Rule>> | undefined
function fullRules(): Record<string, Record<string, Rule>> {
  return (full ??= {
    session_started: { client: oneOf(CLIENTS), mode: oneOf(MODES), lang: oneOf(LANGS), theme: oneOf(THEMES), skin: oneOf(SKINS) },
    screen_opened: { screen: oneOf(SCREENS), from: oneOf(SCREENS), door: oneOf(DOORS), mode: oneOf(MODES) },
    window_opened: { window: oneOf(WINDOWS), screen: oneOf(SCREENS) },
    control_used: { control: { kind: 'control' }, of: { kind: 'control' }, how: oneOf(HOWS), screen: oneOf(SCREENS), window: oneOf(WINDOWS), step: oneOf(ONBOARDING_STEPS) },
    agent_first_reply: { engine: oneOf(engines()), model: oneOf(models()), model_name: MODEL_NAME, status: oneOf(END_STATES), source: oneOf(SOURCES), since_ms: count(30 * 24 * HOUR_MS) },
    computer_daily: { os_version: { kind: 'release' }, arch: oneOf(ARCHS), chip: { kind: 'chip' }, cores: count(1_024), memory_gb: count(1_024) },
    display_daily: { client: oneOf(CLIENTS), width: count(20_000), height: count(20_000), scale: count(1_000), card: { kind: 'card' }, touch: { kind: 'bool' } },
    panel: { panel: { kind: 'slug' }, step: { kind: 'slug' }, what: oneOf(PANEL_DEEDS) },
    agent_created: { model_name: MODEL_NAME },
    turn_completed: { model_name: MODEL_NAME }
  })
}
const FULL_COMMON: Record<string, Rule> = { session: { kind: 'uuid' } }

// The controls there are, told by the core when it starts (its build lists them): none until then, and so none leaves.
let controls: ReadonlySet<string> = new Set()
export const knowControls = (ids: readonly string[]): void => void (controls = new Set(ids))

export type UsageEventName =
  | 'session_started'
  | 'screen_opened'
  | 'window_opened'
  | 'control_used'
  | 'agent_first_reply'
  | 'computer_daily'
  | 'display_daily'
  | 'panel'
  | 'app_opened'
  | 'skin_chosen'
  | 'person_action'
  | 'onboarding_step'
  | 'onboarding_completed'
  | 'engine_connected'
  | 'agent_created'
  | 'turn_completed'
  | 'work_done'
  | 'change_asked'
  | 'bot_check'
  | 'routine_run'
  | 'connector_added'
  | 'error_shown'
  | 'inventory_daily'
  | 'app_updated'
  | 'action_done'
  | 'setting_changed'
  | 'screen_viewed'
  | 'window_closed'
  | 'feature_used'
  | 'lost_signal'
  | 'unclean_exit'
  | 'telemetry_disabled'

export const isUsageEvent = (name: unknown): name is UsageEventName => typeof name === 'string' && (Object.hasOwn(eventRules(), name) || Object.hasOwn(fullRules(), name))

// The only events a window may hand the core (trackUsage): the rest the core sees for itself.
export const CLIENT_EVENTS: readonly UsageEventName[] = ['onboarding_step', 'onboarding_completed', 'screen_viewed', 'window_closed', 'feature_used', 'change_asked', 'lost_signal', 'screen_opened', 'window_opened', 'control_used', 'display_daily']

export type UsageProps = Record<string, string | number | boolean | string[]>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SLUG = /^[a-z0-9-]{1,40}$/
const RELEASE = /^\d{1,3}(\.\d{1,3})?$/
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/

function clean(rule: Rule, v: unknown): string | number | boolean | string[] | undefined {
  switch (rule.kind) {
    case 'enum':
      return typeof v === 'string' && rule.values.includes(v) ? v : undefined
    case 'set': {
      if (!Array.isArray(v)) return undefined
      return [...new Set(v.filter((x): x is string => typeof x === 'string' && rule.values.includes(x)))].sort()
    }
    case 'count':
      return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= rule.max ? Math.round(v) : undefined
    case 'bool':
      return typeof v === 'boolean' ? v : undefined
    case 'version':
      return typeof v === 'string' && VERSION.test(v) ? v : undefined
    case 'uuid':
      return typeof v === 'string' && UUID.test(v) ? v : undefined
    case 'control':
      return typeof v === 'string' && controls.has(v) ? v : undefined
    case 'model':
      return typeof v === 'string' ? modelNameForUsage(v) : undefined
    case 'chip':
      return typeof v === 'string' ? chipForUsage(v) : undefined
    case 'card':
      return typeof v === 'string' ? cardForUsage(v) : undefined
    case 'slug':
      return typeof v === 'string' && SLUG.test(v) ? v : undefined
    case 'release':
      return typeof v === 'string' && RELEASE.test(v) ? v : undefined
  }
}

// The event as it may leave: an event there is, with only the properties it may carry, each one
// that passes its rule. Anything else (an unknown event, a property it doesn't have, a value out of
// its list) is dropped, never sent. `common`: also the properties every event carries. `terms`: what the person
// said yes to (USAGE_TERMS); under the first, what came with the second is dropped like anything else.
export function cleanUsageEvent(name: unknown, props: unknown, common = false, terms = 1): { name: UsageEventName; properties: UsageProps } | undefined {
  if (!isUsageEvent(name)) return undefined
  const all = terms >= USAGE_TERMS
  const known = Object.hasOwn(eventRules(), name)
  if (!known && !all) return undefined
  const rules = { ...(known ? eventRules()[name] : {}), ...(all ? fullRules()[name] : {}), ...(common ? COMMON : {}), ...(common && all ? FULL_COMMON : {}) }
  const given = props && typeof props === 'object' && !Array.isArray(props) ? (props as Record<string, unknown>) : {}
  const properties: UsageProps = {}
  for (const [key, rule] of Object.entries(rules)) {
    if (!Object.hasOwn(given, key)) continue
    const v = clean(rule, given[key])
    if (v !== undefined) properties[key] = v
  }
  return { name, properties }
}

// A model as it may be named: one of the app's own, or 'custom' (whatever someone typed or a gateway calls it).
export const modelForUsage = (modelId: string | undefined): string => (modelId && MODELS.some((m) => m.id === modelId) ? modelId : 'custom')

// The same model by its name, the part that says which published one it is ("llama-3-*"): only under the second terms.
export const modelNameOf = (modelId: string | undefined): string => modelNameForUsage(modelId && (modelInfo(modelId)?.id ?? modelId))

// A file's kind by its name's ending or its type: never the name itself.
export function attachmentKind(name: string, mime?: string): (typeof ATTACHMENT_KINDS)[number] {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase() ?? ''
  const type = (mime ?? '').toLowerCase()
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'svg', 'bmp'].includes(ext)) return 'image'
  if (type.startsWith('audio/') || ['mp3', 'm4a', 'wav', 'ogg', 'opus', 'aac', 'flac', 'webm'].includes(ext)) return 'audio'
  if (['xlsx', 'xls', 'csv', 'ods', 'tsv', 'numbers'].includes(ext) || /spreadsheet|excel|csv/.test(type)) return 'spreadsheet'
  if (['zip', 'tar', 'gz', 'tgz', '7z', 'rar'].includes(ext) || /zip|compressed|tar/.test(type)) return 'zip'
  if (['pdf', 'doc', 'docx', 'odt', 'txt', 'md', 'rtf', 'ppt', 'pptx', 'key', 'pages', 'json', 'html'].includes(ext) || type.startsWith('text/') || /pdf|document|word|presentation/.test(type)) return 'document'
  return 'other'
}
