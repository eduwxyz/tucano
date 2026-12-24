// A drawn avatar's finish: the look picker offers felt first, then flat, fur and glass, on any character and
// on the default face; felt is Tucano's own (it says what the agent is doing by its state),
// and a drawn avatar mounts with the chosen material (loaded only when used) and moves through the
// open-bot-avatar states: working while its agent works, a happy mood right after.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { examples } from 'open-bot-avatar'
import type { Agent } from '../src/shared/types'
import { FACE, FELT_LOOK } from '../src/shared/felt'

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
  it('is offered plush first, and saved with the character (flat clears it)', async () => {
    const patch = vi.fn()
    const agent: Pick<Agent, 'name' | 'color' | 'customColor' | 'picture' | 'avatar' | 'avatarFinish'> = { name: 'Lia', color: 'sky', avatar: cat }
    await act(async () => root.render(<LookPicker agent={agent} patch={patch} />))
    expect([...document.querySelectorAll('[role="group"] .look')].map((el) => el.getAttribute('aria-label'))).toEqual(['Pelúcia', 'Liso', 'Vidro'])
    await click('Pelúcia')
    expect(patch).toHaveBeenLastCalledWith({ avatar: cat, avatarFinish: 'felt' })
    await click('Vidro')
    expect(patch).toHaveBeenLastCalledWith({ avatar: cat, avatarFinish: 'glass' })
    await click('Liso')
    expect(patch).toHaveBeenLastCalledWith({ avatar: cat, avatarFinish: undefined })
  })

  it('goes on the default face too, and flat brings back the plain square', async () => {
    const patch = vi.fn()
    await act(async () => root.render(<LookPicker agent={{ name: 'Lia', color: 'sky' }} patch={patch} />))
    expect(document.querySelector('.felt')).not.toBeNull() // only the finish on offer
    expect(document.querySelector('.looks .felt')?.closest('[role="group"]')).not.toBeNull()
    await click('Pelúcia')
    expect(patch).toHaveBeenLastCalledWith(FELT_LOOK)
    await act(async () => root.render(<LookPicker agent={{ name: 'Lia', color: 'sky', ...FELT_LOOK }} patch={patch} />))
    await click('Liso')
    expect(patch).toHaveBeenLastCalledWith({ avatar: undefined, avatarFinish: undefined })
  })

  it('shows and picks the characters in the finish the agent has, and in plush from a picture', async () => {
    const patch = vi.fn()
    const pick = (title: string): Promise<void> => act(async () => void document.querySelector(`[title="${title}"]`)!.dispatchEvent(new window.Event('click', { bubbles: true })))
    await act(async () => root.render(<LookPicker agent={{ name: 'Lia', color: 'sky', ...FELT_LOOK }} patch={patch} />))
    expect(document.querySelector('.look')!.getAttribute('title')).toBe('Rosto padrão')
    await pick(cat.name)
    expect(patch).toHaveBeenLastCalledWith({ avatar: cat, avatarFinish: 'felt', picture: undefined })
    await act(async () => root.render(<LookPicker agent={{ name: 'Lia', color: 'sky' }} patch={patch} />))
    await pick(cat.name)
    expect(patch).toHaveBeenLastCalledWith({ avatar: cat, avatarFinish: undefined, picture: undefined })
    await act(async () => root.render(<LookPicker agent={{ name: 'Lia', color: 'sky', picture: 'data:image/png;base64,AA' }} patch={patch} />))
    await pick(cat.name)
    expect(patch).toHaveBeenLastCalledWith({ avatar: cat, avatarFinish: 'felt', picture: undefined })
  })

  it('mounts with the chosen material and works while its agent works', async () => {
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: cat, avatarFinish: 'glass' }} size={64} busy />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ state: 'working', material: 'GLASS' })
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
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: cat, avatarFinish: 'glass' }} size={22} />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ material: 'GLASS', still: true })
  })

  it('in plush: works, waits on the person, cheers when done and goes back to rest, never through the library', async () => {
    const shown = async (props: { busy?: boolean; asks?: boolean }): Promise<string> => (await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', ...FELT_LOOK }} size={24} {...props} />)), document.querySelector('.felt')!.className)
    expect(await shown({})).toContain('is-idle')
    expect(await shown({ asks: true })).toContain('is-asking')
    expect(await shown({ busy: true, asks: true })).toContain('is-working')
    expect(await shown({})).toContain('is-cheering')
    expect(mounted).toEqual([])
  })

  it('in plush: notices the pointer and jumps at a click, on the row it is in, and cheers a new look but not another agent', async () => {
    vi.useFakeTimers()
    try {
      const show = (props: Partial<Parameters<typeof AgentAvatar>[0]['agent']>, busy = false, still = false): Promise<void> =>
        act(async () => root.render(<button id="row"><AgentAvatar agent={{ name: 'Lia', color: 'sky', ...FELT_LOOK, ...props }} size={24} busy={busy} still={still} /></button>))
      const fire = (type: string): Promise<void> => act(async () => void document.getElementById('row')!.dispatchEvent(new window.Event(type)))
      const face = (): string => document.querySelector('.felt')!.className
      const wait = (ms: number): Promise<void> => act(async () => void vi.advanceTimersByTime(ms))
      await show({})
      await fire('pointerenter')
      expect(face()).toContain('is-noticing')
      await fire('pointerleave')
      expect(face()).not.toContain('is-noticing')
      await fire('click')
      expect(face()).toContain('is-jump')
      await wait(1050)
      expect(face()).not.toContain('is-jump')
      await show({ name: 'Theo', color: 'violet' })
      await wait(250)
      expect(face()).not.toContain('is-jump')
      for (const color of ['rose', 'green', 'teal'] as const) {
        await show({ name: 'Theo', color })
        await wait(250)
        expect(face()).toContain('is-jump')
        await wait(1050)
        expect(face()).not.toContain('is-jump')
      }
      await show({ name: 'Theo', color: 'teal' }, true)
      await fire('click')
      expect(face()).not.toContain('is-jump')
    } finally {
      vi.useRealTimers()
    }
  })

  it('in plush: a small still one (a look to pick) stays put', async () => {
    await act(async () => root.render(<button id="row"><AgentAvatar agent={{ name: 'Lia', color: 'sky', ...FELT_LOOK }} size={30} still /></button>))
    await act(async () => void document.getElementById('row')!.dispatchEvent(new window.Event('click')))
    expect(document.querySelector('.felt')!.className).not.toContain('is-jump')
  })

  it('a character with no plush of its own is drawn flat, and the default face with no finish is the plain square', async () => {
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: { ...cat, id: 'someone-elses' }, avatarFinish: 'felt' }} size={24} />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ material: 'flat' })
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: FACE }} size={24} />))
    expect(document.querySelector('.avatar__eyes')).not.toBeNull()
  })

  it('is flat in a finish this version does not have (an agent from an older server)', async () => {
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: cat, avatarFinish: 'fluffy' as never }} size={64} />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ material: 'flat' })
  })

  it('stays flat without a finish', async () => {
    await act(async () => root.render(<AgentAvatar agent={{ name: 'Lia', color: 'sky', avatar: cat }} size={64} />))
    await settle()
    expect(mounted.at(-1)).toMatchObject({ state: 'idle', material: 'flat' })
  })
})
