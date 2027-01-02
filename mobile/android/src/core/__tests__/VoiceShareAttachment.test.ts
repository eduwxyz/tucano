import { describe, expect, test } from 'vitest'
import fixture from '../../../../fixtures/voice-share-attachment.json'
import {
  DEFAULT_VOICE_SHARE_LIMITS,
  VoiceShareValidator,
  type VoiceShareAttachment,
} from '../VoiceShareAttachment'

describe('VoiceShareAttachment', () => {
  test('URL string and UTF-8 byte validation fixtures', () => {
    expect(fixture.urlCases.length).toBeGreaterThanOrEqual(15)
    for (const tc of fixture.urlCases) {
      const res = VoiceShareValidator.validateUrl(tc.input)
      if (tc.expectedError) {
        expect(res, tc.name).toEqual({ ok: false, error: tc.expectedError })
      } else {
        expect(res.ok, tc.name).toBe(true)
        if (res.ok) {
          expect(res.value.kind, tc.name).toBe('url')
          expect(res.value.url, tc.name).toBe(tc.expectedUrl)
        }
      }
    }
    for (const tc of fixture.urlByteCases) {
      const res = VoiceShareValidator.validateUrlBytes(new Uint8Array(tc.bytes))
      expect(res, tc.name).toEqual({ ok: false, error: tc.expectedError })
    }
  })

  test('text validation and scalar truncation', () => {
    for (const tc of fixture.textCases) {
      const res = VoiceShareValidator.validateText(tc.input)
      if (tc.expectedError) {
        expect(res, tc.name).toEqual({ ok: false, error: tc.expectedError })
      } else {
        expect(res.ok, tc.name).toBe(true)
        if (res.ok) {
          expect(res.value.text, tc.name).toBe(tc.expectedText)
          expect(res.value.truncated, tc.name).toBe(tc.expectedTruncated)
        }
      }
    }

    const longInput = 'a'.repeat(DEFAULT_VOICE_SHARE_LIMITS.maxTextScalars + 25)
    const truncated = VoiceShareValidator.validateText(longInput)
    expect(truncated.ok).toBe(true)
    if (truncated.ok) {
      expect(truncated.value.truncated).toBe(true)
      expect([...(truncated.value.text ?? '')].length).toBe(DEFAULT_VOICE_SHARE_LIMITS.maxTextScalars)
    }
  })

  test('file allowlist, limits, filename sanitization, and prompt hints', () => {
    for (const tc of fixture.fileCases) {
      const res = VoiceShareValidator.validateFile({
        mimeType: tc.mimeType,
        filename: tc.filename,
        byteSize: tc.byteSize,
      })
      if (tc.expectedError) {
        expect(res, tc.name).toEqual({ ok: false, error: tc.expectedError })
      } else {
        expect(res.ok, tc.name).toBe(true)
        if (res.ok) {
          expect(res.value.kind, tc.name).toBe(tc.expectedKind)
          expect(res.value.mimeType, tc.name).toBe(tc.expectedMime)
          expect(res.value.filename, tc.name).toBe(tc.expectedFilename)
        }
      }
    }
    expect(
      VoiceShareValidator.validateFile({ mimeType: 'application/pdf', filename: 'a.pdf', byteSize: Number.NaN }),
    ).toEqual({ ok: false, error: 'emptyPayload' })
    expect(
      VoiceShareValidator.validateFile({ mimeType: 'application/pdf', filename: 'a.pdf', byteSize: Number.POSITIVE_INFINITY }),
    ).toEqual({ ok: false, error: 'emptyPayload' })
    for (const tc of fixture.promptHintCases) {
      expect(
        VoiceShareValidator.promptHint(tc.attachment as unknown as VoiceShareAttachment, tc.locale),
        tc.name,
      ).toBe(tc.expected)
    }
  })

  test('UTF-8 decoder preserves leading BOM bytes and rejects invalid sequences', () => {
    expect(VoiceShareValidator.decodeUTF8PreservingBOM(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe(
      '\ufeffa',
    )
    expect(VoiceShareValidator.decodeUTF8PreservingBOM(new Uint8Array([0xef, 0xbb, 0xbf]))).toBe(
      '\ufeff',
    )
    expect(
      VoiceShareValidator.decodeUTF8PreservingBOM(
        new Uint8Array([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, 0x61]),
      ),
    ).toBe('\ufeff\ufeffa')
    expect(VoiceShareValidator.decodeUTF8PreservingBOM(new Uint8Array([0xc0, 0xaf]))).toBeNull()
    expect(VoiceShareValidator.decodeUTF8PreservingBOM(new Uint8Array([0xed, 0xa0, 0x80]))).toBeNull()
  })
})
