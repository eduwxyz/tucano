// One question shape, four providers. Everything in the app that wants a decision ("who replies?",
// "which element did they mean?") asks here in the same words, and this module writes the request
// each provider expects and reads its answer back into the same shape. That is the whole point of
// the Classifiers section: the job is written once, the model pair behind it is the person's choice.
//
// Providers, as they stand today:
// - TypeSafe      POST https://api.typesafe.ai/v1/systemone              { model, state, questions: { id: { type, instructions, criteria } } }
// - OpenRouter    POST https://openrouter.ai/api/v1/systemone            the same body, model typesafe/jev-1.13
// - OpenAI        POST https://api.openai.com/v1/decisions               { model, input, questions: [ { type, name, instructions, choices|levels } ] }
// - Google        POST https://generativelanguage.googleapis.com/v1beta/decisions  { model, input, questions: { id: { type, instructions, criteria } } }
// - Your gateway  POST <its address>/systemone or /decisions           one of the three bodies above, as the person chose
// TypeSafe and OpenRouter answer under the question ids; OpenAI answers an array in question order.
import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { L } from '../shared/lang'
import type { ClassifierConfig, ClassifierKeySource, ClassifierProvider } from '../shared/classifiers'
import { authHeaderOf, formatOf, providerSpec, vendorName } from '../shared/classifiers'
import { shellCommand } from './platform'
import { classifierCall } from './telemetry'

type Fetch = typeof fetch

// The one question shape: a choice among options (criteria: option → when it applies), a yes/no
// (criteria: true/false descriptions), or a score on ordered levels (criteria: levels, low to high).
export interface ClassifierQuestion {
  name: string
  type: 'choice' | 'yesno' | 'score'
  instructions: string
  criteria?: Record<string, string> | string[]
}

export interface ClassifierAnswer {
  choice?: string
  probability?: number // a yes/no: how likely the answer is yes
  score?: number // a position on the levels, between 0 and the top level
  probabilities?: Record<string, number>
}

export type ClassifierAnswers = Record<string, ClassifierAnswer>

export const API: Record<Exclude<ClassifierProvider, 'custom'>, string> = {
  typesafe: 'https://api.typesafe.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta'
}

// The vendor as it reads in a sentence: TypeSafe, OpenRouter, OpenAI, Google, your gateway.
// A row names a gateway of the person's own by its host; a provider alone, by its label.
type Who = ClassifierProvider | ClassifierConfig
const vendorOf = (p: Who): string => (typeof p === 'string' ? providerSpec(p).label : vendorName(p))

export const noAnswer = (p: Who): string => L('core.classifiers.vendorofDidntAnswer', { vendorOf: vendorOf(p) })

export const badFormat = (p: Who): string =>
  L('core.classifiers.vendorofSResponseWasNotIn', { vendorOf: vendorOf(p) })

export function failure(status: number, p: Who): string {
  const v = vendorOf(p)
  if (status === 401 || status === 403) return L('core.classifiers.vKeyIsNoLongerValid', { v })
  if (status === 429) return L('core.classifiers.vAskedToWaitUsageLimit', { v })
  return L('core.classifiers.vAnsweredStatus', { v, status })
}

// The secret store key of a classifier's own key: one per classifier, so two Jevs on two accounts
// (a work TypeSafe and a personal one) don't share it.
export const classifierSecret = (id: string): string => `classifier:${id}:key`

// ---------- dynamic token sources (file or command) ----------

const MAX_TOKEN_BYTES = 64 * 1024
const COMMAND_TIMEOUT_MS = 5_000
export const COMMAND_CACHE_TTL_MS = 5 * 60_000

// Expands a leading "~" to the user's home folder so paths like ~/.config/tompero/requester_token
// work on macOS, Linux and Windows alike.
export const expandTokenPath = (raw: string, home = homedir()): string =>
  raw === '~' ? home : /^~[\\/]/.test(raw) ? join(home, raw.slice(2)) : raw

function validateTokenText(raw: string, emptyError: () => string): string {
  const token = raw.trim()
  if (!token) throw new Error(emptyError())
  if (/[\r\n]/.test(token)) throw new Error(L('core.classifiers.tokenMustBeSingleLine'))
  return token
}

export async function readTokenFile(path: string, home = homedir()): Promise<string> {
  const resolved = expandTokenPath(path, home)
  let info: Awaited<ReturnType<typeof stat>>
  try {
    info = await stat(resolved)
  } catch {
    throw new Error(L('core.classifiers.couldntReadTokenFile'))
  }
  if (!info.isFile()) throw new Error(L('core.classifiers.couldntReadTokenFile'))
  if (info.size > MAX_TOKEN_BYTES) throw new Error(L('core.classifiers.tokenFileTooLarge'))
  let raw: string
  try {
    raw = await readFile(resolved, 'utf8')
  } catch {
    throw new Error(L('core.classifiers.couldntReadTokenFile'))
  }
  return validateTokenText(raw, () => L('core.classifiers.tokenFileIsEmpty'))
}

export async function runTokenCommand(command: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const cmd = shellCommand(command, env)
  const stdout = await new Promise<string>((resolve, reject) => {
    execFile(
      cmd.file,
      cmd.args,
      { env: cmd.env, timeout: COMMAND_TIMEOUT_MS, maxBuffer: MAX_TOKEN_BYTES, windowsHide: true, windowsVerbatimArguments: cmd.verbatim },
      (err, out) => {
        if (err) reject(new Error(L('core.classifiers.tokenCommandFailed')))
        else resolve(String(out ?? ''))
      }
    )
  })
  return validateTokenText(stdout, () => L('core.classifiers.tokenCommandReturnedEmpty'))
}

export async function resolveClassifierKeySource(
  source: ClassifierKeySource,
  opts: { home?: string; env?: NodeJS.ProcessEnv } = {}
): Promise<string> {
  if (source.kind === 'file') return readTokenFile(source.path, opts.home)
  return runTokenCommand(source.command, opts.env)
}

// In-memory cache for command-backed tokens so every routed message doesn't spawn a subprocess.
// File-backed tokens are read on every call (sub-millisecond and always fresh when rotated).
export class ClassifierTokenCache {
  private entries = new Map<string, { command: string; token: string; at: number }>()

  constructor(
    private ttlMs = COMMAND_CACHE_TTL_MS,
    private resolve: (source: ClassifierKeySource) => Promise<string> = resolveClassifierKeySource
  ) {}

  async get(id: string, source: ClassifierKeySource, opts: { force?: boolean; now?: number } = {}): Promise<string> {
    if (source.kind === 'file') return this.resolve(source)
    const now = opts.now ?? Date.now()
    const hit = this.entries.get(id)
    if (!opts.force && hit && hit.command === source.command && now - hit.at < this.ttlMs) return hit.token
    const token = await this.resolve(source)
    this.entries.set(id, { command: source.command, token, at: now })
    return token
  }

  seed(id: string, source: ClassifierKeySource, token: string, now = Date.now()): void {
    if (source.kind === 'command') this.entries.set(id, { command: source.command, token, at: now })
  }

  clear(id: string): void {
    this.entries.delete(id)
  }
}

// ---------- the request, per provider ----------

type Request = { url: string; headers: Record<string, string>; payload: unknown }

// State is what the questions are about. TypeSafe and OpenRouter take it as text or JSON;
// OpenAI and Google want a string, so an object goes in as JSON text.
const asText = (state: unknown): string => (typeof state === 'string' ? state : JSON.stringify(state))

const asMap = (questions: ClassifierQuestion[]): Record<string, unknown> =>
  Object.fromEntries(
    questions.map((q) => [
      q.name,
      {
        type: q.type === 'yesno' ? 'noul' : q.type,
        instructions: q.instructions,
        ...(q.criteria ? { criteria: q.criteria } : {})
      }
    ])
  )

// OpenAI's questions are an array, its choices and levels are lists of objects, and a yes/no has no
// criteria field at all: what true and false mean goes into the question itself.
const asOpenAiQuestions = (questions: ClassifierQuestion[]): unknown[] =>
  questions.map((q) => {
    if (q.type === 'choice') {
      const criteria = (q.criteria ?? {}) as Record<string, string>
      return { type: 'choice', name: q.name, instructions: q.instructions, choices: Object.entries(criteria).map(([value, description]) => ({ value, description })) }
    }
    if (q.type === 'score') {
      const levels = Array.isArray(q.criteria) ? q.criteria : Object.values((q.criteria ?? {}) as Record<string, string>)
      return { type: 'score', name: q.name, instructions: q.instructions, levels: levels.map((label) => ({ label })) }
    }
    const criteria = (q.criteria ?? {}) as Record<string, string>
    const said = [criteria['true_description'], criteria['false_description']].filter(Boolean)
    return {
      type: 'predicate',
      name: q.name,
      instructions: said.length ? `${q.instructions} ${L('core.classifiers.yesWhen')} ${said[0]} ${L('core.classifiers.noWhen')} ${said[1]}` : q.instructions
    }
  })

// Where a classifier's calls go: the provider's API, or the address of the person's own gateway.
const baseOf = (target: ClassifierConfig): string => (target.provider === 'custom' ? (target.baseUrl ?? '').replace(/\/+$/, '') : API[target.provider])

// The key goes where each API reads it. A gateway saved with no key is called with none.
const authOf = (target: ClassifierConfig, key: string): Record<string, string> =>
  !key ? {} : authHeaderOf(target) === 'x-goog-api-key' ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` }

function request(target: ClassifierConfig, key: string, state: unknown, questions: ClassifierQuestion[]): Request {
  const spec = providerSpec(target.provider)
  const model = target.model || spec.model
  const base = baseOf(target)
  const headers = { ...authOf(target, key), 'Content-Type': 'application/json' }
  const format = formatOf(target)
  if (format === 'openai') return { url: `${base}/decisions`, headers, payload: { model, input: asText(state), questions: asOpenAiQuestions(questions) } }
  if (format === 'gemini') return { url: `${base}/decisions`, headers, payload: { model, input: asText(state), questions: asMap(questions) } }
  // TypeSafe, OpenRouter's mirror of it and a gateway that speaks it: the same body, a different base URL.
  return { url: `${base}/systemone`, headers, payload: { model, state, questions: asMap(questions) } }
}

// ---------- the answer, per provider ----------

type RawAnswer = { type?: string; name?: string | null; choice?: unknown; noul?: unknown; probability?: unknown; score?: unknown; probabilities?: unknown }

const probabilitiesOf = (raw: unknown): Record<string, number> | undefined => {
  if (!raw) return undefined
  // TypeSafe, OpenRouter and Google: { option: probability }. OpenAI: [ { value, probability } ].
  if (Array.isArray(raw)) {
    const out: Record<string, number> = {}
    for (const e of raw as ({ value?: unknown; probability?: unknown } | null)[]) if (typeof e?.value === 'string' && typeof e.probability === 'number') out[e.value] = e.probability
    return Object.keys(out).length ? out : undefined
  }
  if (typeof raw !== 'object') return undefined
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === 'number') out[k] = v
  return Object.keys(out).length ? out : undefined
}

const answerOf = (raw: RawAnswer): ClassifierAnswer => ({
  ...(typeof raw.choice === 'string' ? { choice: raw.choice } : {}),
  ...(typeof raw.noul === 'number' ? { probability: raw.noul } : typeof raw.probability === 'number' ? { probability: raw.probability } : {}),
  ...(typeof raw.score === 'number' ? { score: raw.score } : {}),
  ...(probabilitiesOf(raw.probabilities) ? { probabilities: probabilitiesOf(raw.probabilities)! } : {})
})

// ---------- the one call ----------

type Asking = {
  target: ClassifierConfig
  key: string
  refreshKey?: () => Promise<string | undefined> // retries once on 401/403 when a cached command token expires
  state: unknown
  questions: ClassifierQuestion[]
  timeoutMs: number
  fetch?: Fetch
}

export const ask = (opts: Asking): Promise<ClassifierAnswers | { error: string }> => classifierCall({ harness: opts.target.provider, model: opts.target.model }, () => askProvider(opts))

async function askProvider(opts: Asking): Promise<ClassifierAnswers | { error: string }> {
  const { target } = opts
  const send = async (key: string): Promise<Response | undefined> => {
    const req = request(target, key, opts.state, opts.questions)
    try {
      return await (opts.fetch ?? fetch)(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.payload), signal: AbortSignal.timeout(opts.timeoutMs) })
    } catch {
      return undefined
    }
  }
  let res = await send(opts.key)
  if (!res) return { error: noAnswer(target) }
  if ((res.status === 401 || res.status === 403) && opts.refreshKey) {
    const fresh = await opts.refreshKey().catch(() => undefined)
    if (fresh && fresh !== opts.key) {
      res = await send(fresh)
      if (!res) return { error: noAnswer(target) }
    }
  }
  if (!res.ok) return { error: failure(res.status, target) }
  const body = (await res.json().catch(() => null)) as { answers?: unknown } | null
  const answers = body?.answers
  if (!answers) return { error: badFormat(target) }
  const out: ClassifierAnswers = {}
  if (Array.isArray(answers)) {
    // OpenAI: one answer per question, in the order asked; its name when it carries one.
    ;(answers as (RawAnswer | null)[]).forEach((raw, i) => {
      if (!raw || typeof raw !== 'object') return
      const name = typeof raw.name === 'string' ? raw.name : opts.questions[i]?.name
      if (name) out[name] = answerOf(raw)
    })
  } else if (typeof answers === 'object') {
    for (const [name, raw] of Object.entries(answers as Record<string, RawAnswer | null>)) if (raw && typeof raw === 'object') out[name] = answerOf(raw)
  }
  return Object.keys(out).length ? out : { error: badFormat(target) }
}

// ---------- checking a key before it's saved ----------

// Each provider has one cheap call that says whether the key works: its own key or model listing.
export async function checkClassifierKey(target: ClassifierConfig, key: string, f: Fetch = fetch): Promise<void> {
  if (target.provider === 'custom') return checkGatewayKey(target, key, f)
  const spec = providerSpec(target.provider)
  const v = spec.label
  const url =
    target.provider === 'typesafe'
      ? `${API.typesafe}/models`
      : target.provider === 'openrouter'
        ? `${API.openrouter}/key`
        : target.provider === 'openai'
          ? `${API.openai}/models`
          : `${API.gemini}/models`
  const headers: Record<string, string> = target.provider === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` }
  const typesafe = target.provider === 'typesafe'
  let res: Response
  try {
    res = await f(url, { headers, signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new Error(
      typesafe
        ? L('core.classifiers.iCouldntReachTypesafeCheck')
        : L('core.classifiers.iCouldntReachVCheckTheInternet', { v })
    )
  }
  if (!res.ok) {
    // TypeSafe keeps the wording the app has used since it was the only classifier.
    if (typesafe) throw new Error(res.status === 401 || res.status === 403 ? L('core.classifiers.typesafeRefusedThatKey') : L('core.classifiers.typesafeAnsweredStatus', { status: res.status }))
    throw new Error(res.status === 401 || res.status === 403 ? L('core.classifiers.vRefusedThatKey', { v }) : L('core.classifiers.vAnsweredStatus2', { v, status: res.status }))
  }
}

// A gateway of the person's own has no call every one of them answers. Its model list is tried: a
// key it refuses, or an address that doesn't answer, stops the save; anything else (a gateway with
// no /models, say) lets the key in, and the first real call says the rest.
async function checkGatewayKey(target: ClassifierConfig, key: string, f: Fetch): Promise<void> {
  const v = vendorName(target)
  let res: Response
  try {
    res = await f(`${baseOf(target)}/models`, { headers: authOf(target, key), signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new Error(L('core.classifiers.iCouldntReachTheGateway', { v }))
  }
  if (res.status === 401 || res.status === 403) throw new Error(L('core.classifiers.vRefusedThatKey', { v }))
}
