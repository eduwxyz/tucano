// The main process renames a workspace that isn't on screen by asking its core, which keeps the name (its own
// setting) and says it back in the summary every list reads.
import { beforeAll, expect, it, vi } from 'vitest'
import { bootCore, type TestCore } from './helpers/core'

let core: TestCore
const rename = async (name: unknown): Promise<Record<string, unknown>> => {
  const before = core.toMain.filter((m) => m['type'] === 'workspace-renamed').length
  core.tell({ type: 'workspace-rename', name })
  await vi.waitFor(() => expect(core.toMain.filter((m) => m['type'] === 'workspace-renamed')).toHaveLength(before + 1))
  return core.toMain.filter((m) => m['type'] === 'workspace-renamed').at(-1)!
}
const summary = (): unknown => core.toMain.filter((m) => m['type'] === 'workspace-summary').at(-1)?.['name']

beforeAll(async () => {
  core = await bootCore()
}, 60_000)

it('keeps the new name and tells it, without touching what the agents call the person', async () => {
  const me = core.connect()
  const before = (await me.call<{ settings: { workspaceName: string } }>('snapshot')).settings.workspaceName
  expect(await rename('Estúdio de fotos')).toEqual({ type: 'workspace-renamed' })
  await vi.waitFor(() => expect(summary()).toBe('Estúdio de fotos'))
  const { settings } = await me.call<{ settings: { workspaceName: string; workspaceLabel?: string } }>('snapshot')
  expect(settings.workspaceLabel).toBe('Estúdio de fotos')
  expect(settings.workspaceName).toBe(before)
})

it('answers with the reason when there is no name to keep', async () => {
  expect((await rename(7))['error']).toBeTruthy()
  expect(summary()).toBe('Estúdio de fotos')
})
