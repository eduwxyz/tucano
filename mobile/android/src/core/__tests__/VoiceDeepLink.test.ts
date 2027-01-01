import { createRequire } from 'node:module'
import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-deeplink.json'
import { VoiceDeepLink, type VoiceDeepLinkSource } from '../VoiceDeepLink'

const require = createRequire(import.meta.url)

describe('VoiceDeepLink', () => {
  test('fixture contains at least 28 parse cases', () => {
    expect(fixture.parse.length).toBeGreaterThanOrEqual(28)
  })

  test('all shared fixture parse cases match expected output', () => {
    for (const item of fixture.parse) {
      const actual = VoiceDeepLink.parse(item.input)
      if (item.expected === null) {
        expect(actual, item.name).toBeNull()
      } else {
        expect(actual, item.name).not.toBeNull()
        expect(actual?.agent, `${item.name}.agent`).toBe(item.expected.agent)
        expect(actual?.text, `${item.name}.text`).toBe(item.expected.text)
        expect(actual?.source, `${item.name}.source`).toBe(item.expected.source)
      }
    }
  })

  test('all shared fixture roundtrip cases match canonical URL and re-parse identically', () => {
    for (const item of fixture.roundtrip) {
      const link = new VoiceDeepLink({
        agent: item.link.agent,
        text: item.link.text,
        source: item.link.source as VoiceDeepLinkSource,
      })
      const built = VoiceDeepLink.build(link)
      expect(built, `${item.name}.url`).toBe(item.expectedUrl)
      expect(link.urlString, `${item.name}.urlString`).toBe(item.expectedUrl)
      const reparsed = VoiceDeepLink.parse(built)
      expect(reparsed, `${item.name}.reparsed`).not.toBeNull()
      expect(reparsed?.agent).toBe(item.expectedParsed.agent)
      expect(reparsed?.text).toBe(item.expectedParsed.text)
      expect(reparsed?.source).toBe(item.expectedParsed.source)
    }
  })

  test('truncates text exceeding 2000 Unicode code points without splitting emojis', () => {
    const raw = 'é'.repeat(1999) + '🚀🔥'
    const encoded = encodeURIComponent(raw)
    const parsed = VoiceDeepLink.parse(`tucano://speak?text=${encoded}`)
    expect(parsed).not.toBeNull()
    const points = Array.from(parsed!.text!)
    expect(points.length).toBe(VoiceDeepLink.maxTextLength)
    expect(points[points.length - 1]).toBe('🚀')
  })

  test('human-in-the-loop invariant: object has no autoSend/send/confirm/approve fields', () => {
    const parsed = VoiceDeepLink.parse('tucano://speak?agent=nina&text=enviar&autoSend=true&send=1&confirm=yes&approve=1')
    expect(parsed).not.toBeNull()
    expect(Object.keys(parsed!)).toEqual(['agent', 'text', 'source'])
    expect(Object.keys(parsed!.toJSON())).toEqual(['source', 'agent', 'text'])
  })

  test('partial JSON decoding falls back to safe defaults', () => {
    const empty = VoiceDeepLink.fromJSON({})
    expect(empty.agent).toBeNull()
    expect(empty.text).toBeNull()
    expect(empty.source).toBe('unknown')

    const unknownSource = VoiceDeepLink.fromJSON({ agent: 'nina', source: 'future_launcher' })
    expect(unknownSource.agent).toBe('nina')
    expect(unknownSource.source).toBe('unknown')
  })

  test('withTucanoAndroid plugin exposes valid speak shortcut XML and applies meta-data idempotently', () => {
    const plugin = require('../../../plugins/withTucanoAndroid.js')
    expect(typeof plugin).toBe('function')
    expect(plugin.SHORTCUTS_XML).toContain('android:data="tucano://speak?source=shortcut"')
    expect(plugin.SHORTCUTS_XML).toContain('android:targetPackage="sh.tucano.android"')
    expect(plugin.SHORTCUTS_XML).toContain('android:targetClass="sh.tucano.android.MainActivity"')
    expect(plugin.SHORTCUTS_XML).toContain('@string/tucano_shortcut_speak_short')
    expect(plugin.SHORTCUTS_XML).toContain('@string/tucano_shortcut_speak_long')
    expect(plugin.SHORTCUTS_STRINGS_XML).toContain('name="tucano_shortcut_speak_short"')
    expect(plugin.SHORTCUTS_STRINGS_XML).toContain('name="tucano_shortcut_speak_long"')

    const activity: { 'meta-data'?: Array<{ $: Record<string, string> }> } = {}
    plugin.applyShortcutsMetaData(activity)
    plugin.applyShortcutsMetaData(activity)
    expect(activity['meta-data']).toHaveLength(1)
    expect(activity['meta-data']![0].$).toEqual({
      'android:name': 'android.app.shortcuts',
      'android:resource': '@xml/tucano_shortcuts',
    })
  })
})
