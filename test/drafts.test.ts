import { beforeEach, describe, expect, it, vi } from 'vitest'
import { keepDraft, keptDraft, scopeDrafts } from '../src/renderer/src/drafts'

const kept = new Map<string, string>()
beforeEach(() => {
  kept.clear()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
  scopeDrafts('casa', 'ana')
})

describe('unsent text kept on the device', () => {
  it('is back after the app opens again', async () => {
    keepDraft('ch1', 'meia frase')
    vi.resetModules()
    const again = await import('../src/renderer/src/drafts')
    again.scopeDrafts('casa', 'ana')
    expect(again.keptDraft('ch1')).toBe('meia frase')
  })

  it('leaves nothing behind once sent or erased', () => {
    keepDraft('ch1', 'oi')
    keepDraft('ch1', '')
    expect(keptDraft('ch1')).toBe('')
    expect(kept.size).toBe(0)
  })

  it('is apart for each workspace and person', () => {
    keepDraft('ch1', 'só minha')
    scopeDrafts('casa', 'bia')
    expect(keptDraft('ch1')).toBe('')
    scopeDrafts('trabalho', 'ana')
    expect(keptDraft('ch1')).toBe('')
  })

  it('keeps the latest hundred', () => {
    for (let i = 0; i <= 100; i++) keepDraft(`c${i}`, 'x')
    expect(keptDraft('c0')).toBe('')
    expect(keptDraft('c100')).toBe('x')
  })

  it('stays out of the way when storage fails', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('off') }, setItem: () => { throw new Error('full') }, removeItem: () => {} })
    expect(() => keepDraft('ch1', 'oi')).not.toThrow()
    expect(keptDraft('ch1')).toBe('')
  })
})
