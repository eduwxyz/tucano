// The core's model-list diff: only logged-in harnesses are rechecked, and each change is grouped
// by harness and provider prefix before the renderer turns it into toasts.
import { describe, expect, it, vi } from 'vitest'
import { ENGINE_IDS, type EngineId } from '../src/shared/types'
import { refreshModelLists } from '../src/core/model-refresh'

type Status = { loggedIn: boolean }
type Source = Parameters<typeof refreshModelLists>[0]
const statuses = (loggedIn: EngineId[]): Record<EngineId, Status> =>
  Object.fromEntries(ENGINE_IDS.map((e) => [e, { loggedIn: loggedIn.includes(e) }])) as Record<EngineId, Status>
const source = (patch: Partial<Source>): Source => ({
  statuses: statuses([]),
  before: () => ({ models: [] }),
  recheck: async () => {},
  after: () => ({ models: [] }),
  ...patch
})

describe('refreshModelLists', () => {
  it('rechecks only logged-in harnesses and groups added models by prefix', async () => {
    const recheck = vi.fn(async (_engine: EngineId) => {})
    const result = await refreshModelLists(source({
      statuses: statuses(['opencode', 'pi']),
      before: (e) => ({ models: e === 'opencode' ? ['openai/gpt-5.5'] : [] }),
      recheck,
      after: (e) => ({
        models: e === 'opencode' ? ['openai/gpt-5.5', 'openai/GPT-6-Sol', 'openai/GPT-6-Sol Fash', 'opencode/big-pickle'] : []
      })
    }))
    expect(recheck.mock.calls.map(([e]) => e)).toEqual(['opencode', 'pi'])
    expect(result.added).toEqual([
      { engine: 'opencode', prefix: 'openai', names: ['GPT-6-Sol', 'GPT-6-Sol Fash'] },
      { engine: 'opencode', prefix: 'opencode', names: ['big-pickle'] }
    ])
    expect(result.removed).toEqual([])
    expect(result.errors).toEqual([])
  })

  it('keeps the harness list order and names a model with no prefix by its whole id', async () => {
    const result = await refreshModelLists(source({
      statuses: statuses(['pi']),
      after: () => ({ models: ['HungerG-free', 'anthropic/claude-haiku-4-5'] })
    }))
    expect(result.added).toEqual([
      { engine: 'pi', names: ['HungerG-free'] },
      { engine: 'pi', prefix: 'anthropic', names: ['claude-haiku-4-5'] }
    ])
  })

  it('reports removed models separately, in the before list order', async () => {
    const result = await refreshModelLists(source({
      statuses: statuses(['opencode']),
      before: () => ({ models: ['openai/gpt-5.5', 'openai/gpt-4', 'opencode/big-pickle'] }),
      after: () => ({ models: [] })
    }))
    expect(result.added).toEqual([])
    expect(result.removed).toEqual([
      { engine: 'opencode', prefix: 'openai', names: ['gpt-5.5', 'gpt-4'] },
      { engine: 'opencode', prefix: 'opencode', names: ['big-pickle'] }
    ])
  })

  it('gives one error for a harness that cannot list models and still finishes the others', async () => {
    const result = await refreshModelLists(source({
      statuses: statuses(['opencode', 'pi']),
      recheck: async (e) => { if (e === 'pi') throw new Error('pi list failed') },
      after: (e) => e === 'opencode' ? { models: ['openai/GPT-6-Sol'] } : { models: [], error: 'pi list failed' }
    }))
    expect(result.added).toEqual([{ engine: 'opencode', prefix: 'openai', names: ['GPT-6-Sol'] }])
    expect(result.errors).toEqual([{ engine: 'pi', message: 'pi list failed' }])
  })

  it('returns nothing when no list changed', async () => {
    const result = await refreshModelLists(source({
      statuses: statuses(['opencode']),
      before: () => ({ models: ['openai/gpt-5.5'] }),
      after: () => ({ models: ['openai/gpt-5.5'] })
    }))
    expect(result).toEqual({ added: [], removed: [], errors: [] })
  })
})
