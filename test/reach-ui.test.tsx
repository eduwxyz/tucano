// Under a message an agent wrote first (Reach.tsx): why now in the words it goes on, asking not to hear of
// it again, and the switches that turn it off.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { settingsPatchError } from '../src/core/settings-patch'
import { PERSONAL_SETTINGS } from '../src/core/policy-people'
import { setLang } from '../src/shared/lang'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { ReachNote, ReachWhy } = await import('../src/renderer/src/components/Reach')

const at = new Date(2027, 0, 11, 10, 12).getTime()
const message = (run: Partial<NonNullable<Message['run']>> = {}): Message => ({
  id: 'm1',
  conversationId: 'dm',
  author: { kind: 'agent', id: 'ana' },
  text: 'A proposta já saiu?',
  at,
  run: { status: 'done', steps: [], by: 'me', reach: { sources: [{ kind: 'deadline', at, text: 'mando a proposta até quinta', conversationId: 'dm', messageId: 'm0' }] }, ...run }
})
const html = (m = message()): string => renderToStaticMarkup(<ReachNote message={m} />)

beforeEach(() => {
  setLang('pt')
  fake = { ...getState(), ready: true, you: 'me' }
})

describe('a message an agent wrote first', () => {
  it('offers why now and not hearing of it again, closed until asked', () => {
    expect(html()).toContain('Por que agora?')
    expect(html()).toContain('Não me avise disso')
    expect(html()).not.toContain('mando a proposta até quinta')
  })
  it('of a change, shows who was left without and what is different now', () => {
    const out = renderToStaticMarkup(<ReachWhy reach={{ sources: [{ kind: 'change', at, text: 'chegou do 36 ao 39', conversationId: 'dm', messageId: 'c', waiting: [{ id: 'w', who: 'Carla', at, text: 'a Carla quer a preta no 38', conversationId: 'dm', messageId: 'w0' }] }] }} />)
    expect(out).toMatch(/Carla, .*a Carla quer a preta no 38.*O que mudou, .*chegou do 36 ao 39/)
    expect(out.match(/Ver a mensagem/g)).toHaveLength(2)
  })
  it('says it is muted, with a way back', () => {
    const m = message()
    const out = html({ ...m, run: { ...m.run!, reach: { ...m.run!.reach!, muted: true } } })
    expect(out).toContain('Não aviso mais disso.')
    expect(out).toContain('Desfazer')
    expect(out).not.toContain('Não me avise disso')
  })
  it('shows nothing under any other message, nor to anyone else', () => {
    expect(html(message({ reach: undefined }))).toBe('')
    expect(html(message({ by: 'bia' }))).toBe('')
  })
  it("is a yes or a no, and each person's own", () => {
    expect(settingsPatchError({ reachOut: false })).toBeUndefined()
    expect(settingsPatchError({ reachOut: 'no' })).toBeDefined()
    expect(PERSONAL_SETTINGS).toContain('reachOut')
  })
})
