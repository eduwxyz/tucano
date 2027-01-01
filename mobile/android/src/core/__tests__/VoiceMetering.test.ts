import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-metering.json'
import { Agent, parseJSON } from '../Models'
import {
  DEFAULT_VOICE_METER_CONFIG,
  SILENT_VOICE_METER_READING,
  VoiceMeter,
  VoiceSpeechHints,
  resolveVoiceMeterConfig,
} from '../VoiceMetering'

const TOLERANCE = 1e-4
const expectClose = (actual: number, expected: number, label: string): void => {
  expect(Math.abs(actual - expected), `${label}: ${actual} != ${expected}`).toBeLessThanOrEqual(TOLERANCE)
}

describe('VoiceMetering', () => {
  test('RMS to dBFS and normalized level conversions match shared fixture', () => {
    for (const item of fixture.conversions) {
      const meter = new VoiceMeter(fixture.config)
      const reading = meter.ingest(item.rms, 0)
      expectClose(reading.dbfs, item.dbfs, `${item.name}.dbfs`)
      expectClose(reading.rawLevel, item.rawLevel, `${item.name}.rawLevel`)
      expect(reading.clipping, `${item.name}.clipping`).toBe(item.clipping)
    }
  })

  test('RMS helper handles empty buffers and non-finite samples safely', () => {
    expect(VoiceMeter.rms([])).toBe(0)
    expect(VoiceMeter.rms([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])).toBe(0)
    expectClose(VoiceMeter.rms([Number.NaN, 0.5, -0.5]), 0.5, 'rms.finite')
    expectClose(VoiceMeter.rms([0, 0, 0]), 0, 'rms.zero')

    const meter = new VoiceMeter()
    const reading = meter.ingestSamples([0.3, -0.3, 0.3, -0.3], 16.667)
    expectClose(reading.rms, 0.3, 'ingestSamples.rms')
    expect(reading.level).toBeGreaterThan(0)
  })

  test('All temporal EMA and hysteresis VAD sequences match shared fixture', () => {
    for (const seq of fixture.sequences) {
      const meter = new VoiceMeter(seq.config)
      for (let i = 0; i < seq.steps.length; i++) {
        const step = seq.steps[i]
        const actual = meter.ingest(step.rms, step.dtMs)
        const exp = step.expected
        const ctx = `${seq.name}[${i}]`
        expectClose(actual.dbfs, exp.dbfs, `${ctx}.dbfs`)
        expectClose(actual.rawLevel, exp.rawLevel, `${ctx}.rawLevel`)
        expectClose(actual.level, exp.level, `${ctx}.level`)
        expect(actual.speaking, `${ctx}.speaking`).toBe(exp.speaking)
        expect(actual.heardSpeech, `${ctx}.heardSpeech`).toBe(exp.heardSpeech)
        expectClose(actual.silenceMs, exp.silenceMs, `${ctx}.silenceMs`)
        expect(actual.state, `${ctx}.state`).toBe(exp.state)
        expect(actual.shouldAutoStop, `${ctx}.shouldAutoStop`).toBe(exp.shouldAutoStop)
        expect(actual.clipping, `${ctx}.clipping`).toBe(exp.clipping)
      }

      if (seq.name === 'reset_after_ready') {
        expect(meter.state).toBe('readyToSend')
        expect(meter.reading.shouldAutoStop).toBe(true)
        meter.reset()
        expect(meter.level).toBe(0)
        expect(meter.state).toBe('idle')
        expect(meter.heardSpeech).toBe(false)
        expect(meter.silenceMs).toBe(0)
        expect(meter.activeSpeechMs).toBe(0)
        expect(meter.reading).toEqual(SILENT_VOICE_METER_READING)
      }
    }
  })

  test('resolveVoiceMeterConfig fills missing fields with defaults', () => {
    expect(resolveVoiceMeterConfig({ trailingSilenceMs: 750 })).toEqual({
      ...DEFAULT_VOICE_METER_CONFIG,
      trailingSilenceMs: 750,
    })
  })

  test('Contextual speech hints match shared fixture rules and limits', () => {
    for (const item of fixture.contextualStrings) {
      const agents = item.agents.map((a) => Agent.decode(parseJSON(JSON.stringify(a))))
      const actual = VoiceSpeechHints.contextualStrings(agents, {
        aliases: item.aliases,
        includeCommands: item.includeCommands,
        maxCount: item.maxCount,
      })
      expect(actual, item.name).toEqual(item.expected)
    }
  })
})
