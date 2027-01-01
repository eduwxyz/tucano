import { L } from './L'
import { Answer, Decision } from './Questions'
import { parseURI } from './URI'
import { parseFinish, type AvatarFinish } from './Plush'

// What the server's core sends, as its own page reads it (src/shared/types.ts). Read leniently:
// a field the app doesn't know is skipped, one that's missing takes a default, so a newer server
// doesn't break an older app.

/**
 * A JSON value, as plain JS data (Kotlin's sealed `JSON`): `JSON.String(x)` is `x`, `JSON.Null` is
 * `null`, `JSON.Object(m)` is `m`. Read it with `obj`, `arr`, `num`, `bool`, `str`, `plain`.
 */
export type JSON = string | number | boolean | null | JSON[] | { [k: string]: JSON }

/** An object's field, only when the object itself has it (never what Object.prototype has). */
export function at(o: Record<string, JSON> | null | undefined, k: string): JSON | undefined {
  if (o == null) return undefined
  return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined
}

/** The object's fields, when it is one. */
export function obj(j: JSON | undefined | null): Record<string, JSON> | undefined {
  return j !== null && typeof j === 'object' && !Array.isArray(j) ? j : undefined
}

/** The array's items, when it is one. */
export function arr(j: JSON | undefined | null): JSON[] | undefined {
  return Array.isArray(j) ? j : undefined
}

/** The number, when it is one. */
export function num(j: JSON | undefined | null): number | undefined {
  return typeof j === 'number' ? j : undefined
}

/** The boolean, when it is one. */
export function bool(j: JSON | undefined | null): boolean | undefined {
  return typeof j === 'boolean' ? j : undefined
}

/** The text, when it is one (not `plain`, which also reads numbers). */
export function str(j: JSON | undefined | null): string | undefined {
  return typeof j === 'string' ? j : undefined
}

const LONG_MAX = 9223372036854775807n
const LONG_MIN = -9223372036854775808n

/** A number as Kotlin writes a Double: 3.0 → "3.0", 1.0E-7, 1.23456785E7 (Double.toString). */
export function doubleText(v: number): string {
  if (Number.isNaN(v)) return 'NaN'
  if (v === Infinity) return 'Infinity'
  if (v === -Infinity) return '-Infinity'
  if (v === 0) return Object.is(v, -0) ? '-0.0' : '0.0'
  const a = Math.abs(v)
  if (a >= 1e-3 && a < 1e7) {
    const s = String(v)
    return s.includes('.') ? s : s + '.0'
  }
  let [mant, exp] = v.toExponential().split('e')
  if (!mant.includes('.')) mant += '.0'
  return mant + 'E' + (exp.startsWith('+') ? exp.slice(1) : exp)
}

/** A whole number as Kotlin's toLong().toString() (saturated at Long's ends). */
function longText(v: number): string {
  let b = BigInt(Math.trunc(v))
  if (b > LONG_MAX) b = LONG_MAX
  if (b < LONG_MIN) b = LONG_MIN
  return b.toString()
}

/** A short, readable form: what an approval's argument says. */
export function plain(j: JSON | undefined | null): string | undefined {
  if (j === undefined || j === null) return undefined
  if (typeof j === 'string') return j
  if (typeof j === 'number') return j % 1 === 0 && Number.isFinite(j) ? longText(j) : doubleText(j)
  if (typeof j === 'boolean') return j ? L.t('sim') : L.t('não')
  if (Array.isArray(j)) {
    const parts: string[] = []
    for (const v of j) {
      const p = plain(v)
      if (p !== undefined) parts.push(p)
    }
    return parts.length === j.length ? parts.join(', ') : undefined
  }
  return undefined
}

/** JSON text as a value (Kotlin's `JSON.parse`). Throws a SyntaxError when it isn't JSON. */
export function parseJSON(text: string | Uint8Array): JSON {
  return globalThis.JSON.parse(typeof text === 'string' ? text : utf8Decode(text)) as JSON
}

/** As JSON text (Kotlin's `json.encode()`). */
export function encodeJSON(j: JSON): string {
  return globalThis.JSON.stringify(j)
}

/** Structural equality, as Kotlin's data classes and `JSON` compare (`==`). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Object.is(a, b) || a === b
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
  if (Array.isArray(a)) {
    const bb = b as unknown[]
    return a.length === bb.length && a.every((v, i) => deepEqual(v, bb[i]))
  }
  if (a instanceof Date) return a.getTime() === (b as Date).getTime()
  if (a instanceof Set) {
    const bb = b as Set<unknown>
    if (a.size !== bb.size) return false
    for (const v of a) if (!bb.has(v) && ![...bb].some((w) => deepEqual(v, w))) return false
    return true
  }
  if (a instanceof Map) {
    const bb = b as Map<unknown, unknown>
    if (a.size !== bb.size) return false
    for (const [k, v] of a) if (!bb.has(k) || !deepEqual(v, bb.get(k))) return false
    return true
  }
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false
    if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false
  }
  return true
}

/** A value that can't be read as the type asked for. */
export class DecodingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DecodingError'
  }
}

/**
 * A type the app reads from JSON, as Swift's Decodable: each model class has a static `decode`
 * (and is accepted wherever a Decodable is, see `decodeWith`), so `Agent.decode(json)`,
 * `Message.list(json)`, `link.call("wiki", {}, WikiIndex)`.
 */
export type Decodable<T> = (json: JSON) => T

/** A Decodable, or a model class (anything with a static `decode`). */
export type DecodableLike<T> = Decodable<T> | { decode(json: JSON): T }

/** The function that reads it, from either form. */
export function decoder<T>(d: DecodableLike<T>): Decodable<T> {
  if (typeof (d as { decode?: unknown }).decode === 'function') {
    const c = d as { decode(json: JSON): T }
    return (json) => c.decode(json)
  }
  return d as Decodable<T>
}

/** This value as one of the app's types (Kotlin's `json.decode(type)`). Throws DecodingError. */
export function decodeWith<T>(json: JSON, type: DecodableLike<T>): T {
  return decoder(type)(json)
}

/** A list of these: `[Message]`. */
export function listOf<T>(d: DecodableLike<T>): Decodable<T[]> {
  return (json) => {
    if (!Array.isArray(json)) throw new DecodingError('not an array')
    const f = decoder(d)
    return json.map((v) => f(v))
  }
}

/** A dictionary of these: `[String: JSON]`. */
export function dictOf<T>(d: DecodableLike<T>): Decodable<Record<string, T>> {
  return (json) => {
    const o = obj(json)
    if (o === undefined) throw new DecodingError('not an object')
    const f = decoder(d)
    const out: Record<string, T> = {}
    for (const k of Object.keys(o)) out[k] = f(o[k])
    return out
  }
}

/** The app's basic Decodables (Kotlin's `Decodable.string` …), and `list`/`dict` of any. */
export const Decodable = {
  string: ((j) => {
    if (typeof j !== 'string') throw new DecodingError('not a string')
    return j
  }) as Decodable<string>,
  double: ((j) => {
    if (typeof j !== 'number') throw new DecodingError('not a number')
    return j
  }) as Decodable<number>,
  int: ((j) => {
    if (typeof j !== 'number') throw new DecodingError('not a number')
    if (j % 1 !== 0 || j < -2147483648 || j > 2147483647) throw new DecodingError('not an integer')
    return j
  }) as Decodable<number>,
  bool: ((j) => {
    if (typeof j !== 'boolean') throw new DecodingError('not a bool')
    return j
  }) as Decodable<boolean>,
  /** Any JSON, as it is (Kotlin's `JSON` companion as a Decodable). */
  json: ((j) => j) as Decodable<JSON>,
  list: listOf,
  dict: dictOf,
}

/**
 * An object's fields, read as Swift reads them. `value`/`maybe`: a field that's missing, null or of
 * another type takes the default (the custom decoders). `strict`: as Swift's synthesized Decodable,
 * an optional that's there must be of its type, and `need` must be there.
 */
export class Keyed {
  constructor(
    readonly o: Record<string, JSON>,
    private readonly strict: boolean = false,
  ) {}

  need<T>(k: string, d: DecodableLike<T>): T {
    const v = at(this.o, k)
    if (v === undefined || v === null) throw new DecodingError(`no ${k}`)
    return decoder(d)(v)
  }

  maybe<T>(k: string, d: DecodableLike<T>): T | null {
    const v = at(this.o, k)
    if (v === undefined || v === null) return null
    if (this.strict) return decoder(d)(v)
    try {
      return decoder(d)(v)
    } catch (e) {
      if (e instanceof DecodingError) return null
      throw e
    }
  }

  value<T>(k: string, fallback: T, d: DecodableLike<T>): T {
    return this.maybe(k, d) ?? fallback
  }

  str(k: string): string | null
  str(k: string, f: string): string
  str(k: string, f?: string): string | null {
    return f === undefined ? this.maybe(k, Decodable.string) : this.value(k, f, Decodable.string)
  }

  dbl(k: string): number | null
  dbl(k: string, f: number): number
  dbl(k: string, f?: number): number | null {
    return f === undefined ? this.maybe(k, Decodable.double) : this.value(k, f, Decodable.double)
  }

  int(k: string): number | null
  int(k: string, f: number): number
  int(k: string, f?: number): number | null {
    return f === undefined ? this.maybe(k, Decodable.int) : this.value(k, f, Decodable.int)
  }

  bool(k: string): boolean | null
  bool(k: string, f: boolean): boolean
  bool(k: string, f?: boolean): boolean | null {
    return f === undefined ? this.maybe(k, Decodable.bool) : this.value(k, f, Decodable.bool)
  }

  strs(k: string): string[] {
    return this.value(k, [], listOf(Decodable.string))
  }
}

export function keyed(json: JSON, strict = false): Keyed {
  const o = obj(json)
  if (o === undefined) throw new DecodingError('not an object')
  return new Keyed(o, strict)
}

/** A model's own fields (what its constructor takes): not its methods. */
type Data<T> = { -readonly [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K] }

/**
 * What a model is made from, as Kotlin's named arguments: the `Required` fields, and any of the
 * others (each has its default). `Computed` are its getters, which aren't given.
 */
export type Init<T, Required extends keyof T = never, Computed extends keyof T = never> = Pick<Data<T>, Required & keyof Data<T>> &
  Partial<Omit<Data<T>, Required | Computed>>

/** A random id as Java's UUID.randomUUID().toString().uppercase(). */
export function randomUUID(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c?.randomUUID) return c.randomUUID().toUpperCase()
  const h = '0123456789ABCDEF'
  let s = ''
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) s += '-'
    else if (i === 14) s += '4'
    else if (i === 19) s += h[(Math.random() * 4) | 8]
    else s += h[(Math.random() * 16) | 0]
  }
  return s
}

// MARK: models

const HEX: Record<string, string> = {
  sky: '#3b9eea', indigo: '#5b6cf0', violet: '#8b5cf6', rose: '#e5557a',
  amber: '#e3a008', green: '#22a35a', teal: '#14a3a3', graphite: '#5d6470',
}

export type AgentInit = Init<Agent, 'id', 'hexColor' | 'isTeam'>

export class Agent {
  readonly id: string
  readonly name: string
  readonly handle: string
  readonly role: string
  readonly color: string
  readonly customColor: string | null
  readonly picture: string | null
  readonly modelId: string
  readonly limit: number
  readonly used: number
  readonly archived: boolean
  readonly computer: boolean
  readonly computerKind: string | null
  readonly browser: boolean
  readonly kind: string | null
  /** The agent it answers to (Org.ts): that one hands it work. */
  readonly reportsTo: string | null
  /** On a sector's head: the sector's name; unset: "Setor de <name>". */
  readonly sectorName: string | null
  /** On a sector's head: what the sector solves, in a line, read by the other heads. */
  readonly sectorDoes: string | null
  /** The person chose it as an entry point (Org.entries): over the sectors, in none. */
  readonly entry: boolean
  /** A drawn character (open-bot-avatar), as its page draws it. */
  readonly avatar: JSON | null
  /** The drawn character's finish: `'felt'` (plush) or `'glass'`; null: flat. */
  readonly avatarFinish: AvatarFinish | null
  /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
  readonly raw: Record<string, JSON>

  constructor(f: AgentInit) {
    this.id = f.id
    this.name = f.name ?? ''
    this.handle = f.handle ?? this.name.toLowerCase()
    this.role = f.role ?? ''
    this.color = f.color ?? 'graphite'
    this.customColor = f.customColor ?? null
    this.picture = f.picture ?? null
    this.modelId = f.modelId ?? ''
    this.limit = f.limit ?? 0
    this.used = f.used ?? 0
    this.archived = f.archived ?? false
    this.computer = f.computer ?? false
    this.computerKind = f.computerKind ?? null
    this.browser = f.browser ?? false
    this.kind = f.kind ?? null
    this.reportsTo = f.reportsTo ?? null
    this.sectorName = f.sectorName ?? null
    this.sectorDoes = f.sectorDoes ?? null
    this.entry = f.entry ?? false
    this.avatar = f.avatar ?? null
    this.avatarFinish = f.avatarFinish ?? null
    this.raw = f.raw ?? {}
  }

  /** The color as the drawn character takes it (#rrggbb), as the desktop does (ui.tsx HEX). */
  get hexColor(): string {
    if (this.customColor !== null && this.customColor.startsWith('#')) return this.customColor
    return (Object.prototype.hasOwnProperty.call(HEX, this.color) ? HEX[this.color] : undefined) ?? '#5d6470'
  }

  /** The Tuca (who builds agents) isn't one of the team. */
  get isTeam(): boolean {
    return this.kind !== 'tuca' && !this.archived
  }

  copy(p: Partial<AgentInit> = {}): Agent {
    return new Agent({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Agent {
    const c = keyed(json)
    return new Agent({
      id: c.need('id', Decodable.string),
      name: c.str('name', ''),
      handle: c.str('handle', ''),
      role: c.str('role', ''),
      color: c.str('color', 'graphite'),
      customColor: c.str('customColor'),
      picture: c.str('picture'),
      modelId: c.str('modelId', ''),
      limit: c.dbl('limit', 0),
      used: c.dbl('used', 0),
      archived: c.bool('archived', false),
      computer: c.bool('computer', false),
      computerKind: c.str('computerKind'),
      browser: c.bool('browser', false),
      kind: c.str('kind'),
      reportsTo: c.str('reportsTo'),
      sectorName: c.str('sectorName'),
      sectorDoes: c.str('sectorDoes'),
      entry: c.bool('entry', false),
      avatar: c.maybe('avatar', Decodable.json),
      avatarFinish: parseFinish(c.str('avatarFinish')),
      raw: c.o,
    })
  }

  static list: Decodable<Agent[]> = (json) => listOf(Agent)(json)
}

export type ConversationInit = Init<Conversation, 'id', 'isChannel'>

export class Conversation {
  readonly id: string
  /** channel | dm */
  readonly kind: string
  /** Channel name, or the agent's id for a DM. */
  readonly name: string
  readonly topic: string | null
  readonly members: string[]
  readonly unread: number
  /** What it covered before its recent messages. */
  readonly summary: string | null
  /** A DM's person: only they read it. */
  readonly owner: string | null
  /** A channel's maker. */
  readonly createdBy: string | null

  constructor(f: ConversationInit) {
    this.id = f.id
    this.kind = f.kind ?? 'channel'
    this.name = f.name ?? ''
    this.topic = f.topic ?? null
    this.members = f.members ?? []
    this.unread = f.unread ?? 0
    this.summary = f.summary ?? null
    this.owner = f.owner ?? null
    this.createdBy = f.createdBy ?? null
  }

  get isChannel(): boolean {
    return this.kind === 'channel'
  }

  copy(p: Partial<ConversationInit> = {}): Conversation {
    return new Conversation({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Conversation {
    const c = keyed(json)
    return new Conversation({
      id: c.need('id', Decodable.string),
      kind: c.str('kind', 'channel'),
      name: c.str('name', ''),
      topic: c.str('topic'),
      members: c.strs('members'),
      unread: c.int('unread', 0),
      summary: c.str('summary'),
      owner: c.str('owner'),
      createdBy: c.str('createdBy'),
    })
  }

  static list: Decodable<Conversation[]> = (json) => listOf(Conversation)(json)
}

/**
 * Who wrote a message. `person` is someone of the Tucano (src/shared/types.ts Author); `me` is how
 * a server from before people (Tucano 0.2.14 and older) says it was its one person.
 */
export type Author =
  | { readonly kind: 'me' }
  | { readonly kind: 'system' }
  | { readonly kind: 'agent'; readonly id: string }
  | { readonly kind: 'routine'; readonly id: string }
  | { readonly kind: 'person'; readonly id: string }

/** Kotlin's `Author.Me`, `Author.Agent(id)` …, and its computed properties as functions. */
export const Author = {
  Me: { kind: 'me' } as Author,
  System: { kind: 'system' } as Author,
  Agent: (id: string): Author => ({ kind: 'agent', id }),
  Routine: (id: string): Author => ({ kind: 'routine', id }),
  Person: (id: string): Author => ({ kind: 'person', id }),

  /** `author.agentId`: the agent's id, when an agent wrote it. */
  agentId(a: Author): string | null {
    return a.kind === 'agent' ? a.id : null
  },
  /** `author.personId`: the person's id, when a person of the Tucano wrote it. */
  personId(a: Author): string | null {
    return a.kind === 'person' ? a.id : null
  },
  /** A person wrote it (me, or someone else of the team), not an agent, a routine or the app. */
  isHuman(a: Author): boolean {
    return a.kind === 'me' || a.kind === 'person'
  },

  decode(json: JSON): Author {
    const c = keyed(json)
    switch (c.str('kind', 'system')) {
      case 'me':
        return { kind: 'me' }
      case 'agent':
        return { kind: 'agent', id: c.str('id', '') }
      case 'routine':
        return { kind: 'routine', id: c.str('id', '') }
      case 'person':
        return { kind: 'person', id: c.str('id', '') }
      default:
        return { kind: 'system' }
    }
  },
}

export type StepInit = Init<Step>

export class Step {
  readonly id: string
  readonly label: string
  readonly detail: string | null
  readonly note: string | null
  /** running | done | error */
  readonly status: string
  readonly ms: number | null

  constructor(f: StepInit = {}) {
    this.id = f.id ?? randomUUID()
    this.label = f.label ?? ''
    this.detail = f.detail ?? null
    this.note = f.note ?? null
    this.status = f.status ?? 'done'
    this.ms = f.ms ?? null
  }

  copy(p: Partial<StepInit> = {}): Step {
    return new Step({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Step {
    const c = keyed(json)
    return new Step({
      id: c.str('id') ?? randomUUID(),
      label: c.str('label', ''),
      detail: c.str('detail'),
      note: c.str('note'),
      status: c.str('status', 'done'),
      ms: c.dbl('ms'),
    })
  }

  static list: Decodable<Step[]> = (json) => listOf(Step)(json)
}

export type ReceiptInit = Init<Receipt>

export class Receipt {
  readonly model: string
  readonly inputTokens: number
  readonly outputTokens: number
  readonly ms: number
  readonly apiCostUsd: number | null

  constructor(f: ReceiptInit = {}) {
    this.model = f.model ?? ''
    this.inputTokens = f.inputTokens ?? 0
    this.outputTokens = f.outputTokens ?? 0
    this.ms = f.ms ?? 0
    this.apiCostUsd = f.apiCostUsd ?? null
  }

  copy(p: Partial<ReceiptInit> = {}): Receipt {
    return new Receipt({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Receipt {
    const c = keyed(json)
    return new Receipt({
      model: c.str('model', ''),
      inputTokens: c.dbl('inputTokens', 0),
      outputTokens: c.dbl('outputTokens', 0),
      ms: c.dbl('ms', 0),
      apiCostUsd: c.dbl('apiCostUsd'),
    })
  }

  static list: Decodable<Receipt[]> = (json) => listOf(Receipt)(json)
}

export type AskRefInit = Init<AskRef, never, 'workThread'>

/** Where a piece of handed work lives (a thread, opened by `rootId`), on the messages around it. */
export class AskRef {
  readonly id: string
  /** The agent doing it. */
  readonly to: string
  readonly conversationId: string
  readonly rootId: string
  /** The thread it's worked in, when asked inside another's (rootId is then the asking message). */
  readonly threadId: string | null
  /** "result": the message that brought the answer back to where it was asked. */
  readonly back: string | null
  /** Of several things asked at once, which one this is part of. */
  readonly subject: string | null
  /** What it delivers ("Roteiro"). */
  readonly piece: string | null
  /** Its agent going on in the person's own conversation: no part of the team's work. */
  readonly isPrivate: boolean

  constructor(f: AskRefInit = {}) {
    this.id = f.id ?? ''
    this.to = f.to ?? ''
    this.conversationId = f.conversationId ?? ''
    this.rootId = f.rootId ?? ''
    this.threadId = f.threadId ?? null
    this.back = f.back ?? null
    this.subject = f.subject ?? null
    this.piece = f.piece ?? null
    this.isPrivate = f.isPrivate ?? false
  }

  /** The thread the work happens in: its own, or the one it was asked inside. */
  get workThread(): string {
    return this.threadId ?? this.rootId
  }

  copy(p: Partial<AskRefInit> = {}): AskRef {
    return new AskRef({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): AskRef {
    const c = keyed(json)
    return new AskRef({
      id: c.str('id', ''),
      to: c.str('to', ''),
      conversationId: c.str('conversationId', ''),
      rootId: c.str('rootId', ''),
      threadId: c.str('threadId'),
      back: c.str('back'),
      subject: c.str('subject'),
      piece: c.str('piece'),
      isPrivate: c.bool('private', false),
    })
  }

  static list: Decodable<AskRef[]> = (json) => listOf(AskRef)(json)
}

export type AskInit = Init<Ask, 'id', 'isOpen' | 'workThread'>

/**
 * Work an agent handed to one below it: a thread in that one's channel (or DM), which goes back to
 * where it was asked from when it ends.
 */
export class Ask {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly conversationId: string
  readonly rootId: string
  readonly text: string
  /** open | done | failed | cancelled */
  readonly state: string
  /** The message with a question that waits on whoever asked. */
  readonly asking: string | null
  /** The approval its work last stopped on (Tucano 0.2.34): shown, and approved, where it was asked. */
  readonly approval: string | null
  /** The thread it's worked in, when asked inside another's. */
  readonly threadId: string | null
  readonly createdAt: number
  readonly dueAt: number | null
  readonly endedAt: number | null

  constructor(f: AskInit) {
    this.id = f.id
    this.from = f.from ?? ''
    this.to = f.to ?? ''
    this.conversationId = f.conversationId ?? ''
    this.rootId = f.rootId ?? ''
    this.text = f.text ?? ''
    this.state = f.state ?? 'open'
    this.asking = f.asking ?? null
    this.approval = f.approval ?? null
    this.threadId = f.threadId ?? null
    this.createdAt = f.createdAt ?? 0
    this.dueAt = f.dueAt ?? null
    this.endedAt = f.endedAt ?? null
  }

  get isOpen(): boolean {
    return this.state === 'open'
  }

  /** The thread the work happens in: its own, or the one it was asked inside. */
  get workThread(): string {
    return this.threadId ?? this.rootId
  }

  copy(p: Partial<AskInit> = {}): Ask {
    return new Ask({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Ask {
    const c = keyed(json)
    return new Ask({
      id: c.need('id', Decodable.string),
      from: c.str('from', ''),
      to: c.str('to', ''),
      conversationId: c.str('conversationId', ''),
      rootId: c.str('rootId', ''),
      text: c.str('text', ''),
      state: c.str('state', 'open'),
      asking: c.str('asking'),
      approval: c.str('approval'),
      threadId: c.str('threadId'),
      createdAt: c.dbl('createdAt', 0),
      dueAt: c.dbl('dueAt'),
      endedAt: c.dbl('endedAt'),
    })
  }

  static list: Decodable<Ask[]> = (json) => listOf(Ask)(json)
}

const WORKLESS_LABELS = new Set(['Pensou', 'Pensando', 'Pausou', 'Thought', 'Thinking', 'Paused'])

export type RunInit = Init<Run, never, 'isWorking' | 'needsMe' | 'wasCut' | 'workedOn' | 'canContinue'>

export class Run {
  readonly status: string
  readonly steps: Step[]
  readonly receipt: Receipt | null
  readonly approvalId: string | null
  readonly error: string | null
  /** Asked with ask_user, as plain text (every decision, numbered): read the decisions with Decisions.of. */
  readonly question: string | null
  /** The same decisions, structured (one to four, with options). */
  readonly questions: Decision[]
  /** What was answered on the card so far, by decision, before sending. */
  readonly answers: (Answer | null)[] | null
  /** The reply had text of its own, beyond the decisions answered on the card. */
  readonly answeredInText: boolean
  /** The message that sent the decisions answered on the card. */
  readonly answerMessage: string | null
  /** What that message had beyond them, written in the message box. */
  readonly answerTyped: string | null
  /** The person the question is for (unset: whoever asked the agent). */
  readonly askedTo: string | null
  /** The person's message it answers. */
  readonly replyTo: string | null
  /** Who answered its question. */
  readonly answeredBy: string | null
  /** An agent the Tuca proposes, shown as a card. */
  readonly agentDraft: AgentDraft | null
  /** Positions are RPC indexes. Even an unreadable card keeps its place. */
  readonly proposals: Proposal[]
  /** Handed work this message belongs to (the request itself, or what came back from it). */
  readonly ask: AskRef | null
  /** What this reply handed to the agents below. */
  readonly asks: AskRef[]
  /** The message that set off the work this reply is part of. */
  readonly job: string | null
  /** The request it is doing. */
  readonly handed: string | null
  readonly startedAt: number | null
  readonly endedAt: number | null
  /** It tries again by itself then: not over yet. */
  readonly retryAt: number | null
  /** It ended saying it couldn't. */
  readonly blocked: boolean

  constructor(f: RunInit = {}) {
    this.status = f.status ?? 'done'
    this.steps = f.steps ?? []
    this.receipt = f.receipt ?? null
    this.approvalId = f.approvalId ?? null
    this.error = f.error ?? null
    this.question = f.question ?? null
    this.questions = f.questions ?? []
    this.answers = f.answers ?? null
    this.answeredInText = f.answeredInText ?? false
    this.answerMessage = f.answerMessage ?? null
    this.answerTyped = f.answerTyped ?? null
    this.askedTo = f.askedTo ?? null
    this.replyTo = f.replyTo ?? null
    this.answeredBy = f.answeredBy ?? null
    this.agentDraft = f.agentDraft ?? null
    this.proposals = f.proposals ?? []
    this.ask = f.ask ?? null
    this.asks = f.asks ?? []
    this.job = f.job ?? null
    this.handed = f.handed ?? null
    this.startedAt = f.startedAt ?? null
    this.endedAt = f.endedAt ?? null
    this.retryAt = f.retryAt ?? null
    this.blocked = f.blocked ?? false
  }

  get isWorking(): boolean {
    return this.status === 'working'
  }

  get needsMe(): boolean {
    return this.status === 'waiting_input' || this.status === 'waiting_approval'
  }

  /** A reply the app cut, rather than one that ran to its own end. */
  get wasCut(): boolean {
    return ['stopped', 'interrupted', 'failed'].includes(this.status)
  }

  /**
   * At least one step came back: something was read, written, edited or run, or a call failed.
   * A step that only says the model is working is not work (src/shared/run-progress.ts WORKLESS_LABELS).
   */
  get workedOn(): boolean {
    return this.steps.some((s) => s.status !== 'running' && !WORKLESS_LABELS.has(s.label))
  }

  /**
   * A reply paused at its budget always goes on; a cut one only when there is something to go on with.
   * The same rule as the desktop's canContinue, so the phone offers what the core will take (Tucano 0.2.33).
   */
  get canContinue(): boolean {
    return this.status === 'paused' || (this.wasCut && this.workedOn)
  }

  copy(p: Partial<RunInit> = {}): Run {
    return new Run({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Run {
    const c = keyed(json)
    return new Run({
      status: c.str('status', 'done'),
      steps: c.value('steps', [], Step.list),
      receipt: c.maybe('receipt', Receipt),
      approvalId: c.str('approvalId'),
      error: c.str('error'),
      question: c.str('question'),
      questions: c.value('questions', [], Decision.list),
      answers: c.maybe('answers', Answer.slots),
      answeredInText: c.bool('answeredInText', false),
      answerMessage: c.str('answerMessage'),
      answerTyped: c.str('answerTyped'),
      askedTo: c.str('askedTo'),
      replyTo: c.str('replyTo'),
      answeredBy: c.str('answeredBy'),
      agentDraft: c.maybe('agentDraft', AgentDraft),
      proposals: (arr(c.o.proposals) ?? (c.o.proposal != null ? [c.o.proposal] : [])).map(Proposal.decode),
      ask: c.maybe('delegation', AskRef),
      asks: c.value('delegations', [], AskRef.list),
      job: c.str('job'),
      handed: c.str('handed'),
      startedAt: c.dbl('startedAt'),
      endedAt: c.dbl('endedAt'),
      retryAt: c.dbl('retryAt'),
      blocked: obj(json)?.['blocked'] != null,
    })
  }

  static list: Decodable<Run[]> = (json) => listOf(Run)(json)
}

export type MessageInit = Init<Message, 'id', 'date'>

export class Message {
  readonly id: string
  /** On a thread's first message: what the thread covered. */
  readonly threadSummary: string | null
  readonly conversationId: string
  readonly author: Author
  readonly text: string
  readonly at: number
  readonly run: Run | null
  readonly threadId: string | null

  constructor(f: MessageInit) {
    this.id = f.id
    this.threadSummary = f.threadSummary ?? null
    this.conversationId = f.conversationId ?? ''
    this.author = f.author ?? Author.System
    this.text = f.text ?? ''
    this.at = f.at ?? 0
    this.run = f.run ?? null
    this.threadId = f.threadId ?? null
  }

  get date(): Date {
    return new Date(Math.trunc(this.at))
  }

  copy(p: Partial<MessageInit> = {}): Message {
    return new Message({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Message {
    const c = keyed(json)
    return new Message({
      id: c.need('id', Decodable.string),
      threadSummary: plain(at(obj(c.maybe('threadSummary', Decodable.json)), 'text')) ?? null,
      conversationId: c.str('conversationId', ''),
      author: c.value('author', Author.System, Author),
      text: c.str('text', ''),
      at: c.dbl('at', 0),
      run: c.maybe('run', Run),
      threadId: c.str('threadId'),
    })
  }

  static list: Decodable<Message[]> = (json) => listOf(Message)(json)
}

export type ApprovalSource = { name: string; link?: string }

// The server accepts web links or a document id (src/core/result-card.ts). Show them as
// selectable text, never an automatic navigation or a URL containing credentials.
function approvalSources(value: JSON | undefined): ApprovalSource[] {
  return (arr(value) ?? []).flatMap((entry): ApprovalSource[] => {
    const source = obj(entry)
    const name = str(source?.name)?.trim()
    if (!name) return []
    const link = str(source?.link)?.trim()
    if (!link || link.length > 500) return [{ name }]
    if (/^[A-Za-z0-9_-]{6,80}$/.test(link)) return [{ name, link }]
    const uri = parseURI(link)
    return uri?.host && uri.rawUserInfo == null && /^https?$/i.test(uri.scheme ?? '') ? [{ name, link }] : [{ name }]
  }).slice(0, 5)
}

export type ApprovalInit = Init<Approval, 'id', 'isPending' | 'toolWords' | 'decidable'>

export class Approval {
  readonly id: string
  readonly agentId: string
  readonly conversationId: string
  readonly messageId: string
  readonly connectorId: string
  readonly account: string | null
  readonly connectorName: string
  readonly tool: string
  readonly args: Record<string, JSON>
  readonly why: string
  readonly checked: string | null
  readonly sources: ApprovalSource[]
  readonly highRisk: boolean
  /** pending | approved | refused | expired … */
  readonly state: string
  readonly outcome: string | null
  readonly result: string | null
  readonly createdAt: number
  readonly expiresAt: number
  /** The person whose request the agent was working on. */
  readonly requestedBy: string | null
  /** The person who decided it. */
  readonly decidedBy: string | null
  /** What it's for, when not a person's message: "rotina da Ana". */
  readonly behalf: string | null
  /** On a computer lent to the server: its person, the only one who decides (Tucano 0.2.37). */
  readonly computerOwner: string | null
  /** Whether "always allow" means anything for it; a Tucano that doesn't say (before 0.8.6): yes, as it was. */
  readonly canAlways: boolean

  constructor(f: ApprovalInit) {
    this.id = f.id
    this.agentId = f.agentId ?? ''
    this.conversationId = f.conversationId ?? ''
    this.messageId = f.messageId ?? ''
    this.connectorId = f.connectorId ?? ''
    this.account = f.account ?? null
    this.connectorName = f.connectorName ?? ''
    this.tool = f.tool ?? ''
    this.args = f.args ?? {}
    this.why = f.why ?? ''
    this.checked = f.checked ?? null
    this.sources = f.sources ?? []
    this.highRisk = f.highRisk ?? false
    this.state = f.state ?? 'pending'
    this.outcome = f.outcome ?? null
    this.result = f.result ?? null
    this.createdAt = f.createdAt ?? 0
    this.expiresAt = f.expiresAt ?? 0
    this.requestedBy = f.requestedBy ?? null
    this.decidedBy = f.decidedBy ?? null
    this.behalf = f.behalf ?? null
    this.computerOwner = f.computerOwner ?? null
    this.canAlways = f.canAlways ?? true
  }

  get isPending(): boolean {
    return this.state === 'pending'
  }

  /**
   * Whether `you` may decide it, as the server's core does. On a computer lent to the server only
   * that computer's person decides (not the admins, the owner nor the agent's person). Elsewhere, on
   * a server with people, it's the ones in this person's inbox, which the core fills with what they
   * may decide. With no people (an older server, or one person's), whoever sees it decides, as before.
   * A lent computer is checked first: with no `you` known, nobody here decides it.
   */
  decidable(you: string | null, inbox: Inbox | null): boolean {
    if (this.account != null) return this.account === you
    if (this.computerOwner != null) return this.computerOwner === you
    if (you == null) return true
    if (inbox == null) return true
    return inbox.approvals.some((a) => a.id === this.id)
  }

  /** The tool's name as words: create_issue → "create issue". */
  get toolWords(): string {
    return this.tool
      .replace(/^mcp__[^_]+__/, '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_\-.]+/g, ' ')
      .toLowerCase()
  }

  copy(p: Partial<ApprovalInit> = {}): Approval {
    return new Approval({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Approval {
    const c = keyed(json)
    return new Approval({
      id: c.need('id', Decodable.string),
      agentId: c.str('agentId', ''),
      conversationId: c.str('conversationId', ''),
      messageId: c.str('messageId', ''),
      connectorId: c.str('connectorId', ''),
      account: c.str('account'),
      connectorName: c.str('connectorName', ''),
      tool: c.str('tool', ''),
      args: c.value('args', {}, dictOf(Decodable.json)),
      why: c.str('why', ''),
      checked: c.str('checked')?.trim() || null,
      sources: approvalSources(c.o.sources),
      highRisk: c.bool('highRisk', false),
      state: c.str('state', 'pending'),
      outcome: c.str('outcome'),
      result: c.str('result'),
      createdAt: c.dbl('createdAt', 0),
      expiresAt: c.dbl('expiresAt', 0),
      requestedBy: c.str('requestedBy'),
      decidedBy: c.str('decidedBy'),
      behalf: c.str('behalf'),
      computerOwner: c.str('computerOwner'),
      canAlways: c.bool('canAlways', true),
    })
  }

  static list: Decodable<Approval[]> = (json) => listOf(Approval)(json)
}

export type RoutineInit = Init<Routine, 'id', 'isTeams'>

export class Routine {
  readonly id: string
  readonly name: string
  readonly agentId: string
  readonly conversationId: string
  readonly prompt: string
  readonly enabled: boolean
  readonly nextAt: number | null
  readonly lastAt: number | null
  readonly schedule: JSON | null
  readonly trigger: JSON | null
  /** "channel": the team's (admins make those); unset or "me": a person's own. */
  readonly scope: string | null
  /** The person a routine of their own belongs to. */
  readonly owner: string | null
  /** Who asked to be told of a channel routine's runs. */
  readonly watchers: string[]
  /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
  readonly raw: Record<string, JSON>

  constructor(f: RoutineInit) {
    this.id = f.id
    this.name = f.name ?? ''
    this.agentId = f.agentId ?? ''
    this.conversationId = f.conversationId ?? ''
    this.prompt = f.prompt ?? ''
    this.enabled = f.enabled ?? false
    this.nextAt = f.nextAt ?? null
    this.lastAt = f.lastAt ?? null
    this.schedule = f.schedule ?? null
    this.trigger = f.trigger ?? null
    this.scope = f.scope ?? null
    this.owner = f.owner ?? null
    this.watchers = f.watchers ?? []
    this.raw = f.raw ?? {}
  }

  get isTeams(): boolean {
    return this.scope === 'channel'
  }

  copy(p: Partial<RoutineInit> = {}): Routine {
    return new Routine({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Routine {
    const c = keyed(json)
    return new Routine({
      id: c.need('id', Decodable.string),
      name: c.str('name', ''),
      agentId: c.str('agentId', ''),
      conversationId: c.str('conversationId', ''),
      prompt: c.str('prompt', ''),
      enabled: c.bool('enabled', false),
      nextAt: c.dbl('nextAt'),
      lastAt: c.dbl('lastAt'),
      schedule: c.maybe('schedule', Decodable.json),
      trigger: c.maybe('trigger', Decodable.json),
      scope: c.str('scope'),
      owner: c.str('owner'),
      watchers: c.strs('watchers'),
      raw: c.o,
    })
  }

  static list: Decodable<Routine[]> = (json) => listOf(Routine)(json)
}

export type MemoryInit = Init<Memory, 'id', 'person' | 'agentScope'>

export class Memory {
  readonly id: string
  readonly text: string
  readonly state: string
  readonly origin: string
  readonly agentId: string | null
  readonly createdAt: number
  /** "person:<id>" (someone's own; "me" on an older server), or an agent's id. */
  readonly scope: string
  readonly confirmedAt: number
  /** An agent's note made in a DM: that DM's person's alone. */
  readonly privateTo: string | null

  constructor(f: MemoryInit) {
    this.id = f.id
    this.text = f.text ?? ''
    this.state = f.state ?? 'active'
    this.origin = f.origin ?? 'me'
    this.agentId = f.agentId ?? null
    this.createdAt = f.createdAt ?? 0
    this.scope = f.scope ?? 'me'
    this.confirmedAt = f.confirmedAt ?? 0
    this.privateTo = f.privateTo ?? null
  }

  /** Whose own memory it is (a person's id), or null when it's an agent's. "me": an older server's one person. */
  get person(): string | null {
    if (this.scope === 'me') return 'me'
    return this.scope.startsWith('person:') ? this.scope.slice('person:'.length) : null
  }

  /** The agent it belongs to, when it's an agent's. */
  get agentScope(): string | null {
    return this.person === null ? this.scope : null
  }

  copy(p: Partial<MemoryInit> = {}): Memory {
    return new Memory({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Memory {
    const c = keyed(json)
    return new Memory({
      id: c.need('id', Decodable.string),
      text: c.str('text', ''),
      state: c.str('state', 'active'),
      origin: c.str('origin', 'me'),
      agentId: c.str('agentId'),
      createdAt: c.dbl('createdAt', 0),
      scope: c.str('scope', 'me'),
      confirmedAt: c.dbl('confirmedAt', 0),
      privateTo: c.str('privateTo'),
    })
  }

  static list: Decodable<Memory[]> = (json) => listOf(Memory)(json)
}

export type ConnectorInit = Init<Connector, 'id'>

export class Connector {
  readonly id: string
  readonly name: string
  readonly status: string
  readonly error: string | null
  readonly kind: string
  readonly url: string | null
  readonly command: string | null
  readonly auth: string
  readonly tools: ConnectorTool[]
  /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
  readonly raw: Record<string, JSON>

  constructor(f: ConnectorInit) {
    this.id = f.id
    this.name = f.name ?? ''
    this.status = f.status ?? ''
    this.error = f.error ?? null
    this.kind = f.kind ?? 'remote'
    this.url = f.url ?? null
    this.command = f.command ?? null
    this.auth = f.auth ?? 'none'
    this.tools = f.tools ?? []
    this.raw = f.raw ?? {}
  }

  copy(p: Partial<ConnectorInit> = {}): Connector {
    return new Connector({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Connector {
    const c = keyed(json)
    const raw = c.o
    const tools = at(raw, 'tools')
    let decoded: ConnectorTool[] | null = null
    if (tools !== undefined) {
      try {
        decoded = ConnectorTool.list(tools)
      } catch (e) {
        if (!(e instanceof DecodingError)) throw e
      }
    }
    return new Connector({
      id: c.need('id', Decodable.string),
      name: c.str('name', ''),
      status: c.str('status', ''),
      error: c.str('error'),
      kind: plain(at(raw, 'kind')) ?? 'remote',
      url: plain(at(raw, 'url')) ?? null,
      command: plain(at(raw, 'command')) ?? null,
      auth: plain(at(raw, 'auth')) ?? 'none',
      tools: decoded ?? [],
      raw,
    })
  }

  static list: Decodable<Connector[]> = (json) => listOf(Connector)(json)
}

export type ConnectorToolInit = Init<ConnectorTool, never, 'id'>

export class ConnectorTool {
  readonly name: string
  readonly description: string
  readonly cls: string
  readonly enabled: boolean
  readonly highRisk: boolean
  readonly isNew: boolean

  constructor(f: ConnectorToolInit = {}) {
    this.name = f.name ?? ''
    this.description = f.description ?? ''
    this.cls = f.cls ?? 'read'
    this.enabled = f.enabled ?? false
    this.highRisk = f.highRisk ?? false
    this.isNew = f.isNew ?? false
  }

  get id(): string {
    return this.name
  }

  copy(p: Partial<ConnectorToolInit> = {}): ConnectorTool {
    return new ConnectorTool({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): ConnectorTool {
    const c = keyed(json)
    return new ConnectorTool({
      name: c.str('name', ''),
      description: c.str('description', ''),
      cls: c.str('cls', 'read'),
      enabled: c.bool('enabled', false),
      highRisk: c.bool('highRisk', false),
      isNew: c.bool('isNew', false),
    })
  }

  static list: Decodable<ConnectorTool[]> = (json) => listOf(ConnectorTool)(json)
}

/** A card's fields are read independently, including before/after values the phone doesn't edit.
 * Keep only the expiry from undo: the server owns previous routines and other rollback data. */
export class Proposal {
  readonly raw: Record<string, JSON>
  readonly id: string | null
  readonly kind: string
  readonly state: string | null
  readonly undoUntil: number
  readonly needs: string[]
  readonly auto: boolean
  readonly reason: string | null
  readonly error: string | null

  constructor(value: JSON) {
    const { undo, ...fields } = obj(value) ?? {}
    this.raw = fields
    this.id = str(fields.id) ?? null
    this.kind = str(fields.kind) ?? ''
    this.state = fields.state == null ? null : str(fields.state) ?? 'unknown'
    this.needs = (arr(fields.needs) ?? []).filter((x): x is string => typeof x === 'string')
    this.undoUntil = num(obj(undo)?.until) ?? 0
    this.auto = fields.auto === true
    this.reason = str(fields.reason) ?? null
    this.error = str(fields.error) ?? null
  }

  static decode(json: JSON): Proposal { return new Proposal(json) }
}

/** A forwarded card is only this index. Its message, sibling cards and DM remain private. */
export class InboxProposal {
  constructor(readonly id: string, readonly index: number, readonly proposal: Proposal, readonly by: string, readonly agentId: string) {}

  static decode(json: JSON): InboxProposal {
    const o = obj(json) ?? {}
    const index = o.index === undefined ? 0 : num(o.index)
    return new InboxProposal(str(o.id) ?? '', index != null && Number.isSafeInteger(index) && index >= 0 ? index : -1,
      Proposal.decode(o.proposal ?? null), str(o.by) ?? '', str(o.agentId) ?? '')
  }
}

export type AgentDraftInit = Init<AgentDraft>

/** An agent the Tuca proposes in its conversation: nothing exists until the person creates it. */
export class AgentDraft {
  readonly supported: boolean
  readonly id: string | null
  readonly auto: boolean
  readonly undoUntil: number
  readonly maxRoutines: number | null
  readonly rehearsal: string | null
  readonly name: string
  readonly role: string
  readonly color: string
  readonly instructions: string
  readonly modelId: string
  readonly effort: string
  readonly web: boolean
  readonly grants: Record<string, string>
  readonly task: string | null
  readonly reason: string | null
  readonly state: string | null
  readonly agentId: string | null

  constructor(f: AgentDraftInit = {}) {
    this.supported = f.supported ?? false
    this.id = f.id ?? null
    this.auto = f.auto ?? false
    this.undoUntil = f.undoUntil ?? 0
    this.maxRoutines = f.maxRoutines ?? null
    this.rehearsal = f.rehearsal ?? null
    this.name = f.name ?? ''
    this.role = f.role ?? ''
    this.color = f.color ?? 'teal'
    this.instructions = f.instructions ?? ''
    this.modelId = f.modelId ?? ''
    this.effort = f.effort ?? 'medium'
    this.web = f.web ?? true
    this.grants = f.grants ?? {}
    this.task = f.task ?? null
    this.reason = f.reason ?? null
    this.state = f.state ?? null
    this.agentId = f.agentId ?? null
  }

  copy(p: Partial<AgentDraftInit> = {}): AgentDraft {
    return new AgentDraft({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static knownGrants(value: JSON | undefined): boolean {
    const grants = obj(value)
    return !!grants && Object.values(grants).every((level) => ['none', 'read', 'read_write'].includes(str(level) ?? ''))
  }

  // Display legacy drafts, but do not offer to create an agent with permissions
  // that the card can't faithfully represent.
  static supports(value: JSON): boolean {
    const a = obj(value)
    return !!a && !!str(a.name)?.trim() && typeof a.instructions === 'string' && typeof a.web === 'boolean' &&
      AgentDraft.knownGrants(a.grants) && (a.state == null || ['created', 'dismissed', 'undone'].includes(str(a.state) ?? ''))
  }

  static decode(json: JSON): AgentDraft {
    const c = keyed(json)
    return new AgentDraft({
      supported: AgentDraft.supports(json),
      id: c.str('id'),
      auto: c.bool('auto', false),
      undoUntil: num(obj(c.o.undo)?.until) ?? 0,
      maxRoutines: c.int('maxRoutines'),
      rehearsal: c.str('rehearsal'),
      name: c.str('name', ''),
      role: c.str('role', ''),
      color: c.str('color', 'teal'),
      instructions: c.str('instructions', ''),
      modelId: c.str('modelId', ''),
      effort: c.str('effort', 'medium'),
      web: c.bool('web', true),
      grants: c.value('grants', {}, dictOf(Decodable.string)),
      task: c.str('task'),
      reason: c.str('reason'),
      state: c.str('state'),
      agentId: c.str('agentId'),
    })
  }

  static list: Decodable<AgentDraft[]> = (json) => listOf(AgentDraft)(json)
}

export type SkillInit = Init<Skill, 'id'>

/** A recipe agents follow for a kind of task. One an agent proposes waits for the person. */
export class Skill {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly body: string
  readonly agents: string[]
  /** active, pending, archived */
  readonly state: string
  readonly replaces: string | null
  readonly proposedBy: string | null
  readonly reason: string | null
  readonly source: string | null
  readonly updatedAt: number

  constructor(f: SkillInit) {
    this.id = f.id
    this.name = f.name ?? ''
    this.description = f.description ?? ''
    this.body = f.body ?? ''
    this.agents = f.agents ?? []
    this.state = f.state ?? 'active'
    this.replaces = f.replaces ?? null
    this.proposedBy = f.proposedBy ?? null
    this.reason = f.reason ?? null
    this.source = f.source ?? null
    this.updatedAt = f.updatedAt ?? 0
  }

  copy(p: Partial<SkillInit> = {}): Skill {
    return new Skill({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Skill {
    const c = keyed(json)
    return new Skill({
      id: c.need('id', Decodable.string),
      name: c.str('name', ''),
      description: c.str('description', ''),
      body: c.str('body', ''),
      agents: c.strs('agents'),
      state: c.str('state', 'active'),
      replaces: c.str('replaces'),
      proposedBy: c.str('proposedBy'),
      reason: c.str('reason'),
      source: c.str('source'),
      updatedAt: c.dbl('updatedAt', 0),
    })
  }

  static list: Decodable<Skill[]> = (json) => listOf(Skill)(json)
}

export type SkillVersionInit = Init<SkillVersion>

export class SkillVersion {
  readonly id: number
  readonly name: string
  readonly description: string
  readonly body: string
  readonly by: string
  readonly at: number

  constructor(f: SkillVersionInit = {}) {
    this.id = f.id ?? 0
    this.name = f.name ?? ''
    this.description = f.description ?? ''
    this.body = f.body ?? ''
    this.by = f.by ?? ''
    this.at = f.at ?? 0
  }

  copy(p: Partial<SkillVersionInit> = {}): SkillVersion {
    return new SkillVersion({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): SkillVersion {
    const c = keyed(json)
    return new SkillVersion({
      id: c.int('id', 0),
      name: c.str('name', ''),
      description: c.str('description', ''),
      body: c.str('body', ''),
      by: c.str('by', ''),
      at: c.dbl('at', 0),
    })
  }

  static list: Decodable<SkillVersion[]> = (json) => listOf(SkillVersion)(json)
}

export type WikiChangeInit = Init<WikiChange, 'id', 'pages'>

/** One change the wiki's curator (or the person) wants to make: pages to write, sections to add, passages to swap. */
export class WikiChange {
  readonly id: string
  readonly at: number
  readonly by: string
  /** pending, applied, refused, conflict, undone */
  readonly state: string
  readonly ops: WikiOp[]
  readonly reason: string | null
  readonly sourceTitle: string | null

  constructor(f: WikiChangeInit) {
    this.id = f.id
    this.at = f.at ?? 0
    this.by = f.by ?? 'auto'
    this.state = f.state ?? 'pending'
    this.ops = f.ops ?? []
    this.reason = f.reason ?? null
    this.sourceTitle = f.sourceTitle ?? null
  }

  /** The pages it touches, each once. */
  get pages(): string[] {
    return [...new Set(this.ops.map((o) => o.page))]
  }

  copy(p: Partial<WikiChangeInit> = {}): WikiChange {
    return new WikiChange({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiChange {
    const c = keyed(json)
    return new WikiChange({
      id: c.need('id', Decodable.string),
      at: c.dbl('at', 0),
      by: c.str('by', 'auto'),
      state: c.str('state', 'pending'),
      ops: c.value('ops', [], WikiOp.list),
      reason: c.str('reason'),
      sourceTitle: plain(at(obj(c.maybe('source', Decodable.json)), 'title')) ?? null,
    })
  }

  static list: Decodable<WikiChange[]> = (json) => listOf(WikiChange)(json)
}

export type WikiOpInit = Init<WikiOp>

export class WikiOp {
  /** create, append, replace */
  readonly op: string
  readonly page: string
  readonly kind: string | null
  readonly section: string | null
  readonly text: string | null
  readonly old: string | null
  readonly new: string | null

  constructor(f: WikiOpInit = {}) {
    this.op = f.op ?? 'create'
    this.page = f.page ?? ''
    this.kind = f.kind ?? null
    this.section = f.section ?? null
    this.text = f.text ?? null
    this.old = f.old ?? null
    this.new = f.new ?? null
  }

  copy(p: Partial<WikiOpInit> = {}): WikiOp {
    return new WikiOp({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiOp {
    const c = keyed(json)
    return new WikiOp({
      op: c.str('op', 'create'),
      page: c.str('page', ''),
      kind: c.str('kind'),
      section: c.str('section'),
      text: c.str('text'),
      old: c.str('old'),
      new: c.str('new'),
    })
  }

  static list: Decodable<WikiOp[]> = (json) => listOf(WikiOp)(json)
}

export type SettingsInit = Init<Settings, never, 'defaultLimit'>

export class Settings {
  readonly workspaceName: string
  readonly theme: string
  /** Everything the server sent, kept so a save sends back the fields the app doesn't show. */
  readonly raw: Record<string, JSON>

  constructor(f: SettingsInit = {}) {
    this.workspaceName = f.workspaceName ?? ''
    this.theme = f.theme ?? 'system'
    this.raw = f.raw ?? {}
  }

  get defaultLimit(): number {
    return num(at(this.raw, 'defaultLimit')) ?? 20_000_000
  }

  copy(p: Partial<SettingsInit> = {}): Settings {
    return new Settings({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Settings {
    const c = keyed(json)
    return new Settings({
      workspaceName: c.str('workspaceName', ''),
      theme: c.str('theme', 'system'),
      raw: c.o,
    })
  }

  static list: Decodable<Settings[]> = (json) => listOf(Settings)(json)
}

export type SnapshotInit = Init<Snapshot>

export class Snapshot {
  readonly since: Record<string, number> | null
  readonly settings: Settings
  readonly agents: Agent[]
  readonly conversations: Conversation[]
  readonly messages: Message[]
  readonly approvals: Approval[]
  readonly routines: Routine[]
  readonly memories: Memory[]
  readonly connectors: Connector[]
  readonly skills: Skill[]
  readonly isolatedComputers: boolean
  readonly artifacts: Artifact[]
  readonly computers: ComputerInfo[]
  readonly browsers: BrowserView[]
  // People (a Tucano with people: src/core/people.ts snapshotFor). An older server sends none of these.
  readonly people: Person[]
  /** Those who left: their names, for what they wrote before. */
  readonly former: Person[]
  /** The person this connection is. */
  readonly you: string | null
  /** The owner hasn't said their name yet. */
  readonly needsName: boolean
  readonly inbox: Inbox | null
  /** Work handed down the tree, open or just ended; none from an older server. */
  readonly asks: Ask[]
  /** This server knows who answers to whom: an older one sends no list at all. */
  readonly org: boolean

  constructor(f: SnapshotInit = {}) {
    this.since = f.since ?? null
    this.settings = f.settings ?? new Settings()
    this.agents = f.agents ?? []
    this.conversations = f.conversations ?? []
    this.messages = f.messages ?? []
    this.approvals = f.approvals ?? []
    this.routines = f.routines ?? []
    this.memories = f.memories ?? []
    this.connectors = f.connectors ?? []
    this.skills = f.skills ?? []
    this.isolatedComputers = f.isolatedComputers ?? false
    this.artifacts = f.artifacts ?? []
    this.computers = f.computers ?? []
    this.browsers = f.browsers ?? []
    this.people = f.people ?? []
    this.former = f.former ?? []
    this.you = f.you ?? null
    this.needsName = f.needsName ?? false
    this.inbox = f.inbox ?? null
    this.asks = f.asks ?? []
    this.org = f.org ?? false
  }

  copy(p: Partial<SnapshotInit> = {}): Snapshot {
    return new Snapshot({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Snapshot {
    const c = keyed(json)
    const bounds = obj(c.maybe('since', Decodable.json))
    return new Snapshot({
      since: bounds ? Object.fromEntries(Object.entries(bounds).filter((pair): pair is [string, number] => typeof pair[1] === 'number')) : null,
      settings: c.value('settings', new Settings(), Settings),
      agents: c.value('agents', [], Agent.list),
      conversations: c.value('conversations', [], Conversation.list),
      messages: c.value('messages', [], Message.list),
      approvals: c.value('approvals', [], Approval.list),
      routines: c.value('routines', [], Routine.list),
      memories: c.value('memories', [], Memory.list),
      connectors: c.value('connectors', [], Connector.list),
      skills: c.value('skills', [], Skill.list),
      isolatedComputers: c.bool('isolatedComputers', false),
      artifacts: c.value('artifacts', [], Artifact.list),
      computers: c.value('computers', [], ComputerInfo.list),
      browsers: c.value('browsers', [], BrowserView.list),
      people: c.value('people', [], Person.list),
      former: c.value('former', [], Person.list),
      you: c.str('you'),
      needsName: c.bool('needsName', false),
      inbox: c.maybe('inbox', Inbox),
      asks: c.value('delegations', [], Ask.list),
      org: c.maybe('delegations', Ask.list) !== null,
    })
  }

  static list: Decodable<Snapshot[]> = (json) => listOf(Snapshot)(json)
}

// people

export type PersonInit = Init<Person, 'id', 'isAdmin' | 'firstName' | 'handle'>

/** Someone with access to the Tucano (never their keys). A desktop has one, its owner. */
export class Person {
  readonly id: string
  readonly name: string
  /** owner | admin | member ("" for someone who left) */
  readonly role: string
  readonly about: string
  /** A member with picked access can never cover for another person. */
  readonly restricted: boolean
  /** Someone answering and approving for them… */
  readonly delegateTo: string | null
  /** …until then. */
  readonly delegateUntil: number | null
  readonly seenAt: number | null
  readonly devices: number | null

  constructor(f: PersonInit) {
    this.id = f.id
    this.name = f.name ?? ''
    this.role = f.role ?? 'member'
    this.about = f.about ?? ''
    this.restricted = f.restricted ?? false
    this.delegateTo = f.delegateTo ?? null
    this.delegateUntil = f.delegateUntil ?? null
    this.seenAt = f.seenAt ?? null
    this.devices = f.devices ?? null
  }

  get isAdmin(): boolean {
    return this.role === 'owner' || this.role === 'admin'
  }

  /** Who covers for them right now, if anyone. */
  covering(now: Date = new Date()): string | null {
    const to = this.delegateTo
    if (to === null) return null
    const until = this.delegateUntil
    if (until === null) return null
    return until > now.getTime() ? to : null
  }

  /** The first name, as a chat shows it. */
  get firstName(): string {
    return this.name.split(' ').find((w) => w.length > 0) ?? this.name
  }

  /** How a message calls them: @ and the first name, plain (src/core/people.ts personHandles). */
  get handle(): string {
    // Without its marks (NFD, then the combining marks out), lowercased; only ASCII is kept below,
    // so a mark that stayed would go anyway.
    const plain = this.name.normalize('NFD').replace(/[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]+/g, '').toLowerCase()
    // Java's \s: ASCII whitespace only.
    for (const w of plain.split(/[ \t\n\x0B\f\r]+/)) {
      let kept = ''
      for (const ch of w) if (/^[A-Za-z0-9_-]$/.test(ch)) kept += ch
      if (kept.length > 0) return kept
    }
    return ''
  }

  copy(p: Partial<PersonInit> = {}): Person {
    return new Person({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Person {
    const c = keyed(json)
    return new Person({
      id: c.need('id', Decodable.string),
      name: c.str('name', ''),
      role: c.str('role', ''),
      about: c.str('about', ''),
      restricted: c.str('role') === 'member' && obj(c.o.access)?.mode === 'picked',
      delegateTo: c.str('delegateTo'),
      delegateUntil: c.dbl('delegateUntil'),
      seenAt: c.dbl('seenAt'),
      devices: c.int('devices'),
    })
  }

  static list: Decodable<Person[]> = (json) => listOf(Person)(json)
}

export type QuestionInit = Init<Question, 'id', 'needsConfirm'>

/**
 * A question an agent asked someone (ask_user). `confirm` "pending": in a DM, a question to someone
 * else waits first for the DM's person to say yes. From someone else's DM it comes without where.
 */
export class Question {
  /** The agent's message that asked it. */
  readonly id: string
  readonly conversationId: string | null
  readonly threadId: string | null
  readonly agentId: string
  readonly text: string
  readonly askedTo: string
  readonly requestedBy: string
  /** pending | yes | no */
  readonly confirm: string | null
  /** open | answered | closed */
  readonly state: string
  readonly deadlineAt: number
  readonly answeredBy: string | null
  readonly createdAt: number
  /** The decisions asked (ask_user's options), when there are any. */
  readonly decisions: Decision[]
  /** What was answered on the card so far. */
  readonly answers: (Answer | null)[] | null

  constructor(f: QuestionInit) {
    this.id = f.id
    this.conversationId = f.conversationId ?? null
    this.threadId = f.threadId ?? null
    this.agentId = f.agentId ?? ''
    this.text = f.text ?? ''
    this.askedTo = f.askedTo ?? ''
    this.requestedBy = f.requestedBy ?? ''
    this.confirm = f.confirm ?? null
    this.state = f.state ?? 'open'
    this.deadlineAt = f.deadlineAt ?? 0
    this.answeredBy = f.answeredBy ?? null
    this.createdAt = f.createdAt ?? 0
    this.decisions = f.decisions ?? []
    this.answers = f.answers ?? null
  }

  /** Waiting for the DM's person to say whether the agent may ask someone else. */
  get needsConfirm(): boolean {
    return this.confirm === 'pending'
  }

  copy(p: Partial<QuestionInit> = {}): Question {
    return new Question({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Question {
    const c = keyed(json)
    return new Question({
      id: c.need('id', Decodable.string),
      conversationId: c.str('conversationId'),
      threadId: c.str('threadId'),
      agentId: c.str('agentId', ''),
      text: c.str('text', ''),
      askedTo: c.str('askedTo', ''),
      requestedBy: c.str('requestedBy', ''),
      confirm: c.str('confirm'),
      state: c.str('state', 'open'),
      deadlineAt: c.dbl('deadlineAt', 0),
      answeredBy: c.str('answeredBy'),
      createdAt: c.dbl('createdAt', 0),
      decisions: c.value('decisions', [], Decision.list),
      answers: c.maybe('answers', Answer.slots),
    })
  }

  static list: Decodable<Question[]> = (json) => listOf(Question)(json)
}

export type InboxInit = Init<Inbox>

/**
 * What waits on this person: approvals they can decide, questions to them, documents to approve, and
 * (admins) what a member asked to apply.
 */
export class Inbox {
  readonly approvals: Approval[]
  readonly questions: Question[]
  /** In a folder that asks for approval, waiting for this person's yes (servers from 0.2.49). */
  readonly documents: WaitingDocument[]
  /** Members' cards waiting for an admin. */
  readonly proposals: InboxProposal[]

  constructor(f: InboxInit = {}) {
    this.approvals = f.approvals ?? []
    this.questions = f.questions ?? []
    this.documents = f.documents ?? []
    this.proposals = f.proposals ?? []
  }

  copy(p: Partial<InboxInit> = {}): Inbox {
    return new Inbox({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Inbox {
    const c = keyed(json)
    return new Inbox({
      approvals: c.value('approvals', [], Approval.list),
      questions: c.value('questions', [], Question.list),
      documents: c.value('documents', [], WaitingDocument.lenientList),
      proposals: (arr(c.o.proposals) ?? []).map(InboxProposal.decode),
    })
  }

  static list: Decodable<Inbox[]> = (json) => listOf(Inbox)(json)
}

export type WaitingDocumentInit = Init<WaitingDocument, 'id', 'agentId' | 'personId' | 'path'>

/**
 * A document an agent (or someone) saved in a folder that asks for approval, waiting for this person:
 * the server's `{ doc, folderPath }`. Its file is served at `doc/<id>/<name>`, signed in.
 */
export class WaitingDocument {
  readonly id: string
  readonly name: string
  /** pdf, markdown, html, csv, text, image, word, sheet… */
  readonly kind: string
  readonly summary: string
  /** The one being approved: a newer one arriving meanwhile is refused, not approved unseen. */
  readonly version: number
  /** "agent:<id>", "person:<id>" or "outside". */
  readonly updatedBy: string
  readonly updatedAt: number
  /** The folder's names from the top down. */
  readonly folder: string[]

  constructor(f: WaitingDocumentInit) {
    this.id = f.id
    this.name = f.name ?? ''
    this.kind = f.kind ?? ''
    this.summary = f.summary ?? ''
    this.version = f.version ?? 1
    this.updatedBy = f.updatedBy ?? ''
    this.updatedAt = f.updatedAt ?? 0
    this.folder = f.folder ?? []
  }

  /** The agent that saved it, when an agent did. */
  get agentId(): string | null {
    return this.updatedBy.startsWith('agent:') ? this.updatedBy.slice('agent:'.length) : null
  }

  /** The person who saved it, when a person did. */
  get personId(): string | null {
    return this.updatedBy.startsWith('person:') ? this.updatedBy.slice('person:'.length) : null
  }

  get path(): string {
    // Java's URLEncoder with "+" as %20: encodeURIComponent, plus the few it leaves that Java encodes.
    return `doc/${this.id}/` + encodeURIComponent(this.name).replace(/[!'()~]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase())
  }

  copy(p: Partial<WaitingDocumentInit> = {}): WaitingDocument {
    return new WaitingDocument({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WaitingDocument {
    const c = keyed(json)
    const d = keyed(c.need('doc', Decodable.json))
    return new WaitingDocument({
      id: d.need('id', Decodable.string),
      name: d.str('name', ''),
      kind: d.str('kind', ''),
      summary: d.str('summary', ''),
      version: d.int('version', 1),
      updatedBy: d.str('updatedBy', ''),
      updatedAt: d.dbl('updatedAt', 0),
      folder: c.strs('folderPath'),
    })
  }

  static list: Decodable<WaitingDocument[]> = (json) => listOf(WaitingDocument)(json)

  /** The list, skipping one that can't be read rather than losing them all. */
  static lenientList: Decodable<WaitingDocument[]> = (json) => {
    if (!Array.isArray(json)) throw new DecodingError('not an array')
    const out: WaitingDocument[] = []
    for (const j of json) {
      try {
        out.push(WaitingDocument.decode(j))
      } catch {}
    }
    return out
  }
}

export type WikiPageInfoInit = Init<WikiPageInfo, never, 'id'>

export class WikiPageInfo {
  readonly title: string
  readonly kind: string
  readonly summary: string
  readonly updatedAt: number

  constructor(f: WikiPageInfoInit = {}) {
    this.title = f.title ?? ''
    this.kind = f.kind ?? ''
    this.summary = f.summary ?? ''
    this.updatedAt = f.updatedAt ?? 0
  }

  get id(): string {
    return this.title
  }

  copy(p: Partial<WikiPageInfoInit> = {}): WikiPageInfo {
    return new WikiPageInfo({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiPageInfo {
    const c = keyed(json)
    return new WikiPageInfo({ title: c.str('title', ''), kind: c.str('kind', ''), summary: c.str('summary', ''), updatedAt: c.dbl('updatedAt', 0) })
  }

  static list: Decodable<WikiPageInfo[]> = (json) => listOf(WikiPageInfo)(json)
}

export type WikiPageInit = Init<WikiPage>

export class WikiPage {
  readonly title: string
  readonly kind: string
  readonly body: string
  readonly links: string[]
  readonly missing: string[]
  readonly backlinks: string[]
  readonly updatedAt: number
  /** Of the page as read: a save on an older copy is refused. */
  readonly hash: string

  constructor(f: WikiPageInit = {}) {
    this.title = f.title ?? ''
    this.kind = f.kind ?? ''
    this.body = f.body ?? ''
    this.links = f.links ?? []
    this.missing = f.missing ?? []
    this.backlinks = f.backlinks ?? []
    this.updatedAt = f.updatedAt ?? 0
    this.hash = f.hash ?? ''
  }

  copy(p: Partial<WikiPageInit> = {}): WikiPage {
    return new WikiPage({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiPage {
    const c = keyed(json)
    return new WikiPage({
      title: c.str('title', ''),
      kind: c.str('kind', ''),
      body: c.str('body', ''),
      links: c.strs('links'),
      missing: c.strs('missing'),
      backlinks: c.strs('backlinks'),
      updatedAt: c.dbl('updatedAt', 0),
      hash: c.str('hash', ''),
    })
  }

  static list: Decodable<WikiPage[]> = (json) => listOf(WikiPage)(json)
}

export type WikiIndexInit = Init<WikiIndex>

export class WikiIndex {
  readonly pages: WikiPageInfo[]
  readonly kinds: string[]
  readonly pending: number

  constructor(f: WikiIndexInit = {}) {
    this.pages = f.pages ?? []
    this.kinds = f.kinds ?? []
    this.pending = f.pending ?? 0
  }

  copy(p: Partial<WikiIndexInit> = {}): WikiIndex {
    return new WikiIndex({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiIndex {
    const c = keyed(json)
    return new WikiIndex({ pages: c.value('pages', [], WikiPageInfo.list), kinds: c.strs('kinds'), pending: c.int('pending', 0) })
  }

  static list: Decodable<WikiIndex[]> = (json) => listOf(WikiIndex)(json)
}

export type WikiHitInit = Init<WikiHit, never, 'id'>

export class WikiHit {
  readonly title: string
  readonly kind: string
  readonly snippet: string

  constructor(f: WikiHitInit = {}) {
    this.title = f.title ?? ''
    this.kind = f.kind ?? ''
    this.snippet = f.snippet ?? ''
  }

  get id(): string {
    return this.title
  }

  copy(p: Partial<WikiHitInit> = {}): WikiHit {
    return new WikiHit({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiHit {
    const c = keyed(json)
    return new WikiHit({ title: c.str('title', ''), kind: c.str('kind', ''), snippet: c.str('snippet', '') })
  }

  static list: Decodable<WikiHit[]> = (json) => listOf(WikiHit)(json)
}

// What agents made, their computers and browsers. These (to the end of the file) read as Swift's
// synthesized Decodable does: the fields without a default must be there, and one that's there
// must be of its type.

export type ArtifactInit = Init<Artifact, 'id' | 'name', 'path'>

/** A file an agent showed in the chat: served by the server at /artifact/<id>/<name>. */
export class Artifact {
  readonly id: string
  readonly agentId: string | null
  readonly conversationId: string | null
  readonly messageId: string | null
  /** image, video, markdown, html, pdf, csv, text, file */
  readonly kind: string | null
  readonly name: string
  readonly title: string | null
  readonly size: number | null
  readonly createdAt: number | null

  constructor(f: ArtifactInit) {
    this.id = f.id
    this.agentId = f.agentId ?? null
    this.conversationId = f.conversationId ?? null
    this.messageId = f.messageId ?? null
    this.kind = f.kind ?? null
    this.name = f.name
    this.title = f.title ?? null
    this.size = f.size ?? null
    this.createdAt = f.createdAt ?? null
  }

  get path(): string {
    return `artifact/${this.id}/` + percentEncode(this.name, (c) => c !== '/' && isUrlPathAllowed(c))
  }

  copy(p: Partial<ArtifactInit> = {}): Artifact {
    return new Artifact({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Artifact {
    const c = keyed(json, true)
    return new Artifact({
      id: c.need('id', Decodable.string),
      agentId: c.str('agentId'),
      conversationId: c.str('conversationId'),
      messageId: c.str('messageId'),
      kind: c.str('kind'),
      name: c.need('name', Decodable.string),
      title: c.str('title'),
      size: c.dbl('size'),
      createdAt: c.dbl('createdAt'),
    })
  }

  static list: Decodable<Artifact[]> = (json) => listOf(Artifact)(json)
}

export type ServiceInit = Init<Service, 'name' | 'port'>

export class Service {
  readonly name: string
  readonly command: string | null
  readonly port: number
  readonly url: string | null
  readonly running: boolean | null

  constructor(f: ServiceInit) {
    this.name = f.name
    this.command = f.command ?? null
    this.port = f.port
    this.url = f.url ?? null
    this.running = f.running ?? null
  }

  copy(p: Partial<ServiceInit> = {}): Service {
    return new Service({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Service {
    const c = keyed(json, true)
    return new Service({ name: c.need('name', Decodable.string), command: c.str('command'), port: c.need('port', Decodable.int), url: c.str('url'), running: c.bool('running') })
  }

  static list: Decodable<Service[]> = (json) => listOf(Service)(json)
}

export type ComputerInfoInit = Init<ComputerInfo, 'agentId'>

/** An agent's computer: its state and the services (sites, apps) it has running. */
export class ComputerInfo {
  readonly agentId: string
  readonly state: string | null
  readonly detail: string | null
  readonly services: Service[] | null
  readonly kind: string | null

  constructor(f: ComputerInfoInit) {
    this.agentId = f.agentId
    this.state = f.state ?? null
    this.detail = f.detail ?? null
    this.services = f.services ?? null
    this.kind = f.kind ?? null
  }

  copy(p: Partial<ComputerInfoInit> = {}): ComputerInfo {
    return new ComputerInfo({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): ComputerInfo {
    const c = keyed(json, true)
    return new ComputerInfo({
      agentId: c.need('agentId', Decodable.string),
      state: c.str('state'),
      detail: c.str('detail'),
      services: c.maybe('services', Service.list),
      kind: c.str('kind'),
    })
  }

  static list: Decodable<ComputerInfo[]> = (json) => listOf(ComputerInfo)(json)
}

export type BrowserViewInit = Init<BrowserView, 'agentId'>

/** An agent's browser, as the server sees it: its page now (a picture), what it's doing, whether I took it over. */
export class BrowserView {
  readonly agentId: string
  readonly url: string | null
  readonly title: string | null
  /** data:image/jpeg */
  readonly frame: string | null
  readonly shown: boolean | null
  readonly doing: BrowserView.Doing | null
  readonly at: number | null

  constructor(f: BrowserViewInit) {
    this.agentId = f.agentId
    this.url = f.url ?? null
    this.title = f.title ?? null
    this.frame = f.frame ?? null
    this.shown = f.shown ?? null
    this.doing = f.doing ?? null
    this.at = f.at ?? null
  }

  copy(p: Partial<BrowserViewInit> = {}): BrowserView {
    return new BrowserView({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): BrowserView {
    const c = keyed(json, true)
    return new BrowserView({
      agentId: c.need('agentId', Decodable.string),
      url: c.str('url'),
      title: c.str('title'),
      frame: c.str('frame'),
      shown: c.bool('shown'),
      doing: c.maybe('doing', BrowserView.Doing),
      at: c.dbl('at'),
    })
  }

  static list: Decodable<BrowserView[]> = (json) => listOf(BrowserView)(json)
}

export namespace BrowserView {
  export class Doing {
    readonly label: string | null
    readonly detail: string | null

    constructor(f: Init<Doing> = {}) {
      this.label = f.label ?? null
      this.detail = f.detail ?? null
    }

    copy(p: Partial<Init<Doing>> = {}): Doing {
      return new Doing({ ...this, ...p })
    }

    equals(other: unknown): boolean {
      return deepEqual(this, other)
    }

    static decode(json: JSON): Doing {
      const c = keyed(json, true)
      return new Doing({ label: c.str('label'), detail: c.str('detail') })
    }

    static list: Decodable<Doing[]> = (json) => listOf(Doing)(json)
  }
}

// usage

export type UsageReportInit = Init<UsageReport>

export class UsageReport {
  readonly total: number | null // counted for limits: cache reads weigh 0.1
  readonly raw: number | null // every token; missing from servers before it
  readonly cacheRead: number | null
  readonly replies: number | null
  readonly apiUsd: number | null
  readonly avgMs: number | null
  readonly lastMonth: number | null
  readonly lastMonthRaw: number | null
  readonly daysInMonth: number | null
  readonly days: Record<string, number>[] | null
  readonly who: UsageReport.Who[] | null
  readonly models: UsageReport.ModelUse[] | null

  constructor(f: UsageReportInit = {}) {
    this.total = f.total ?? null
    this.raw = f.raw ?? null
    this.cacheRead = f.cacheRead ?? null
    this.replies = f.replies ?? null
    this.apiUsd = f.apiUsd ?? null
    this.avgMs = f.avgMs ?? null
    this.lastMonth = f.lastMonth ?? null
    this.lastMonthRaw = f.lastMonthRaw ?? null
    this.daysInMonth = f.daysInMonth ?? null
    this.days = f.days ?? null
    this.who = f.who ?? null
    this.models = f.models ?? null
  }

  copy(p: Partial<UsageReportInit> = {}): UsageReport {
    return new UsageReport({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): UsageReport {
    const c = keyed(json, true)
    return new UsageReport({
      total: c.dbl('total'),
      raw: c.dbl('raw'),
      cacheRead: c.dbl('cacheRead'),
      replies: c.dbl('replies'),
      apiUsd: c.dbl('apiUsd'),
      avgMs: c.dbl('avgMs'),
      lastMonth: c.dbl('lastMonth'),
      lastMonthRaw: c.dbl('lastMonthRaw'),
      daysInMonth: c.int('daysInMonth'),
      days: c.maybe('days', listOf(dictOf(Decodable.double))),
      who: c.maybe('who', UsageReport.Who.list),
      models: c.maybe('models', UsageReport.ModelUse.list),
    })
  }

  /** The month in every token, as the CLI counts them; a server from before `raw` sends only the weighted total. */
  get month(): number {
    return this.raw ?? this.total ?? 0
  }

  /** The same stretch of last month, counted like `month`. */
  get monthBefore(): number | null {
    return this.raw != null ? this.lastMonthRaw : this.lastMonth
  }

  /** Of `month`, the percent re-read from the cache; null from a server from before `raw`. */
  get cacheShare(): number | null {
    return this.raw != null && this.cacheRead != null && this.month > 0 ? Math.round((this.cacheRead / this.month) * 100) : null
  }

  static list: Decodable<UsageReport[]> = (json) => listOf(UsageReport)(json)
}

export namespace UsageReport {
  export class Who {
    readonly id: string
    readonly tokens: number
    readonly replies: number | null
    readonly avgMs: number | null

    constructor(f: Init<Who, 'id' | 'tokens'>) {
      this.id = f.id
      this.tokens = f.tokens
      this.replies = f.replies ?? null
      this.avgMs = f.avgMs ?? null
    }

    copy(p: Partial<Init<Who, 'id' | 'tokens'>> = {}): Who {
      return new Who({ ...this, ...p })
    }

    equals(other: unknown): boolean {
      return deepEqual(this, other)
    }

    static decode(json: JSON): Who {
      const c = keyed(json, true)
      return new Who({ id: c.need('id', Decodable.string), tokens: c.need('tokens', Decodable.double), replies: c.dbl('replies'), avgMs: c.dbl('avgMs') })
    }

    static list: Decodable<Who[]> = (json) => listOf(Who)(json)
  }

  export class ModelUse {
    readonly model: string
    readonly engine: string | null
    readonly tokens: number

    constructor(f: Init<ModelUse, 'model' | 'tokens'>) {
      this.model = f.model
      this.engine = f.engine ?? null
      this.tokens = f.tokens
    }

    copy(p: Partial<Init<ModelUse, 'model' | 'tokens'>> = {}): ModelUse {
      return new ModelUse({ ...this, ...p })
    }

    equals(other: unknown): boolean {
      return deepEqual(this, other)
    }

    static decode(json: JSON): ModelUse {
      const c = keyed(json, true)
      return new ModelUse({ model: c.need('model', Decodable.string), engine: c.str('engine'), tokens: c.need('tokens', Decodable.double) })
    }

    static list: Decodable<ModelUse[]> = (json) => listOf(ModelUse)(json)
  }
}

// the wiki, beyond its pages

export type WikiVersionInit = Init<WikiVersion, 'id' | 'at'>

export class WikiVersion {
  readonly id: number
  readonly title: string | null
  readonly at: number
  readonly by: string | null
  /** create, edit, delete */
  readonly action: string | null
  readonly after: string | null
  readonly reason: string | null

  constructor(f: WikiVersionInit) {
    this.id = f.id
    this.title = f.title ?? null
    this.at = f.at
    this.by = f.by ?? null
    this.action = f.action ?? null
    this.after = f.after ?? null
    this.reason = f.reason ?? null
  }

  copy(p: Partial<WikiVersionInit> = {}): WikiVersion {
    return new WikiVersion({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiVersion {
    const c = keyed(json, true)
    return new WikiVersion({
      id: c.need('id', Decodable.int),
      title: c.str('title'),
      at: c.need('at', Decodable.double),
      by: c.str('by'),
      action: c.str('action'),
      after: c.str('after'),
      reason: c.str('reason'),
    })
  }

  static list: Decodable<WikiVersion[]> = (json) => listOf(WikiVersion)(json)
}

export type WikiSourceInit = Init<WikiSource, 'id'>

export class WikiSource {
  readonly id: string
  readonly title: string | null
  /** conversation, message, note, file, link */
  readonly kind: string | null
  /** reading, done, failed */
  readonly status: string | null
  readonly error: string | null
  readonly changes: number | null
  readonly addedAt: number | null

  constructor(f: WikiSourceInit) {
    this.id = f.id
    this.title = f.title ?? null
    this.kind = f.kind ?? null
    this.status = f.status ?? null
    this.error = f.error ?? null
    this.changes = f.changes ?? null
    this.addedAt = f.addedAt ?? null
  }

  copy(p: Partial<WikiSourceInit> = {}): WikiSource {
    return new WikiSource({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiSource {
    const c = keyed(json, true)
    return new WikiSource({
      id: c.need('id', Decodable.string),
      title: c.str('title'),
      kind: c.str('kind'),
      status: c.str('status'),
      error: c.str('error'),
      changes: c.int('changes'),
      addedAt: c.dbl('addedAt'),
    })
  }

  static list: Decodable<WikiSource[]> = (json) => listOf(WikiSource)(json)
}

export type WikiFindingInit = Init<WikiFinding, 'id'>

export class WikiFinding {
  readonly id: string
  readonly kind: string | null
  readonly pages: string[] | null
  readonly text: string | null
  readonly change: WikiChange | null

  constructor(f: WikiFindingInit) {
    this.id = f.id
    this.kind = f.kind ?? null
    this.pages = f.pages ?? null
    this.text = f.text ?? null
    this.change = f.change ?? null
  }

  copy(p: Partial<WikiFindingInit> = {}): WikiFinding {
    return new WikiFinding({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiFinding {
    const c = keyed(json, true)
    return new WikiFinding({
      id: c.need('id', Decodable.string),
      kind: c.str('kind'),
      pages: c.maybe('pages', listOf(Decodable.string)),
      text: c.str('text'),
      change: c.maybe('change', WikiChange),
    })
  }

  static list: Decodable<WikiFinding[]> = (json) => listOf(WikiFinding)(json)
}

export type WikiReviewInit = Init<WikiReview>

export class WikiReview {
  readonly at: number | null
  readonly running: boolean | null
  readonly error: string | null
  readonly findings: WikiFinding[] | null

  constructor(f: WikiReviewInit = {}) {
    this.at = f.at ?? null
    this.running = f.running ?? null
    this.error = f.error ?? null
    this.findings = f.findings ?? null
  }

  copy(p: Partial<WikiReviewInit> = {}): WikiReview {
    return new WikiReview({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): WikiReview {
    const c = keyed(json, true)
    return new WikiReview({ at: c.dbl('at'), running: c.bool('running'), error: c.str('error'), findings: c.maybe('findings', WikiFinding.list) })
  }

  static list: Decodable<WikiReview[]> = (json) => listOf(WikiReview)(json)
}

// from the server's own Claude Code and Codex

export type LocalSkillInit = Init<LocalSkill, 'source' | 'name', 'id'>

export class LocalSkill {
  readonly source: string
  readonly name: string
  readonly description: string | null
  readonly origin: string | null

  constructor(f: LocalSkillInit) {
    this.source = f.source
    this.name = f.name
    this.description = f.description ?? null
    this.origin = f.origin ?? null
  }

  get id(): string {
    return this.source
  }

  copy(p: Partial<LocalSkillInit> = {}): LocalSkill {
    return new LocalSkill({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): LocalSkill {
    const c = keyed(json, true)
    return new LocalSkill({ source: c.need('source', Decodable.string), name: c.need('name', Decodable.string), description: c.str('description'), origin: c.str('origin') })
  }

  static list: Decodable<LocalSkill[]> = (json) => listOf(LocalSkill)(json)
}

export type HarnessMcpInit = Init<HarnessMcp, 'key' | 'name', 'id'>

export class HarnessMcp {
  readonly key: string
  readonly name: string
  readonly kind: string | null
  readonly address: string | null
  readonly harnesses: string[] | null
  readonly missing: string[] | null
  readonly added: boolean | null

  constructor(f: HarnessMcpInit) {
    this.key = f.key
    this.name = f.name
    this.kind = f.kind ?? null
    this.address = f.address ?? null
    this.harnesses = f.harnesses ?? null
    this.missing = f.missing ?? null
    this.added = f.added ?? null
  }

  get id(): string {
    return this.key
  }

  copy(p: Partial<HarnessMcpInit> = {}): HarnessMcp {
    return new HarnessMcp({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): HarnessMcp {
    const c = keyed(json, true)
    return new HarnessMcp({
      key: c.need('key', Decodable.string),
      name: c.need('name', Decodable.string),
      kind: c.str('kind'),
      address: c.str('address'),
      harnesses: c.maybe('harnesses', listOf(Decodable.string)),
      missing: c.maybe('missing', listOf(Decodable.string)),
      added: c.bool('added'),
    })
  }

  static list: Decodable<HarnessMcp[]> = (json) => listOf(HarnessMcp)(json)
}

export type AccountInit = Init<Account, 'id' | 'engine' | 'name'>

export class Account {
  readonly id: string
  readonly engine: string
  readonly name: string
  readonly loggedIn: boolean | null
  readonly detail: string | null

  constructor(f: AccountInit) {
    this.id = f.id
    this.engine = f.engine
    this.name = f.name
    this.loggedIn = f.loggedIn ?? null
    this.detail = f.detail ?? null
  }

  copy(p: Partial<AccountInit> = {}): Account {
    return new Account({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): Account {
    const c = keyed(json, true)
    return new Account({ id: c.need('id', Decodable.string), engine: c.need('engine', Decodable.string), name: c.need('name', Decodable.string), loggedIn: c.bool('loggedIn'), detail: c.str('detail') })
  }

  static list: Decodable<Account[]> = (json) => listOf(Account)(json)
}

export type LoginScreenInit = Init<LoginScreen, 'id' | 'engine' | 'lines' | 'state'>

/**
 * A harness's sign-in running in the server's own terminal (loginEngine with screen): its screen as
 * text, the page to open and the code to type there.
 */
export class LoginScreen {
  readonly id: string
  readonly engine: string
  readonly account: string | null
  readonly lines: string[]
  readonly url: string | null
  readonly code: string | null
  readonly hint: string | null
  /** running, done, failed, cancelled */
  readonly state: string
  readonly error: string | null

  constructor(f: LoginScreenInit) {
    this.id = f.id
    this.engine = f.engine
    this.account = f.account ?? null
    this.lines = f.lines
    this.url = f.url ?? null
    this.code = f.code ?? null
    this.hint = f.hint ?? null
    this.state = f.state
    this.error = f.error ?? null
  }

  copy(p: Partial<LoginScreenInit> = {}): LoginScreen {
    return new LoginScreen({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): LoginScreen {
    const c = keyed(json, true)
    return new LoginScreen({
      id: c.need('id', Decodable.string),
      engine: c.need('engine', Decodable.string),
      account: c.str('account'),
      lines: c.need('lines', listOf(Decodable.string)),
      url: c.str('url'),
      code: c.str('code'),
      hint: c.str('hint'),
      state: c.need('state', Decodable.string),
      error: c.str('error'),
    })
  }

  static list: Decodable<LoginScreen[]> = (json) => listOf(LoginScreen)(json)
}

export type EngineStatusInit = Init<EngineStatus>

export class EngineStatus {
  readonly installed: boolean | null
  readonly loggedIn: boolean | null
  readonly version: string | null
  readonly account: string | null
  readonly warning: string | null

  constructor(f: EngineStatusInit = {}) {
    this.installed = f.installed ?? null
    this.loggedIn = f.loggedIn ?? null
    this.version = f.version ?? null
    this.account = f.account ?? null
    this.warning = f.warning ?? null
  }

  copy(p: Partial<EngineStatusInit> = {}): EngineStatus {
    return new EngineStatus({ ...this, ...p })
  }

  equals(other: unknown): boolean {
    return deepEqual(this, other)
  }

  static decode(json: JSON): EngineStatus {
    const c = keyed(json, true)
    return new EngineStatus({ installed: c.bool('installed'), loggedIn: c.bool('loggedIn'), version: c.str('version'), account: c.str('account'), warning: c.str('warning') })
  }

  static list: Decodable<EngineStatus[]> = (json) => listOf(EngineStatus)(json)
}

// Percent-encoding, as Foundation's addingPercentEncoding(withAllowedCharacters:).

/** CharacterSet.urlPathAllowed: ASCII letters and digits, and !$&'()*+,-./:;=@_~ */
export function isUrlPathAllowed(c: string): boolean {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || "!$&'()*+,-./:;=@_~".includes(c)
}

/** A code point as UTF-8 (a lone surrogate as Java writes it: "?"). */
export function utf8Bytes(cp: number): number[] {
  if (cp >= 0xd800 && cp <= 0xdfff) return [0x3f]
  if (cp < 0x80) return [cp]
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 63)]
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)]
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)]
}

/** A string as UTF-8 bytes. */
export function utf8Encode(s: string): Uint8Array {
  const out: number[] = []
  for (const ch of s) for (const b of utf8Bytes(ch.codePointAt(0)!)) out.push(b)
  return Uint8Array.from(out)
}

/** UTF-8 bytes as a string; what isn't UTF-8 becomes U+FFFD, as Java decodes it. */
export function utf8Decode(bytes: Uint8Array): string {
  let out = ''
  let i = 0
  const n = bytes.length
  while (i < n) {
    const b = bytes[i]
    let need = 0
    let cp = 0
    let min = 0
    if (b < 0x80) {
      out += String.fromCharCode(b)
      i++
      continue
    } else if (b >= 0xc2 && b <= 0xdf) {
      need = 1; cp = b & 0x1f; min = 0x80
    } else if (b >= 0xe0 && b <= 0xef) {
      need = 2; cp = b & 0x0f; min = 0x800
    } else if (b >= 0xf0 && b <= 0xf4) {
      need = 3; cp = b & 0x07; min = 0x10000
    } else {
      out += '�'
      i++
      continue
    }
    let j = 1
    for (; j <= need; j++) {
      const c = i + j < n ? bytes[i + j] : -1
      if (c < 0 || (c & 0xc0) !== 0x80) break
      cp = (cp << 6) | (c & 0x3f)
    }
    if (j <= need || cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '�'
      i += Math.max(1, j)
      continue
    }
    out += String.fromCodePoint(cp)
    i += need + 1
  }
  return out
}

export function percentEncode(s: string, allowed: (c: string) => boolean): string {
  let out = ''
  for (const ch of s) {
    const cp = ch.codePointAt(0)!
    if (cp < 128 && allowed(ch)) {
      out += ch
      continue
    }
    for (const b of utf8Bytes(cp)) out += '%' + b.toString(16).toUpperCase().padStart(2, '0')
  }
  return out
}
