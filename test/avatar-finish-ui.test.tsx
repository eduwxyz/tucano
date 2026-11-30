// A drawn avatar's finish: the look picker offers flat, fur and glass once a drawn character is chosen,
// and a drawn avatar mounts with the chosen material (loaded only when used) and moves through the
// open-bot-avatar states: working while its agent works, a happy mood right after.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { examples } from 'open-bot-avatar'
import type { Agent } from '../src/shared/types'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
const mounted: Record<string, unknown>[] = []
vi.mock('open-bot-avatar/dom', () => ({
  mountAvatar: (_host: unknown, options: Record<string, unknown>) => {
    mounted.push({ ...options })
    return {
      update: (o: Record<string, unknown>): void => void mounted.push({ ...mounted.at(-1), ...o }),
      destroy: (): void => {}
    }
  }
}))
vi.mock('open-bot-avatar/materials/fluffy', () => ({ fluffy: 'FUR' }))
vi.mock('open-bot-avatar/materials/glass', () => ({ glass: 'GLASS' }))
const { createRoot } = await import('react-dom/client')
const { LookPicker } = await import('../src/renderer/src/components/Pages')
const { AgentAvatar } = await import('../src/renderer/src/components/ui')

const cat = examples[0]!
let root: Root
beforeEach(() => ((mounted.length = 0), (root = createRoot(document.getElementById('root')!))))
afterEach(() => act(() => root.unmount()))
const click = (label: string): Promise<void> => act(async () => void document.querySelector(`[aria-label="${label}"]`)!.dispatchEvent(new window.Event('click', { bubbles: true })))
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 0)))

describe('a drawn avatar’s finish', () => {
  it('is offered once a drawn character is chosen, and saved as fur or glass (flat clears it)', async () => {
    const patch = vi.fn()
    const agent: Pick<Agent, 'name' | 'color' | 'customColor' | 'picture' | 'avatar' | 'avatarFinish'> = { name: 'Lia', color: 'sky', avatar: cat }
    await act(async () => root.render(<LookPicker agent={agent} patch={patch} />))
    await click('Felpudo')
    expect(patch).toHaveBeenLastCalledWith({ avatarFinish: 'fluffy' })
    await click('Vidro')
    expect(patch).toHaveBeenLastCalledWith({ avatarFinish: 'glass' })
    await click('Liso')
    expect(patch).toHaveBeenLastCalledWith({ avatarFinish: undefined })
  })

  it('is not offered without a drawn character', async () => {
    await act(async () => root.render(<LookPicker agent={{ name: 'Lia', color: 'sky' }} patch={vi.fn()} />))
    expect(document.querySelector('[aria-label="Felpudo"]')).toBeNull()
  })

  it('mounts with the chosen material and works while its agent works', async () => {
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: cat, avatarFinish: 'fluffy' }} size={64} busy />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ state: 'working', material: 'FUR' })
  })

  it('takes a new finish on an avatar already drawn', async () => {
    const agent = { name: 'Lia', color: 'sky' as const, avatar: cat }
    await act(async () => root.render(<AgentAvatar agent={agent} size={64} />))
    await settle()
    await act(async () => root.render(<AgentAvatar agent={{ ...agent, avatarFinish: 'glass' }} size={64} />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ material: 'GLASS' })
  })

  it('wears its finish when small and still too (a list, the Team board)', async () => {
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: cat, avatarFinish: 'fluffy' }} size={22} />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ material: 'FUR', still: true })
  })

  it('stays flat without a finish', async () => {
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: cat }} size={64} />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ state: 'idle', material: 'flat' })
  })
})
