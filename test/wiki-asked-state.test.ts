// An asked finding keeps its @handle through the next review, because the state is kept by the
// finding's key. Dismiss clears it, and a finding that was never asked has none.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Wiki } from '../src/core/wiki'
import { setLang } from '../src/shared/lang'

setLang('en')
const roots: string[] = []
const fresh = (): Wiki => {
  const root = mkdtempSync(join(tmpdir(), 'tucano-asked-'))
  roots.push(root)
  const w = new Wiki({ dir: join(root, 'wiki'), indexPath: join(root, 'wiki.db') })
  w.init(false)
  return w
}
const entry = { key: 'stale:release-discipline', kind: 'stale' as const, pages: ['Release discipline'], text: 'A date is out of date.' }
afterAll(() => {
  for (const root of roots) {
    // scratch outside the repository; no tracked file is touched
    try { rmSync(root, { recursive: true, force: true }) } catch { /* scratch */ }
  }
})

describe('the asked state on a finding', () => {
  it('survives a new review by key and clears on dismiss', () => {
    const w = fresh()
    w.setFindings([entry])
    const id = w.findings().find((f) => f.kind === 'stale')!.id
    const key = w.findingKey(id)!
    expect(key).toBe(entry.key)
    expect(w.findings()[0]!.asked).toBeUndefined()
    w.setAsked(key, { agentId: 'lia-id', handle: 'lia', at: 123, conversationId: 'dm-1' })
    expect(w.findings()[0]!.asked).toMatchObject({ handle: 'lia', conversationId: 'dm-1' })
    w.setFindings([entry])
    const next = w.findings()[0]!
    expect(next.id).not.toBe(id)
    expect(next.asked).toMatchObject({ handle: 'lia', agentId: 'lia-id' })
    w.dismissFinding(next.id)
    expect(w.findings()).toEqual([])
    expect(w.asked(key)).toBeUndefined()
  })

  it('keeps different findings apart', () => {
    const w = fresh()
    w.setFindings([entry, { ...entry, key: 'link:another-page', kind: 'link', pages: ['Another page'] }])
    const key = w.findingKey(w.findings().find((f) => f.kind === 'stale')!.id)!
    w.setAsked(key, { agentId: 'nina-id', handle: 'nina', at: 1, conversationId: 'dm-2' })
    expect(w.findings().find((f) => f.kind === 'stale')!.asked?.handle).toBe('nina')
    expect(w.findings().find((f) => f.kind === 'link')!.asked).toBeUndefined()
  })
})
