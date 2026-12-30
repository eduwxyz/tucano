// A workspace's own window: the name typed where it stands, the picture's ways in, and pausing, copying and
// deleting it, each in words. The main process is a stand-in that keeps what it is told.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { WorkspaceList, WorkspaceSummary } from '../src/shared/workspaces'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true, matchMedia: () => ({ matches: false }) })

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
const svgFile = { name: 'mark.svg', type: 'image/svg+xml', size: SVG.length, text: async () => SVG }
let list: WorkspaceList
let tell: (l: WorkspaceList) => void = () => {}
const change = (id: string, p: Partial<WorkspaceSummary>): void => tell((list = { ...list, workspaces: list.workspaces.map((w) => (w.id === id ? { ...w, ...p } : w)) }))
const api = {
  list: async () => list,
  subscribe: (cb: (l: WorkspaceList) => void) => ((tell = cb), () => {}),
  rename: vi.fn(async (id: string, name: string) => change(id, { name })),
  setPicture: vi.fn(async (id: string, picture: string) => change(id, { picture })),
  setPaused: vi.fn(async (paused: boolean, id: string) => change(id, { paused })),
  switch: vi.fn(async () => {}),
  delete: vi.fn(async (id: string) => tell((list = { ...list, workspaces: list.workspaces.filter((w) => w.id !== id) })))
}
Object.assign(window, { tucano: { workspaces: api } })
vi.mock('../src/renderer/src/store', async (original) => ({ ...(await original<typeof import('../src/renderer/src/store')>()), openDialog: vi.fn(), toast: vi.fn() }))

const { createRoot } = await import('react-dom/client')
const { openDialog, toast } = await import('../src/renderer/src/store')
const { WorkspacePage } = await import('../src/renderer/src/components/WorkspacePage')

let root: Root
const onClose = vi.fn()
const settle = (): Promise<void> => act(async () => new Promise((r) => setTimeout(r, 10)))
const show = async (id: string): Promise<void> => {
  await act(async () => root.render(<WorkspacePage id={id} onClose={onClose} />))
  await settle()
}
const props = (el: Element): Record<string, (e: unknown) => void> => Object.entries(el).find(([k]) => k.startsWith('__reactProps'))![1] as Record<string, (e: unknown) => void>
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined
const click = async (el: Element | null | undefined): Promise<void> => {
  await act(async () => void el!.dispatchEvent(new window.Event('click', { bubbles: true })))
  await settle()
}
const name = (): HTMLInputElement => document.querySelector('.ws-page .form-title')!
const type = async (value: string): Promise<void> => {
  await act(async () => props(name())['onChange']!({ target: { value } }))
  await act(async () => props(name())['onBlur']!({}))
  await settle()
}

beforeEach(() => {
  setLang('pt')
  const w = (id: string, n: string, p: Partial<WorkspaceSummary> = {}): WorkspaceSummary => ({ id, name: n, isDefault: false, paused: false, unread: 0, approvals: 0, status: 'ready', ...p })
  list = { selected: 'w1', workspaces: [w('w1', 'Loja da Ana', { isDefault: true }), w('w2', 'Estúdio')] }
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.clearAllMocks()
})

describe("a workspace's window", () => {
  it('renames the one on screen or any other, and an empty name goes back to what it was', async () => {
    await show('w2')
    expect(name().value).toBe('Estúdio')
    await type('  Estúdio de fotos ')
    expect(api.rename).toHaveBeenCalledWith('w2', 'Estúdio de fotos')
    await type('   ')
    expect(api.rename).toHaveBeenCalledTimes(1)
    expect(name().value).toBe('Estúdio de fotos')
  })

  it('says why a name was not kept, and puts the old one back', async () => {
    api.rename.mockRejectedValueOnce(new Error("Error invoking remote method 'workspaces:rename': Error: Workspace is unavailable"))
    await show('w1')
    await type('Outro')
    expect(toast).toHaveBeenCalledWith('Workspace is unavailable')
    expect(name().value).toBe('Loja da Ana')
  })

  it('changes the picture by a paste, a drop, or a link, and takes it off', async () => {
    await show('w1')
    const area = document.querySelector('.ws-page__top')!.parentElement!
    expect(document.querySelector('.ws-page__draw')).toBeNull()
    await act(async () => props(area)['onPaste']!({ preventDefault() {}, clipboardData: { items: [{ type: 'image/svg+xml', getAsFile: () => svgFile }] } }))
    await settle()
    expect(api.setPicture).toHaveBeenLastCalledWith('w1', expect.stringMatching(/^data:image\/svg\+xml;base64,/))
    expect(document.querySelector('.ws-page__pic img')).not.toBeNull()
    await act(async () => props(area)['onDrop']!({ preventDefault() {}, dataTransfer: { files: [svgFile] } }))
    await settle()
    expect(api.setPicture).toHaveBeenCalledTimes(2)

    await click(document.querySelector('.ws-page__pic'))
    await click(button('Usar um link'))
    await act(async () => props(document.querySelector('.ws-page__link input')!)['onChange']!({ target: { value: 'https://example.com/mark.png' } }))
    await act(async () => props(document.querySelector('.ws-page__link')!)['onSubmit']!({ preventDefault() {} }))
    await settle()
    expect(api.setPicture).toHaveBeenLastCalledWith('w1', 'https://example.com/mark.png')
    // it went in: the ways to pick one close
    expect(document.querySelector('.ws-page__draw')).toBeNull()

    await click(document.querySelector('.ws-page__pic'))
    await click(button('Tirar'))
    expect(api.setPicture).toHaveBeenLastCalledWith('w1', '')
    expect(document.querySelector('.ws-page__pic img')).toBeNull()
  })

  it('pauses and resumes it, and opens the form of its copy', async () => {
    await show('w2')
    await click(button('Pausar'))
    expect(api.setPaused).toHaveBeenLastCalledWith(true, 'w2')
    expect(document.body.textContent).toContain('O time está pausado')
    await click(button('Retomar'))
    expect(api.setPaused).toHaveBeenLastCalledWith(false, 'w2')
    await click(button('Duplicar…'))
    expect(openDialog).toHaveBeenCalledWith({ kind: 'workspaces', copy: 'w2' })
  })

  it("offers to delete any but the first one, and closes once it's gone", async () => {
    await show('w1')
    expect(button('Excluir…')).toBeUndefined()
    expect(document.body.textContent).toContain('Este foi o primeiro, e não pode ser excluído.')
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await show('w2')
    expect(onClose).not.toHaveBeenCalled()
    await click(button('Excluir…'))
    expect(api.delete).toHaveBeenCalledWith('w2')
    expect(onClose).toHaveBeenCalled()
  })

  it('goes to one that is not on screen', async () => {
    await show('w1')
    expect(button('Abrir')).toBeUndefined()
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await show('w2')
    await click(button('Abrir'))
    expect(api.switch).toHaveBeenCalledWith('w2')
  })
})
