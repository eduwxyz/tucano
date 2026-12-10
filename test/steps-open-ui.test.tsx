// A reply's steps while the agent works: one line with what it is doing now, what it last said and its
// last few steps. With several agents at once the whole list filled the conversation (#403), so it opens
// only for whoever turned it on, and a click opens it for anyone.
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Message } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'
import { settingsPatchError } from '../src/core/settings-patch'
import { PERSONAL_SETTINGS } from '../src/core/policy-people'

let fake: State
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { RunSteps } = await import('../src/renderer/src/components/Conversation')

const reply = (status: 'working' | 'done'): Message => ({
  id: 'm1',
  conversationId: 'c1',
  author: { kind: 'agent', id: 'a1' },
  text: '',
  at: Date.now(),
  run: { status, steps: [{ id: 's1', label: 'Lendo arquivo', detail: 'src/app.ts', status: status === 'working' ? 'running' : 'done' }] }
})
const steps = (status: 'working' | 'done'): string => renderToStaticMarkup(<RunSteps message={reply(status)} />)

beforeEach(() => {
  fake = { ...getState(), ready: true }
})

describe("a reply's steps while the agent works", () => {
  it('stay closed as it works when the setting is untouched, keeping the line with what it does now', () => {
    const html = steps('working')
    expect(html).not.toContain('steps__list')
    expect(html).toContain('Lendo arquivo') // the line with what it's doing now
    expect(html).toContain('steps__stop')
    fake = { ...fake, settings: { ...fake.settings, stepsOpen: false } }
    expect(steps('working')).not.toContain('steps__list')
  })

  it('open as it works for whoever turned the setting on', () => {
    fake = { ...fake, settings: { ...fake.settings, stepsOpen: true } }
    const html = steps('working')
    expect(html).toContain('steps__list')
    expect(html).toContain('Lendo arquivo')
  })

  it('are closed after the reply either way', () => {
    expect(steps('done')).not.toContain('steps__list')
    fake = { ...fake, settings: { ...fake.settings, stepsOpen: true } }
    expect(steps('done')).not.toContain('steps__list')
  })

  it("the setting takes a yes or a no, nothing else, and is each person's own", () => {
    expect(settingsPatchError({ stepsOpen: false })).toBeUndefined()
    expect(settingsPatchError({ stepsOpen: null })).toBeUndefined()
    expect(settingsPatchError({ stepsOpen: 'no' })).toBeDefined()
    expect(PERSONAL_SETTINGS).toContain('stepsOpen')
  })
})
