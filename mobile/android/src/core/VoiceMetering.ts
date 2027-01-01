import type { Agent } from './Models'

/** Configuration for the deterministic voice level meter and hysteresis VAD. */
export interface VoiceMeterConfig {
  readonly floorDb: number
  readonly ceilingDb: number
  readonly attackMs: number
  readonly releaseMs: number
  readonly speechStartLevel: number
  readonly speechStopLevel: number
  readonly minSpeechMs: number
  readonly trailingSilenceMs: number
}

export const DEFAULT_VOICE_METER_CONFIG: VoiceMeterConfig = {
  floorDb: -50.0,
  ceilingDb: -6.0,
  attackMs: 40.0,
  releaseMs: 180.0,
  speechStartLevel: 0.18,
  speechStopLevel: 0.10,
  minSpeechMs: 120.0,
  trailingSilenceMs: 2000.0,
}

/** Merges partial config fields with `DEFAULT_VOICE_METER_CONFIG`. */
export function resolveVoiceMeterConfig(partial: Partial<VoiceMeterConfig> = {}): VoiceMeterConfig {
  return {
    floorDb: partial.floorDb ?? DEFAULT_VOICE_METER_CONFIG.floorDb,
    ceilingDb: partial.ceilingDb ?? DEFAULT_VOICE_METER_CONFIG.ceilingDb,
    attackMs: partial.attackMs ?? DEFAULT_VOICE_METER_CONFIG.attackMs,
    releaseMs: partial.releaseMs ?? DEFAULT_VOICE_METER_CONFIG.releaseMs,
    speechStartLevel: partial.speechStartLevel ?? DEFAULT_VOICE_METER_CONFIG.speechStartLevel,
    speechStopLevel: partial.speechStopLevel ?? DEFAULT_VOICE_METER_CONFIG.speechStopLevel,
    minSpeechMs: partial.minSpeechMs ?? DEFAULT_VOICE_METER_CONFIG.minSpeechMs,
    trailingSilenceMs: partial.trailingSilenceMs ?? DEFAULT_VOICE_METER_CONFIG.trailingSilenceMs,
  }
}

/** Hysteresis VAD state for one dictation session. */
export type VoiceActivityState = 'idle' | 'speaking' | 'trailingSilence' | 'readyToSend'

/** Immutable snapshot emitted on every meter tick (60/120 Hz friendly). */
export interface VoiceMeterReading {
  readonly rms: number
  readonly dbfs: number
  readonly rawLevel: number
  readonly level: number
  readonly speaking: boolean
  readonly heardSpeech: boolean
  readonly silenceMs: number
  readonly state: VoiceActivityState
  readonly shouldAutoStop: boolean
  readonly clipping: boolean
}

export const SILENT_VOICE_METER_READING: VoiceMeterReading = {
  rms: 0.0,
  dbfs: DEFAULT_VOICE_METER_CONFIG.floorDb,
  rawLevel: 0.0,
  level: 0.0,
  speaking: false,
  heardSpeech: false,
  silenceMs: 0.0,
  state: 'idle',
  shouldAutoStop: false,
  clipping: false,
}

function silentReading(floorDb: number): VoiceMeterReading {
  return {
    rms: 0.0,
    dbfs: floorDb,
    rawLevel: 0.0,
    level: 0.0,
    speaking: false,
    heardSpeech: false,
    silenceMs: 0.0,
    state: 'idle',
    shouldAutoStop: false,
    clipping: false,
  }
}

function smoothingAlpha(dtMs: number, tauMs: number): number {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return 0
  if (!Number.isFinite(tauMs) || tauMs <= 0) return 1
  return 1 - Math.exp(-dtMs / tauMs)
}

/**
 * Deterministic voice meter with attack/release EMA smoothing and hysteresis VAD.
 * Mirror of `mobile/ios/Core/Sources/TucanoCore/VoiceMetering.swift`.
 */
export class VoiceMeter {
  readonly config: VoiceMeterConfig
  level = 0.0
  state: VoiceActivityState = 'idle'
  heardSpeech = false
  silenceMs = 0.0
  activeSpeechMs = 0.0
  reading: VoiceMeterReading

  constructor(config: Partial<VoiceMeterConfig> = {}) {
    this.config = resolveVoiceMeterConfig(config)
    this.reading = silentReading(this.config.floorDb)
  }

  /** Root-mean-square amplitude for a PCM Float buffer. Ignores non-finite samples safely. */
  static rms(samples: ArrayLike<number>): number {
    if (samples.length === 0) return 0
    let sum = 0
    let count = 0
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i]
      if (!Number.isFinite(sample)) continue
      sum += sample * sample
      count++
    }
    if (count === 0) return 0
    const value = Math.sqrt(sum / count)
    return Number.isFinite(value) ? Math.max(0, value) : 0
  }

  /** Converts RMS amplitude to dBFS, clamped below at `floorDb`. */
  static dbfs(rms: number, floorDb: number = DEFAULT_VOICE_METER_CONFIG.floorDb): number {
    if (!Number.isFinite(rms) || rms <= 0) return floorDb
    return Math.max(floorDb, 20 * Math.log10(rms))
  }

  /** Linearly maps dBFS from `[floorDb, ceilingDb]` into `[0.0, 1.0]`. */
  static normalize(
    dbfs: number,
    floorDb: number = DEFAULT_VOICE_METER_CONFIG.floorDb,
    ceilingDb: number = DEFAULT_VOICE_METER_CONFIG.ceilingDb,
  ): number {
    if (!Number.isFinite(dbfs) || ceilingDb <= floorDb) return 0
    const raw = (dbfs - floorDb) / (ceilingDb - floorDb)
    return Math.min(1, Math.max(0, raw))
  }

  /** Feeds one RMS reading and advances smoothing and VAD state by `dtMs`. */
  ingest(rms: number, dtMs: number): VoiceMeterReading {
    const safeRms = Number.isFinite(rms) && rms > 0 ? rms : 0
    const safeDt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0
    const dbfs = VoiceMeter.dbfs(safeRms, this.config.floorDb)
    const rawLevel = VoiceMeter.normalize(dbfs, this.config.floorDb, this.config.ceilingDb)
    const tau = rawLevel >= this.level ? this.config.attackMs : this.config.releaseMs
    const alpha = smoothingAlpha(safeDt, tau)
    this.level = Math.min(1, Math.max(0, this.level + alpha * (rawLevel - this.level)))
    const clipping = safeRms >= 0.95 || dbfs >= -0.5

    switch (this.state) {
      case 'idle':
        if (this.level >= this.config.speechStartLevel) {
          this.activeSpeechMs += safeDt
          if (this.activeSpeechMs >= this.config.minSpeechMs) {
            this.heardSpeech = true
            this.silenceMs = 0
            this.state = 'speaking'
          }
        } else if (this.level < this.config.speechStopLevel) {
          this.activeSpeechMs = 0
        }
        break
      case 'speaking':
        if (this.level < this.config.speechStopLevel) {
          this.silenceMs += safeDt
          this.state = this.silenceMs >= this.config.trailingSilenceMs ? 'readyToSend' : 'trailingSilence'
        } else {
          this.silenceMs = 0
        }
        break
      case 'trailingSilence':
        if (this.level >= this.config.speechStartLevel) {
          this.silenceMs = 0
          this.state = 'speaking'
        } else {
          this.silenceMs += safeDt
          if (this.silenceMs >= this.config.trailingSilenceMs) {
            this.state = 'readyToSend'
          }
        }
        break
      case 'readyToSend':
        if (this.level >= this.config.speechStartLevel) {
          this.heardSpeech = true
          this.silenceMs = 0
          this.activeSpeechMs = 0
          this.state = 'speaking'
        }
        break
    }

    const next: VoiceMeterReading = {
      rms: safeRms,
      dbfs,
      rawLevel,
      level: this.level,
      speaking: this.state === 'speaking',
      heardSpeech: this.heardSpeech,
      silenceMs: this.silenceMs,
      state: this.state,
      shouldAutoStop: this.state === 'readyToSend',
      clipping,
    }
    this.reading = next
    return next
  }

  /** Feeds one PCM Float buffer and advances smoothing and VAD state by `dtMs`. */
  ingestSamples(samples: ArrayLike<number>, dtMs: number): VoiceMeterReading {
    return this.ingest(VoiceMeter.rms(samples), dtMs)
  }

  /** Clears smoothed level, timers, and VAD state back to `'idle'`. */
  reset(): void {
    this.level = 0
    this.state = 'idle'
    this.heardSpeech = false
    this.silenceMs = 0
    this.activeSpeechMs = 0
    this.reading = silentReading(this.config.floorDb)
  }
}

export const VOICE_PRODUCT_TERMS: readonly string[] = ['Tucano', 'Tuca']
export const VOICE_COMMAND_HINTS: readonly string[] = [
  'mandar pra',
  'pede pro',
  'fala pra',
  'send to',
  'ask',
  'cancelar',
  'enviar',
]

function cleanHint(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

function dedupKey(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export interface ContextualStringsOptions {
  readonly aliases?: Record<string, readonly string[]>
  readonly includeCommands?: boolean
  readonly maxCount?: number
}

/**
 * Extracts prioritized, deduplicated `contextualStrings` hints from the active agent roster.
 */
export function contextualStrings(
  agents: readonly Agent[],
  options: ContextualStringsOptions = {},
): string[] {
  const { aliases = {}, includeCommands = true, maxCount = 100 } = options
  const limit = Math.max(0, Math.floor(maxCount))
  if (limit === 0) return []

  const active = agents.filter((a) => !a.archived)
  const seen = new Set<string>()
  const out: string[] = []

  const append = (raw: string | null | undefined): void => {
    if (out.length >= limit || raw == null) return
    const text = cleanHint(raw)
    if (text.length < 2 || text.length > 64) return
    const key = dedupKey(text)
    if (seen.has(key)) return
    seen.add(key)
    out.push(text)
  }

  // 1. Full names of active agents.
  for (const agent of active) append(agent.name)

  // 2. First names for compound names (>= 3 chars).
  for (const agent of active) {
    const parts = cleanHint(agent.name).split(' ').filter(Boolean)
    if (parts.length >= 2 && parts[0].length >= 3) append(parts[0])
  }

  // 3. Handles without leading '@'.
  for (const agent of active) {
    append(agent.handle.replace(/^@+/, ''))
  }

  // 4. Aliases of active agents.
  for (const agent of active) {
    const list = Object.prototype.hasOwnProperty.call(aliases, agent.id) ? aliases[agent.id] : undefined
    if (!list) continue
    for (const alias of list) append(alias)
  }

  // 5. Sector names of active agents.
  for (const agent of active) append(agent.sectorName)

  // 6. Product terms and short PT-BR/EN command phrases.
  if (includeCommands) {
    for (const term of VOICE_PRODUCT_TERMS) append(term)
    for (const command of VOICE_COMMAND_HINTS) append(command)
  }

  return out
}

export const VoiceSpeechHints = {
  productTerms: VOICE_PRODUCT_TERMS,
  commandHints: VOICE_COMMAND_HINTS,
  contextualStrings,
}
