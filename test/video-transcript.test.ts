import { describe, expect, it } from 'vitest'
import { parseWhisperLines } from '../src/core/transcribe'

describe('whisper-cli output with its clock', () => {
  it('reads each stretch of speech with where it starts and ends', () => {
    const out = ['[00:00:00.000 --> 00:00:06.520]   participar agora tudo bem', '[00:00:06.520 --> 00:00:11.040]   vamos começar pelo cadastro', ''].join('\n')
    expect(parseWhisperLines(out)).toEqual([
      { from: 0, to: 6.52, text: 'participar agora tudo bem' },
      { from: 6.52, to: 11.04, text: 'vamos começar pelo cadastro' }
    ])
  })
  it('counts the hours', () => {
    const [line] = parseWhisperLines('[01:02:03.500 --> 01:02:09.250]  e é isso')
    expect(line).toEqual({ from: 3723.5, to: 3729.25, text: 'e é isso' })
  })
  it('reads the older clock with no hours, and a comma for the decimals', () => {
    expect(parseWhisperLines('[02:30.000 --> 02:35,500] hello there')).toEqual([{ from: 150, to: 155.5, text: 'hello there' }])
  })
  it('drops blank lines, trailing spaces and lines that are not a stretch', () => {
    const out = ['whisper_init_from_file: loading model', '', '[00:00:01.000 --> 00:00:02.000]   oi   ', '   ', 'output_txt: saving', '[00:00:02.000 --> 00:00:03.000]'].join('\n')
    expect(parseWhisperLines(out)).toEqual([{ from: 1, to: 2, text: 'oi' }])
  })
  it('drops what is not speech', () => {
    const out = ['[00:00:00.000 --> 00:00:30.000]   [BLANK_AUDIO]', '[00:00:30.000 --> 00:00:35.000]   [MUSIC]', '[00:00:35.000 --> 00:00:36.000]   (música)', '[00:00:36.000 --> 00:00:40.000]   [Música] agora sim'].join('\n')
    expect(parseWhisperLines(out)).toEqual([{ from: 36, to: 40, text: 'agora sim' }])
  })
  it('keeps a multiplication sign inside speech', () => {
    expect(parseWhisperLines('[00:00:00.000 --> 00:00:02.000]   2 * 3 dá seis')[0]!.text).toBe('2 * 3 dá seis')
  })
  it('reads Windows line endings', () => {
    expect(parseWhisperLines('[00:00:00.000 --> 00:00:01.000]  a\r\n[00:00:01.000 --> 00:00:02.000]  b\r\n').map((l) => l.text)).toEqual(['a', 'b'])
  })
  it('says nothing for an empty output', () => {
    expect(parseWhisperLines('')).toEqual([])
  })
})
