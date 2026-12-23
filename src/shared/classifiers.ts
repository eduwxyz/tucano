// A classifier is a model that answers typed questions about a piece of text: one option out of a
// fixed set, a yes or no, a position on a scale. It never writes a sentence, so it answers in a few
// hundred milliseconds and hands back a probability for every option, which is what a decision made
// in code needs. TypeSafe's Jev was the first one Tucano used; the same job is done by OpenAI's
// Luna (Decisions API), Google's Gemini Decision 1, Jev itself through OpenRouter, and a company's
// own gateway that speaks one of those three APIs at an address of its own.
//
// One classifier is chosen per job (src/shared/classifiers.ts `ClassifierJob`): who replies in a
// channel, and what an agent should click in a page.
import { L } from './lang'
import type { Settings } from './types'

export type ClassifierProvider = 'typesafe' | 'openrouter' | 'openai' | 'gemini' | 'custom'

// The API a gateway of the person's own speaks: TypeSafe's (POST …/systemone), OpenAI's Decisions
// (POST …/decisions) or Google's (POST …/decisions). The request and the answer are those providers'.
export type ClassifierFormat = 'typesafe' | 'openai' | 'gemini'
export const CLASSIFIER_FORMATS: readonly ClassifierFormat[] = ['typesafe', 'openai', 'gemini']

// Which HTTP header carries a custom gateway's token. When unset, Google format uses x-goog-api-key
// and the other formats use Authorization: Bearer.
export type ClassifierAuthHeader = 'bearer' | 'x-goog-api-key'
export const CLASSIFIER_AUTH_HEADERS: readonly ClassifierAuthHeader[] = ['bearer', 'x-goog-api-key']

// How a custom gateway retrieves a rotating token instead of using a fixed key saved in the vault:
// a local file (~ expands to the home folder) read on each call, or a command whose stdout prints
// the token.
export type ClassifierKeySource =
  | { kind: 'file'; path: string }
  | { kind: 'command'; command: string }

// Where a classifier is used. A job has at most one classifier, and unassigned means off.
export type ClassifierJob = 'routing' | 'browser'

export interface ClassifierConfig {
  id: string
  name: string
  provider: ClassifierProvider
  model: string
  baseUrl?: string // a gateway of the person's own: where it answers, up to the path the API adds
  format?: ClassifierFormat // a gateway of the person's own: which API it speaks
  authHeader?: ClassifierAuthHeader // a gateway of the person's own: which header carries the token
  keySource?: ClassifierKeySource // a gateway of the person's own: dynamic token source (file or command)
}

export interface ProviderSpec {
  provider: ClassifierProvider
  readonly label: string // the vendor, as the person knows it
  defaultName: string // what a new classifier of this provider is called until the person renames it
  model: string // the model a new classifier of this provider starts with
  models: string[] // the ones worth offering, the default first
  box: boolean // can find a place on a screenshot (only TypeSafe does)
  keyHint: () => string
}

export const PROVIDERS: readonly ProviderSpec[] = [
  {
    provider: 'typesafe',
    label: 'TypeSafe',
    defaultName: 'Jev',
    model: 'jev-latest',
    models: ['jev-latest', 'jev-1.14.0', 'jev-1.13.0'],
    box: true,
    keyHint: () => L('shared.classifiers.keyFromTheTypesafeConsole')
  },
  {
    provider: 'openrouter',
    label: 'OpenRouter',
    defaultName: 'Jev (OpenRouter)',
    model: 'typesafe/jev-1.13',
    models: ['typesafe/jev-1.13'],
    box: false,
    keyHint: () => L('shared.classifiers.openrouterKeyServesJevBilled')
  },
  {
    provider: 'openai',
    label: 'OpenAI',
    defaultName: 'Luna',
    model: 'gpt-6-luna',
    models: ['gpt-6-luna'],
    box: false,
    keyHint: () => L('shared.classifiers.openaiKeyWithTheDecisions')
  },
  {
    provider: 'gemini',
    label: 'Google',
    defaultName: 'Gemini Decision',
    model: 'gemini-decision-1',
    models: ['gemini-decision-1'],
    box: false,
    keyHint: () => L('shared.classifiers.googleAiStudioKeyWithThe')
  },
  {
    provider: 'custom',
    get label() {
      return L('shared.classifiers.yourGateway')
    },
    get defaultName() {
      return L('shared.classifiers.yourGateway')
    },
    model: '', // the gateway's own name for it: the person types it
    models: [],
    box: false, // a screenshot goes only to TypeSafe itself
    keyHint: () => L('shared.classifiers.gatewayKeyIsOptional')
  }
]

export const providerSpec = (p: ClassifierProvider): ProviderSpec => PROVIDERS.find((s) => s.provider === p) ?? PROVIDERS[0]!

// The classifier an install from before this section had: one TypeSafe Jev.
export const JEV_CLASSIFIER: ClassifierConfig = { id: 'jev', name: 'Jev', provider: 'typesafe', model: 'jev-latest' }

const MAX_CLASSIFIERS = 20

// A gateway's address as people paste it: with or without a trailing slash, or with the path of the
// call they copied (…/systemone, …/decisions, …/models). What stays is the base the paths go after;
// undefined when it isn't an http(s) address, or carries a login (the key has its own field).
export function gatewayUrl(raw: string): string | undefined {
  const s = raw.trim().replace(/\/+$/, '').replace(/\/(systemone|decisions|models)$/i, '')
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return undefined
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined
  if (u.username || u.password || u.search || u.hash) return undefined
  return s
}

// The API a classifier's request is written in: TypeSafe's for TypeSafe and OpenRouter's copy of it.
export const formatOf = (c: ClassifierConfig): ClassifierFormat =>
  c.provider === 'custom' ? (c.format ?? 'typesafe') : c.provider === 'openrouter' ? 'typesafe' : c.provider

// The default header for a format: Google's API expects x-goog-api-key, the others Bearer.
export const defaultAuthHeader = (f: ClassifierFormat): ClassifierAuthHeader => (f === 'gemini' ? 'x-goog-api-key' : 'bearer')

// Which header carries a classifier's token. A custom gateway can override its format's default.
export const authHeaderOf = (c: ClassifierConfig): ClassifierAuthHeader =>
  c.provider === 'custom' && c.authHeader ? c.authHeader : defaultAuthHeader(formatOf(c))

export const authHeaderLabel = (h: ClassifierAuthHeader): string => (h === 'bearer' ? 'Authorization: Bearer' : 'x-goog-api-key')

// A gateway of the person's own may need no key (one inside the company's network, say).
export const keyOptional = (c: Pick<ClassifierConfig, 'provider'>): boolean => c.provider === 'custom'

const MAX_KEY_SOURCE_LEN = 500
// An absolute path (POSIX, Windows drive or UNC) or one rooted at the user's home folder (~).
const ABSOLUTE_OR_HOME = /^(~([\\/]|$)|\/|[A-Za-z]:[\\/]|\\\\)/

// Validates a dynamic token source before it is run or saved: a non-empty single-line path or command.
export function cleanKeySource(raw: unknown): ClassifierKeySource {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(L('shared.classifiers.invalidTokenSource'))
  const { kind, path, command } = raw as Record<string, unknown>
  if (kind === 'file') {
    const p = typeof path === 'string' ? path.trim() : ''
    if (!p || p.length > MAX_KEY_SOURCE_LEN || /[\0\r\n]/.test(p) || !ABSOLUTE_OR_HOME.test(p))
      throw new Error(L('shared.classifiers.invalidTokenFilePath'))
    return { kind: 'file', path: p }
  }
  if (kind === 'command') {
    const cmd = typeof command === 'string' ? command.trim() : ''
    if (!cmd || cmd.length > MAX_KEY_SOURCE_LEN || /[\0\r\n]/.test(cmd))
      throw new Error(L('shared.classifiers.invalidTokenCommand'))
    return { kind: 'command', command: cmd }
  }
  throw new Error(L('shared.classifiers.invalidTokenSource'))
}

// Who a classifier's calls go to, as it reads in a sentence: the vendor, or a gateway's own host.
export function vendorName(c: ClassifierConfig): string {
  if (c.provider === 'custom' && c.baseUrl) {
    try {
      return new URL(c.baseUrl).host
    } catch {
      // shown as the provider
    }
  }
  return providerSpec(c.provider).label
}

export const formatLabel = (f: ClassifierFormat): string =>
  f === 'typesafe' ? 'TypeSafe · /systemone' : f === 'openai' ? 'OpenAI · /decisions' : 'Google · /decisions'

// The jobs the Classifier Uses card offers, one selector each.
export const CLASSIFIER_JOBS: readonly ClassifierJob[] = ['routing', 'browser']

export const jobLabel = (job: ClassifierJob): string =>
  job === 'routing' ? L('shared.classifiers.whoRepliesInAChannel') : L('shared.classifiers.whatAnAgentClicksInAPage')

export const jobAbout = (job: ClassifierJob): string =>
  job === 'routing'
    ? L('shared.classifiers.readsTheConversationAndPicks')
    : L('shared.classifiers.findsTheElementTheAgentAsked')

type ClassifierSettings = Pick<Settings, 'classifiers' | 'classifierJobs' | 'jevKey' | 'routerModel' | 'browserJev'>

// What is configured. An install from before the section has no list: it had one Jev, if it was
// ever switched on anywhere, and that is what it keeps.
export function classifierList(s: ClassifierSettings): ClassifierConfig[] {
  if (s.classifiers) return s.classifiers
  const used = !!s.jevKey || s.routerModel === 'jev' || !!s.browserJev
  return used ? [{ ...JEV_CLASSIFIER }] : []
}

// Which classifier serves each job. The old switches become job assignments once, on the way in —
// and only to a classifier that is in the list, so a row deleted from it never leaves a job pointing
// at nothing.
export function classifierJobsOf(s: ClassifierSettings): Partial<Record<ClassifierJob, string>> {
  if (s.classifierJobs) return s.classifierJobs
  const known = classifierList(s).some((c) => c.id === JEV_CLASSIFIER.id)
  const jobs: Partial<Record<ClassifierJob, string>> = {}
  if (known && s.routerModel === 'jev') jobs.routing = JEV_CLASSIFIER.id
  if (known && s.browserJev) jobs.browser = JEV_CLASSIFIER.id
  return jobs
}

// The classifier a job runs on, or undefined when the job is off.
export function classifierFor(s: ClassifierSettings, job: ClassifierJob): ClassifierConfig | undefined {
  const id = classifierJobsOf(s)[job]
  return id ? classifierList(s).find((c) => c.id === id) : undefined
}

// A settings patch's rows, checked: real providers, sane text, no id twice. A row keeps the provider
// it was saved with, because its key was checked against that provider and must never be sent to
// another one by editing the row.
export function cleanClassifiers(raw: unknown, before: readonly ClassifierConfig[]): ClassifierConfig[] {
  if (!Array.isArray(raw) || raw.length > MAX_CLASSIFIERS) throw new Error('Invalid classifiers')
  const seen = new Set<string>()
  return raw.map((row: unknown) => {
    const { id, name, provider, model, baseUrl, format, authHeader } = (row ?? {}) as Record<string, unknown>
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || seen.has(id)) throw new Error('Invalid classifier id')
    if (!PROVIDERS.some((p) => p.provider === provider)) throw new Error('Invalid classifier provider')
    if (typeof name !== 'string' || !name.trim() || name.length > 80) throw new Error('Invalid classifier name')
    if (typeof model !== 'string' || !model.trim() || model.length > 120) throw new Error('Invalid classifier model')
    const saved = before.find((c) => c.id === id)
    if (saved && saved.provider !== provider) throw new Error('A classifier keeps its provider')
    seen.add(id)
    const clean: ClassifierConfig = { id, name: name.trim(), provider: provider as ClassifierProvider, model: model.trim() }
    if (provider !== 'custom') return clean
    // A gateway's key was saved for its address: it never goes to another one by editing the row.
    const url = typeof baseUrl === 'string' ? gatewayUrl(baseUrl) : undefined
    if (!url || url.length > 500) throw new Error('Invalid classifier address')
    if (saved && saved.baseUrl !== url) throw new Error('A classifier keeps its address')
    if (!CLASSIFIER_FORMATS.includes(format as ClassifierFormat)) throw new Error('Invalid classifier format')
    if (authHeader !== undefined && !CLASSIFIER_AUTH_HEADERS.includes(authHeader as ClassifierAuthHeader)) throw new Error('Invalid classifier auth header')
    // A dynamic token source is only configured through setClassifierKey (which verifies it against
    // the gateway first), so an ordinary settings patch keeps whatever was already saved on the row.
    return {
      ...clean,
      baseUrl: url,
      format: format as ClassifierFormat,
      ...(authHeader !== undefined ? { authHeader: authHeader as ClassifierAuthHeader } : {}),
      ...(saved?.keySource ? { keySource: saved.keySource } : {})
    }
  })
}

// Only the jobs that exist, each pointing at a row the list holds.
export function cleanClassifierJobs(raw: unknown, list: readonly ClassifierConfig[]): Partial<Record<ClassifierJob, string>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid classifier jobs')
  const jobs: Partial<Record<ClassifierJob, string>> = {}
  for (const job of CLASSIFIER_JOBS) {
    const id = (raw as Record<string, unknown>)[job]
    if (typeof id === 'string' && list.some((c) => c.id === id)) jobs[job] = id
  }
  return jobs
}

// A row's name, with the provider's when the person renamed it to something of their own.
export function classifierLabel(c: ClassifierConfig): string {
  const spec = providerSpec(c.provider)
  const vendor = vendorName(c)
  return c.name === spec.label ? `${vendor} · ${c.model}` : `${c.name} · ${vendor}`
}

// What a job sends out and to whom, in a phrase that reads after "Outside the gateway:" too. Only a
// provider that reads screenshots is ever sent one.
export function jobNotice(job: ClassifierJob, c: ClassifierConfig): string {
  const spec = providerSpec(c.provider)
  const label = vendorName(c)
  if (job === 'routing')
    return L('shared.classifiers.everyMessageWithoutAnMention', { label })
  return spec.box
    ? L('shared.classifiers.everyClickTextCantResolve', { label })
    : L('shared.classifiers.everyClickTextCantResolve2', { label })
}
