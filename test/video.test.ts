import { describe, expect, it } from 'vitest'
import { isVideoName, MAX_VIDEO_GEMINI, MAX_VIDEO_LOCAL, MAX_VIDEOS_PER_MESSAGE, stamp, VIDEO_EXTS } from '../src/shared/video'

describe('which names are videos', () => {
  it('takes the four extensions the page can open', () => {
    for (const ext of VIDEO_EXTS) expect(isVideoName(`aula${ext}`)).toBe(true)
    expect([...VIDEO_EXTS].sort()).toEqual(['.m4v', '.mov', '.mp4', '.webm'])
  })
  it('does not care about the case', () => {
    expect(isVideoName('GRAVACAO.MP4')).toBe(true)
    expect(isVideoName('Tela 2026.Mov')).toBe(true)
  })
  it('reads the last extension of a name with dots', () => {
    expect(isVideoName('reunião.final.v2.webm')).toBe(true)
    expect(isVideoName('video.mp4.txt')).toBe(false)
    expect(isVideoName('/Users/ana/Movies/clipe.m4v')).toBe(true)
  })
  it('leaves out everything else', () => {
    for (const name of ['foto.png', 'notas.pdf', 'musica.mp3', 'filme.mkv', 'mp4', '.mp4x', '', 'clipe.mp4 ']) expect(isVideoName(name), name).toBe(false)
  })
})

describe('the time of a moment in a video', () => {
  it('says minutes and seconds under an hour', () => {
    expect(stamp(0)).toBe('0:00')
    expect(stamp(5)).toBe('0:05')
    expect(stamp(59)).toBe('0:59')
    expect(stamp(60)).toBe('1:00')
    expect(stamp(125)).toBe('2:05')
    expect(stamp(3599)).toBe('59:59')
  })
  it('adds hours from the hour on', () => {
    expect(stamp(3600)).toBe('1:00:00')
    expect(stamp(3661)).toBe('1:01:01')
    expect(stamp(7325)).toBe('2:02:05')
    expect(stamp(36_000)).toBe('10:00:00')
  })
  it('drops the fraction, and never goes below zero', () => {
    expect(stamp(59.9)).toBe('0:59')
    expect(stamp(-4)).toBe('0:00')
    expect(stamp(Number.NaN)).toBe('0:00')
    expect(stamp(Number.POSITIVE_INFINITY)).toBe('0:00')
  })
})

describe('the size limits', () => {
  it('lets Gemini take more than this computer does', () => {
    expect(MAX_VIDEO_LOCAL).toBeLessThan(MAX_VIDEO_GEMINI)
  })
  it('shows as 100 MB and 1 GB, with room for the container', () => {
    expect(MAX_VIDEO_LOCAL).toBeGreaterThanOrEqual(100 * 1024 * 1024)
    expect(MAX_VIDEO_GEMINI).toBe(1024 * 1024 * 1024)
  })
  it('takes one video per message', () => {
    expect(MAX_VIDEOS_PER_MESSAGE).toBe(1)
  })
})
