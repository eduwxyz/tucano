import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import { skill, skillPort } from './helpers/skill-archive'

const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
const { getState } = await import('../src/renderer/src/store')
const { createRoot } = await import('react-dom/client')
const { SkillsPage } = await import('../src/renderer/src/components/Skills')
const { Dialogs } = await import('../src/renderer/src/components/Dialogs')

let root: Root
let port: Awaited<ReturnType<typeof skillPort>>
const calls = () => port.requests.map(({ method, params }) => [method, params])
const saved = async (index: number, name: string): Promise<void> => act(async () => {
  port.emit({ type: 'skill', skill: { ...getState().skills.find((s) => s.name === name)!, state: 'archived' } })
  port.reply(index)
})
const render = async (show = true): Promise<void> => act(async () => root.render(<>{show && <SkillsPage />}<Dialogs /></>))
const click = async (el: Element): Promise<void> => act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
const tick = async (box: HTMLInputElement): Promise<void> => {
  box.checked = !box.checked
  await click(box)
}
const button = (name: string, within: ParentNode = document): HTMLButtonElement =>
  [...within.querySelectorAll('button')].find((el) => el.textContent?.trim() === name)!
const all = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.skill-selection input')!
const boxes = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.skill-row input')]
const count = (): string | null => document.querySelector('[role="status"]')!.textContent
const dialog = (): Element => document.querySelector('[role="dialog"]')!
const archive = (): HTMLButtonElement => button('Archive selected')
const confirm = (): Promise<void> => click(button('Archive selected', dialog()))

beforeEach(async () => {
  root = createRoot(document.getElementById('root')!)
  port = await skillPort([skill('first'), skill('proposal', 'pending'), skill('keep'), skill('old', 'archived'), { ...skill('linked'), source: '/fixture/SKILL.md' }])
})
afterEach(async () => {
  await act(async () => root.unmount())
  setLang('pt')
})

it('selects just the active rows, allows exceptions, and keeps the selection on cancel', async () => {
  await render()
  expect(archive().disabled).toBe(true)
  expect(all().closest('label')?.textContent).toContain('Select all visible skills')
  expect(boxes().map((box) => box.getAttribute('aria-label'))).toEqual(['Select skill “first”', 'Select skill “keep”', 'Select skill “linked”'])
  expect(document.querySelector('button input[type="checkbox"]')).toBeNull()
  await tick(all())
  expect(count()).toBe('3 selected')
  await tick(boxes()[1]!)
  expect(all().indeterminate).toBe(true)
  expect(count()).toBe('2 selected')
  await click(archive())
  expect(dialog().getAttribute('aria-label')).toBe('Archive 2 skills?')
  expect(dialog().textContent).toContain('Linked source files stay unchanged')
  await click(button('Cancel', dialog()))
  expect(calls()).toEqual([])
  expect(boxes().map((box) => box.checked)).toEqual([true, false, true])
  await click(archive())
  await confirm()
  await saved(0, 'first')
  await saved(1, 'linked')
  expect(calls()).toEqual([
    ['archiveSkill', { id: 'id-first', archived: true }],
    ['archiveSkill', { id: 'id-linked', archived: true }]
  ])
  expect(count()).toBe('0 selected')
  expect(getState().toasts.map((t) => t.text)).toEqual(['2 skills are archived.'])
})

it('keeps the guard through remounts and retains only failures for retry when it finishes away', async () => {
  await render()
  await tick(all())
  await click(archive())
  await render(false)
  await render()
  expect(archive().disabled).toBe(true)
  await confirm()
  await render(false)
  await render()
  expect(archive().disabled).toBe(true)
  expect([all(), ...boxes()].every((box) => box.disabled)).toBe(true)
  expect(count()).toBe('Archiving…')
  await click(archive())
  expect(dialog()).toBeNull()
  expect(calls()).toHaveLength(1)
  await saved(0, 'first')
  await act(async () => port.reply(1, { error: 'Refused' }))
  await render(false)
  await saved(2, 'linked')
  await render()
  expect(calls()).toHaveLength(3)
  expect(boxes().map((box) => box.checked)).toEqual([true])
  expect(getState().toasts.map((t) => t.text)).toEqual(['2 skills are archived. 1 skill couldn’t be archived and remains selected.'])
  await click(archive())
  expect(dialog().getAttribute('aria-label')).toBe('Archive 1 skill?')
  await confirm()
  expect(calls()).toHaveLength(4)
  expect(calls().at(-1)).toEqual(['archiveSkill', { id: 'id-keep', archived: true }])
  await saved(3, 'keep')
  expect(getState().selectedSkills.size).toBe(0)
})

it('never expands the confirmed selection to new arrivals or archives a stale row', async () => {
  await render()
  await tick(all())
  await click(archive())
  await act(async () => {
    port.emit({ type: 'skill', skill: skill('first', 'archived') })
    port.emit({ type: 'skill_removed', id: 'id-keep' })
    port.emit({ type: 'skill', skill: skill('new') })
  })
  await confirm()
  expect(calls()).toEqual([['archiveSkill', { id: 'id-linked', archived: true }]])
  await saved(0, 'linked')
  expect(boxes()[0]!.checked).toBe(false)
})

it('unchecks a queued skill after reactivation and unlocks the list after a silent request', async () => {
  await render()
  await tick(boxes()[0]!)
  await tick(boxes()[1]!)
  await click(archive())
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    await confirm()
    await act(async () => {
      port.emit({ type: 'skill', skill: skill('keep', 'archived') })
      port.emit({ type: 'skill', skill: skill('keep') })
    })
    expect(boxes().map((box) => box.checked)).toEqual([true, false, false])
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
    expect(calls()).toEqual([['archiveSkill', { id: 'id-first', archived: true }]])
    expect([all(), ...boxes()].every((box) => !box.disabled)).toBe(true)
    expect(count()).toBe('0 selected')
    expect(getState().toasts.map((t) => t.text)).toEqual([
      'Couldn’t confirm the archive for 1 skill. Check Skills before retrying. 1 skill changed in the meantime.'
    ])
    await tick(boxes()[1]!)
    expect(archive().disabled).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it('clears selected rows and keeps navigation separate from selection', async () => {
  await render()
  await tick(boxes()[0]!)
  expect(count()).toBe('1 selected')
  await click(button('Clear selection'))
  expect(count()).toBe('0 selected')
  await click(document.querySelectorAll('button.skill-line')[2]!)
  expect(document.querySelector('h1')?.textContent).toBe('linked')
  expect(calls()).toEqual([])
})

it('prevents a second archive from the detail page while the batch is waiting, then allows individual archive and restore', async () => {
  await render()
  await tick(boxes()[2]!)
  await click(archive())
  await confirm()
  await click(document.querySelectorAll('button.skill-line')[2]!)
  const single = button('Archive')
  expect(getState().skillArchive?.phase).toBe('archiving')
  expect(calls()).toHaveLength(1)
  await click(single)
  expect(calls()).toEqual([['archiveSkill', { id: 'id-linked', archived: true }]])
  expect(single.disabled).toBe(true)

  await act(async () => port.reply(0, { error: 'Refused' }))
  expect(button('Archive').disabled).toBe(false)
  await click(button('Archive'))
  expect(calls()[1]).toEqual(['archiveSkill', { id: 'id-linked', archived: true }])
  await saved(1, 'linked')
  expect(count()).toBe('0 selected')
  await click(document.querySelector('.read-group h2 button')!)
  const row = [...document.querySelectorAll('.skill-line--off')].find((el) => el.textContent?.includes('linked'))!
  await click(button('Reactivate', row))
  expect(calls()[2]).toEqual(['archiveSkill', { id: 'id-linked', archived: false }])
  await act(async () => {
    port.emit({ type: 'skill', skill: skill('linked') })
    port.reply(2)
  })
  expect(boxes().map((box) => box.checked)).toEqual([false, false, false])
})

it('forgets stale selections even when a skill is later reactivated', async () => {
  await render()
  await tick(all())
  await act(async () => {
    port.emit({ type: 'skill', skill: skill('first', 'archived') })
    port.emit({ type: 'skill_removed', id: 'id-keep' })
    port.emit({ type: 'skill_removed', id: 'id-linked' })
  })
  expect(document.querySelector('.skill-selection')).toBeNull()
  await act(async () => port.emit({ type: 'skill', skill: skill('first') }))
  expect(count()).toBe('0 selected')
  expect(archive().disabled).toBe(true)
})

it('keeps members read-only', async () => {
  getState().people[0]!.role = 'member'
  await render()
  expect(document.querySelectorAll('button.skill-line')).toHaveLength(3)
  expect(document.querySelector('input[type="checkbox"], .skill-selection')).toBeNull()
  expect(calls()).toEqual([])
})

it('checks admin rights again before sending a confirmed batch', async () => {
  await render()
  await tick(all())
  await click(archive())
  await act(async () => port.emit({ type: 'people', people: [{ ...getState().people[0]!, role: 'member' }] }))
  await confirm()
  expect(calls()).toEqual([])
  expect(getState().selectedSkills.size).toBe(0)
})
