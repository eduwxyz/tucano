/**
 * Deterministic offline queue for voice messages on flaky 4G links plus scoped SSE cursor tracking.
 *
 * Pure TypeScript 1:1 mirror of `mobile/ios/Core/Sources/TucanoCore/VoiceSessionQueue.swift`.
 * No React Native or Expo imports so tests run directly under Node/Vitest.
 */

export type VoiceQueueItemStatus = 'pending' | 'sending' | 'delivered' | 'failed' | 'cancelled'
export type VoiceSendFailureKind = 'transient' | 'permanent'

export type VoiceQueueErrorCode =
  | 'empty_server_id'
  | 'empty_text'
  | 'missing_target'
  | 'invalid_client_message_id'
  | 'same_client_message_id'
  | 'queue_full'
  | 'item_not_found'
  | 'invalid_transition'

export class VoiceQueueError extends Error {
  readonly code: VoiceQueueErrorCode

  constructor(code: VoiceQueueErrorCode) {
    super(code)
    this.name = 'VoiceQueueError'
    this.code = code
  }
}

export interface VoiceQueueConfigFields {
  maxItems?: number
  maxAttempts?: number
  baseBackoffMs?: number
  maxBackoffMs?: number
  itemTtlMs?: number
}

export interface VoiceQueueConfig {
  maxItems: number
  maxAttempts: number
  baseBackoffMs: number
  maxBackoffMs: number
  itemTtlMs: number
}

export const DEFAULT_VOICE_QUEUE_CONFIG: Readonly<VoiceQueueConfig> = {
  maxItems: 50,
  maxAttempts: 5,
  baseBackoffMs: 1_000,
  maxBackoffMs: 30_000,
  itemTtlMs: 24 * 60 * 60 * 1_000,
}

export function normalizeVoiceQueueConfig(config: VoiceQueueConfigFields = {}): VoiceQueueConfig {
  return {
    maxItems: config.maxItems ?? DEFAULT_VOICE_QUEUE_CONFIG.maxItems,
    maxAttempts: config.maxAttempts ?? DEFAULT_VOICE_QUEUE_CONFIG.maxAttempts,
    baseBackoffMs: config.baseBackoffMs ?? DEFAULT_VOICE_QUEUE_CONFIG.baseBackoffMs,
    maxBackoffMs: config.maxBackoffMs ?? DEFAULT_VOICE_QUEUE_CONFIG.maxBackoffMs,
    itemTtlMs: config.itemTtlMs ?? DEFAULT_VOICE_QUEUE_CONFIG.itemTtlMs,
  }
}

export function computeBackoffMs(config: VoiceQueueConfig, attempt: number): number {
  if (attempt <= 0 || config.baseBackoffMs <= 0 || config.maxBackoffMs <= 0) return 0
  let delay = Math.min(config.baseBackoffMs, config.maxBackoffMs)
  let remaining = attempt - 1
  while (remaining > 0 && delay < config.maxBackoffMs) {
    if (delay > Math.floor(config.maxBackoffMs / 2)) {
      delay = config.maxBackoffMs
    } else {
      delay *= 2
    }
    remaining -= 1
  }
  return Math.min(delay, config.maxBackoffMs)
}

export function isTerminalStatus(status: VoiceQueueItemStatus): boolean {
  return status === 'delivered' || status === 'failed' || status === 'cancelled'
}

const PERMANENT_ERROR_CODES = new Set([
  'archived',
  'invalid',
  'invalid_request',
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'validation_error',
  'invalid_client_message_id',
  'too_large',
  'unsupported',
])

export function classifyVoiceSendFailure(httpStatus: number | null | undefined, errorCode?: string | null): VoiceSendFailureKind {
  if (typeof errorCode === 'string') {
    const normalized = errorCode.trim().toLowerCase()
    if (PERMANENT_ERROR_CODES.has(normalized)) return 'permanent'
  }
  if (httpStatus === null || httpStatus === undefined) return 'transient'
  if (httpStatus === 408 || httpStatus === 425 || httpStatus === 429 || (httpStatus >= 500 && httpStatus <= 599)) {
    return 'transient'
  }
  if (httpStatus >= 400 && httpStatus <= 499) {
    return 'permanent'
  }
  return 'transient'
}

export interface VoiceQueueItem {
  clientMessageId: string
  serverId: string
  conversationId: string | null
  agentId: string | null
  text: string
  createdAtMs: number
  updatedAtMs: number
  attempts: number
  nextAttemptAtMs: number
  status: VoiceQueueItemStatus
  serverMessageId: string | null
  deduplicated: boolean
  lastError: string | null
}

export interface VoiceSseCursorState {
  serverId: string
  accountKey: string
  lastEventId: string | null
  epoch: string | null
  updatedAtMs: number
}

export interface VoiceSessionSnapshot {
  version: number
  items: VoiceQueueItem[]
  cursors: Record<string, VoiceSseCursorState>
}

export const VOICE_SESSION_SNAPSHOT_VERSION = 1

const CLIENT_MESSAGE_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/
const SSE_EVENT_ID_RE = /^([0-9a-fA-F]{12}):([0-9]+)$/

export function isValidClientMessageId(id: string): boolean {
  return CLIENT_MESSAGE_ID_RE.test(id)
}

function sanitizeIdPart(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._:-]/g, '')
}

export function makeClientMessageId(prefix = 'v', seed?: string): string {
  const cleanPrefix = sanitizeIdPart(prefix) || 'v'
  const cleanSeed = seed !== undefined ? sanitizeIdPart(seed) : ''
  const suffix = cleanSeed || generateUuidV4()
  return `${cleanPrefix}-${suffix}`.slice(0, 128)
}

function generateUuidV4(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c?.randomUUID) return c.randomUUID().toLowerCase()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0
    const v = ch === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function parseSseEventId(id: string): { epoch: string; seq: number } | null {
  const match = SSE_EVENT_ID_RE.exec(id)
  if (!match) return null
  const seq = Number(match[2])
  if (!Number.isSafeInteger(seq) || seq < 0) return null
  return { epoch: match[1].toLowerCase(), seq }
}

function utf8ByteLength(s: string): number {
  let bytes = 0
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code <= 0x7f) bytes += 1
    else if (code <= 0x7ff) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      i += 1
    } else bytes += 3
  }
  return bytes
}

export function scopeKey(serverId: string, accountKey: string): string {
  return `${utf8ByteLength(serverId)}:${serverId}|${accountKey}`
}

function itemKey(serverId: string, clientMessageId: string): string {
  return `${utf8ByteLength(serverId)}:${serverId}|${clientMessageId}`
}

function compareItems(a: VoiceQueueItem, b: VoiceQueueItem): number {
  if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs
  return a.clientMessageId < b.clientMessageId ? -1 : a.clientMessageId > b.clientMessageId ? 1 : 0
}

function cloneItem(item: VoiceQueueItem): VoiceQueueItem {
  return { ...item }
}

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

export class VoiceSessionQueue {
  readonly config: VoiceQueueConfig
  private itemsByKey = new Map<string, VoiceQueueItem>()
  private cursorsByKey = new Map<string, VoiceSseCursorState>()

  static readonly isValidClientMessageId = isValidClientMessageId
  static readonly makeClientMessageId = makeClientMessageId
  static readonly parseSseEventId = parseSseEventId
  static readonly scopeKey = scopeKey
  static readonly classifyFailure = classifyVoiceSendFailure

  constructor(config: VoiceQueueConfigFields = {}, snapshot?: Partial<VoiceSessionSnapshot>) {
    this.config = normalizeVoiceQueueConfig(config)
    if (snapshot) {
      for (const rawItem of snapshot.items ?? []) {
        const createdAt = rawItem.createdAtMs
        const item: VoiceQueueItem = {
          clientMessageId: rawItem.clientMessageId,
          serverId: rawItem.serverId,
          conversationId: rawItem.conversationId ?? null,
          agentId: rawItem.agentId ?? null,
          text: rawItem.text,
          createdAtMs: createdAt,
          updatedAtMs: rawItem.updatedAtMs ?? createdAt,
          attempts: rawItem.attempts ?? 0,
          nextAttemptAtMs: rawItem.nextAttemptAtMs ?? createdAt,
          status: rawItem.status ?? 'pending',
          serverMessageId: rawItem.serverMessageId ?? null,
          deduplicated: rawItem.deduplicated ?? false,
          lastError: rawItem.lastError ?? null,
        }
        this.itemsByKey.set(itemKey(item.serverId, item.clientMessageId), item)
      }
      for (const state of Object.values(snapshot.cursors ?? {})) {
        this.cursorsByKey.set(scopeKey(state.serverId, state.accountKey), {
          serverId: state.serverId,
          accountKey: state.accountKey,
          lastEventId: state.lastEventId ?? null,
          epoch: state.epoch ?? null,
          updatedAtMs: state.updatedAtMs ?? 0,
        })
      }
    }
  }

  get allItems(): VoiceQueueItem[] {
    return Array.from(this.itemsByKey.values()).sort(compareItems).map(cloneItem)
  }

  item(clientMessageId: string, serverId?: string): VoiceQueueItem | null {
    const key = this.resolveItemKey(clientMessageId, serverId)
    if (!key) return null
    const found = this.itemsByKey.get(key)
    return found ? cloneItem(found) : null
  }

  dueItems(serverId: string, nowMs: number): VoiceQueueItem[] {
    return Array.from(this.itemsByKey.values())
      .filter((item) => item.serverId === serverId && item.status === 'pending' && item.nextAttemptAtMs <= nowMs)
      .sort(compareItems)
      .map(cloneItem)
  }

  enqueue(input: {
    serverId: string
    conversationId?: string | null
    agentId?: string | null
    text: string
    clientMessageId: string
    nowMs: number
  }): VoiceQueueItem {
    const cleanServerId = input.serverId.trim()
    if (cleanServerId.length === 0) throw new VoiceQueueError('empty_server_id')

    const cleanText = input.text.trim()
    if (cleanText.length === 0) throw new VoiceQueueError('empty_text')

    const cleanConversationId = normalizeOptionalString(input.conversationId)
    const cleanAgentId = normalizeOptionalString(input.agentId)
    if (cleanConversationId === null && cleanAgentId === null) {
      throw new VoiceQueueError('missing_target')
    }

    if (!isValidClientMessageId(input.clientMessageId)) {
      throw new VoiceQueueError('invalid_client_message_id')
    }

    const key = itemKey(cleanServerId, input.clientMessageId)
    const existing = this.itemsByKey.get(key)
    if (existing) return cloneItem(existing)

    this.prune(input.nowMs)

    if (this.itemsByKey.size >= this.config.maxItems) {
      this.evictOldestTerminals(this.config.maxItems - 1)
    }
    if (this.itemsByKey.size >= this.config.maxItems) {
      throw new VoiceQueueError('queue_full')
    }

    const item: VoiceQueueItem = {
      clientMessageId: input.clientMessageId,
      serverId: cleanServerId,
      conversationId: cleanConversationId,
      agentId: cleanAgentId,
      text: cleanText,
      createdAtMs: input.nowMs,
      updatedAtMs: input.nowMs,
      attempts: 0,
      nextAttemptAtMs: input.nowMs,
      status: 'pending',
      serverMessageId: null,
      deduplicated: false,
      lastError: null,
    }
    this.itemsByKey.set(key, item)
    return cloneItem(item)
  }

  markSending(clientMessageId: string, nowMs: number, serverId?: string): VoiceQueueItem {
    const key = this.resolveItemKey(clientMessageId, serverId)
    if (!key) throw new VoiceQueueError('item_not_found')
    const item = this.itemsByKey.get(key)!
    if (item.status !== 'pending') throw new VoiceQueueError('invalid_transition')
    item.status = 'sending'
    item.attempts += 1
    item.updatedAtMs = nowMs
    return cloneItem(item)
  }

  markDelivered(
    clientMessageId: string,
    serverMessageId: string | null,
    deduplicated: boolean,
    nowMs: number,
    serverId?: string,
  ): VoiceQueueItem {
    const key = this.resolveItemKey(clientMessageId, serverId)
    if (!key) throw new VoiceQueueError('item_not_found')
    const item = this.itemsByKey.get(key)!
    if (item.status === 'delivered') return cloneItem(item)
    if (item.status === 'cancelled') throw new VoiceQueueError('invalid_transition')
    item.status = 'delivered'
    item.serverMessageId = serverMessageId
    item.deduplicated = deduplicated
    item.lastError = null
    item.updatedAtMs = nowMs
    return cloneItem(item)
  }

  markFailed(
    clientMessageId: string,
    kind: VoiceSendFailureKind,
    error: string | null,
    nowMs: number,
    serverId?: string,
  ): VoiceQueueItem {
    const key = this.resolveItemKey(clientMessageId, serverId)
    if (!key) throw new VoiceQueueError('item_not_found')
    const item = this.itemsByKey.get(key)!
    if (item.status === 'delivered' || item.status === 'cancelled') {
      throw new VoiceQueueError('invalid_transition')
    }
    item.lastError = error
    item.updatedAtMs = nowMs
    if (kind === 'permanent' || item.attempts >= this.config.maxAttempts) {
      item.status = 'failed'
    } else {
      item.status = 'pending'
      item.nextAttemptAtMs = nowMs + computeBackoffMs(this.config, item.attempts)
    }
    return cloneItem(item)
  }

  cancel(clientMessageId: string, nowMs: number, serverId?: string): VoiceQueueItem {
    const key = this.resolveItemKey(clientMessageId, serverId)
    if (!key) throw new VoiceQueueError('item_not_found')
    const item = this.itemsByKey.get(key)!
    if (item.status === 'cancelled') return cloneItem(item)
    if (item.status === 'delivered') throw new VoiceQueueError('invalid_transition')
    item.status = 'cancelled'
    item.updatedAtMs = nowMs
    return cloneItem(item)
  }

  revise(
    clientMessageId: string,
    newText: string,
    newClientMessageId: string,
    nowMs: number,
    serverId?: string,
  ): VoiceQueueItem {
    if (newClientMessageId === clientMessageId) {
      throw new VoiceQueueError('same_client_message_id')
    }
    if (!isValidClientMessageId(newClientMessageId)) {
      throw new VoiceQueueError('invalid_client_message_id')
    }
    const cleanText = newText.trim()
    if (cleanText.length === 0) throw new VoiceQueueError('empty_text')

    const oldKey = this.resolveItemKey(clientMessageId, serverId)
    if (!oldKey) throw new VoiceQueueError('item_not_found')
    const oldItem = this.itemsByKey.get(oldKey)!
    if (oldItem.status === 'delivered') throw new VoiceQueueError('invalid_transition')

    const newKey = itemKey(oldItem.serverId, newClientMessageId)
    if (this.itemsByKey.has(newKey)) {
      throw new VoiceQueueError('invalid_client_message_id')
    }

    oldItem.status = 'cancelled'
    oldItem.updatedAtMs = nowMs

    return this.enqueue({
      serverId: oldItem.serverId,
      conversationId: oldItem.conversationId,
      agentId: oldItem.agentId,
      text: cleanText,
      clientMessageId: newClientMessageId,
      nowMs,
    })
  }

  prune(nowMs: number): void {
    if (this.config.itemTtlMs >= 0) {
      for (const [key, item] of this.itemsByKey) {
        if (nowMs - item.createdAtMs >= this.config.itemTtlMs) {
          this.itemsByKey.delete(key)
        }
      }
    }
    if (this.itemsByKey.size > this.config.maxItems) {
      this.evictOldestTerminals(this.config.maxItems)
    }
  }

  compact(): void {
    for (const [key, item] of this.itemsByKey) {
      if (item.status === 'delivered' || item.status === 'cancelled') {
        this.itemsByKey.delete(key)
      }
    }
  }

  recordCursor(serverId: string, accountKey: string, eventId: string, nowMs: number): boolean {
    const cleanServerId = serverId.trim()
    const cleanAccountKey = accountKey.trim()
    if (cleanServerId.length === 0 || cleanAccountKey.length === 0) return false
    const parsed = parseSseEventId(eventId)
    if (!parsed) return false

    const key = scopeKey(cleanServerId, cleanAccountKey)
    const existing = this.cursorsByKey.get(key)
    if (existing && existing.lastEventId !== null) {
      const existingParsed = parseSseEventId(existing.lastEventId)
      if (existingParsed && existingParsed.epoch === parsed.epoch && parsed.seq <= existingParsed.seq) {
        return false
      }
    }

    const canonical = `${parsed.epoch}:${parsed.seq}`
    this.cursorsByKey.set(key, {
      serverId: cleanServerId,
      accountKey: cleanAccountKey,
      lastEventId: canonical,
      epoch: parsed.epoch,
      updatedAtMs: nowMs,
    })
    return true
  }

  cursorFor(serverId: string, accountKey: string): string | null {
    const cleanServerId = serverId.trim()
    const cleanAccountKey = accountKey.trim()
    if (cleanServerId.length === 0 || cleanAccountKey.length === 0) return null
    return this.cursorsByKey.get(scopeKey(cleanServerId, cleanAccountKey))?.lastEventId ?? null
  }

  handleSseReset(serverId: string, accountKey: string, nowMs: number): void {
    const cleanServerId = serverId.trim()
    const cleanAccountKey = accountKey.trim()
    if (cleanServerId.length === 0 || cleanAccountKey.length === 0) return
    this.cursorsByKey.set(scopeKey(cleanServerId, cleanAccountKey), {
      serverId: cleanServerId,
      accountKey: cleanAccountKey,
      lastEventId: null,
      epoch: null,
      updatedAtMs: nowMs,
    })
  }

  clearAccount(serverId: string, accountKey: string): void {
    const cleanServerId = serverId.trim()
    const cleanAccountKey = accountKey.trim()
    if (cleanServerId.length === 0 || cleanAccountKey.length === 0) return
    this.cursorsByKey.delete(scopeKey(cleanServerId, cleanAccountKey))
  }

  clearServer(serverId: string): void {
    const cleanServerId = serverId.trim()
    if (cleanServerId.length === 0) return
    for (const [key, item] of this.itemsByKey) {
      if (item.serverId === cleanServerId) this.itemsByKey.delete(key)
    }
    for (const [key, state] of this.cursorsByKey) {
      if (state.serverId === cleanServerId) this.cursorsByKey.delete(key)
    }
  }

  snapshot(): VoiceSessionSnapshot {
    const cursors: Record<string, VoiceSseCursorState> = {}
    const keys = Array.from(this.cursorsByKey.keys()).sort()
    for (const key of keys) {
      cursors[key] = { ...this.cursorsByKey.get(key)! }
    }
    return {
      version: VOICE_SESSION_SNAPSHOT_VERSION,
      items: this.allItems,
      cursors,
    }
  }

  encodeSnapshotJSON(): string {
    return JSON.stringify(this.snapshot())
  }

  static fromSnapshotJSON(json: string, config: VoiceQueueConfigFields = {}): VoiceSessionQueue {
    const parsed = JSON.parse(json) as Partial<VoiceSessionSnapshot>
    return new VoiceSessionQueue(config, parsed)
  }

  private resolveItemKey(clientMessageId: string, serverId?: string): string | null {
    if (serverId !== undefined) {
      const key = itemKey(serverId, clientMessageId)
      return this.itemsByKey.has(key) ? key : null
    }
    for (const [key, item] of this.itemsByKey) {
      if (item.clientMessageId === clientMessageId) return key
    }
    return null
  }

  private evictOldestTerminals(targetCount: number): void {
    if (this.itemsByKey.size <= targetCount) return
    const terminals = Array.from(this.itemsByKey.entries())
      .filter(([, item]) => isTerminalStatus(item.status))
      .sort(([, a], [, b]) => {
        if (a.updatedAtMs !== b.updatedAtMs) return a.updatedAtMs - b.updatedAtMs
        if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs
        return a.clientMessageId < b.clientMessageId ? -1 : a.clientMessageId > b.clientMessageId ? 1 : 0
      })

    for (const [key] of terminals) {
      if (this.itemsByKey.size <= targetCount) break
      this.itemsByKey.delete(key)
    }
  }
}
