import type { ReactElement } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { Nav, Route } from '../../app/Nav'
import { WikiSchemaScreen } from '../Wiki'

let busy = false
let nav: Nav
let reply: () => void
let saving: Promise<void>
const request = vi.fn(() => new Promise<void>((resolve) => { reply = resolve }))

// A loaded editor with a change ready to save. Keep the real navigation and the Save handler.
vi.mock('react', async (original) => ({
  ...await original<object>(),
  useState: (value: unknown) => typeof value === 'boolean'
    ? [busy, (next: boolean) => { busy = next }]
    : [value === null ? 'original' : value, () => {}],
  useEffect: () => {},
}))
vi.mock('../../app/Nav', async (original) => ({ ...await original<object>(), useNav: () => nav }))
vi.mock('../../app/Store', () => ({ useStore: () => ({
  request, launch: (work: () => Promise<void>) => { saving = work() },
}) }))
vi.mock('react-native', () => ({ Text: 'Text', View: 'View', ScrollView: 'ScrollView' }))
vi.mock('expo-file-system', () => ({}))
vi.mock('expo-document-picker', () => ({}))
vi.mock('../../ui/Components', () => ({}))
vi.mock('../../ui/Design', () => ({}))
vi.mock('../../ui/When', () => ({}))
vi.mock('../../ui/Theme', () => ({ useTheme: () => ({}), body: () => ({}) }))
vi.mock('../../ui/L10n', () => ({ t: (key: string) => key }))
vi.mock('../../ui/Scaffolds', () => ({ Screen: 'Screen', BarAction: 'BarAction' }))
vi.mock('../Connectors', () => ({}))
vi.mock('../YouForms', () => ({ YouField: 'YouField' }))

beforeEach(() => {
  busy = false
  request.mockClear()
  nav = new Nav()
  nav.tab = 2
  nav.open(Route.WikiReview)
  nav.open(Route.WikiSchema)
  const screen: ReactElement<{ actions: ReactElement<{ onClick: () => void }> }> = WikiSchemaScreen()
  screen.props.actions.props.onClick()
  expect(request).toHaveBeenCalledWith('wikiSaveSchema', { text: '' })
})

test('a late wiki save closes only its editor after switching tabs', async () => {
  nav.tab = 1
  nav.open(Route.Chat('team'))
  reply()
  await saving
  expect(nav.current.at(-1)?.route).toEqual(Route.Chat('team'))
  expect(nav.stacks[2].map(e => e.route)).toEqual([Route.WikiReview])
})

test('a late wiki save leaves a newly opened copy of the same editor alone', async () => {
  nav.back()
  nav.open(Route.WikiSchema)
  const reopened = nav.current.at(-1)
  reply()
  await saving
  expect(nav.current.at(-1)).toBe(reopened)
})

test('does not accept edits that the pending save would discard', async () => {
  const fieldEnabled = () => {
    const screen = WikiSchemaScreen()
    const scroll = screen.props.children.props.children[1]
    return scroll.props.children.props.enabled ?? true
  }
  expect(fieldEnabled()).toBe(false)
  reply()
  await saving
  expect(fieldEnabled()).toBe(true)
})

test('saving in place goes back to the previous screen', async () => {
  reply()
  await saving
  expect(nav.current.at(-1)?.route).toEqual(Route.WikiReview)
})
