// Lending this computer from a server's own page (src/main/lending.ts). The page may be anyone's: it asks, and only
// the person, in the app's own dialog, gives.
import { describe, expect, it, vi } from 'vitest'
import { LendingDesk, type LendingDeps } from '../src/main/lending'
import { lendingAsk, placeLabel } from '../src/shared/servers'

const desk = (o: { yes?: boolean; node?: boolean; net?: boolean; servers?: number; folders?: string[]; pick?: string; why?: string } = {}) => {
  const s = { name: 'ana.example.com', node: !!o.node, net: !!o.net }
  const deps = {
    server: vi.fn((id: string) => (id === 's1' ? s : undefined)),
    lentTo: () => o.servers ?? 1,
    set: vi.fn(),
    name: () => 'MacBook de Ana',
    info: () => ({ apps: [], folders: o.folders ?? ['/Users/ana/dev'], links: [{ serverId: 's1', origin: 'https://ana.example.com', state: 'connected' as const }], nets: [], device: 'mac-1' }),
    folder: vi.fn(async () => o.why),
    confirm: vi.fn(async () => o.yes ?? true),
    pick: vi.fn(async () => o.pick)
  } satisfies LendingDeps
  return { deps, desk: new LendingDesk(deps) }
}

describe('what a page is told', () => {
  it('a server it is not lent to hears neither the folders nor the line', () => {
    expect(desk().desk.state('s1')).toEqual({ name: 'MacBook de Ana', on: false, net: false, folders: [], device: 'mac-1' })
  })
  it('one it is lent to hears both', () => {
    expect(desk({ node: true }).desk.state('s1')).toMatchObject({ on: true, state: 'connected', folders: ['/Users/ana/dev'] })
  })
  it('an unknown server hears nothing', () => expect(desk().desk.state('nope')).toBeNull())
})

describe('what a page asks', () => {
  it('lending and the internet wait for a yes, asked with the address', async () => {
    const no = desk({ yes: false })
    expect(await no.desk.ask('s1', { do: 'lend' })).toEqual({ done: false })
    expect(await no.desk.ask('s1', { do: 'net-on' })).toEqual({ done: false })
    expect(no.deps.confirm.mock.calls.every(([message]: unknown[]) => String(message).includes('ana.example.com'))).toBe(true)
    expect(no.deps.set).not.toHaveBeenCalled()
    const yes = desk()
    expect(await yes.desk.ask('s1', { do: 'lend' })).toEqual({ done: true })
    expect(yes.deps.set).toHaveBeenCalledWith('s1', true, 'node')
  })

  it('taking back is done at once', async () => {
    const t = desk({ node: true, net: true })
    await t.desk.ask('s1', { do: 'stop' })
    await t.desk.ask('s1', { do: 'net-off' })
    expect(t.deps.confirm).not.toHaveBeenCalled()
    expect(t.deps.set.mock.calls).toEqual([['s1', false, 'node'], ['s1', false, 'net']])
  })

  it('a folder is the one the person picks, never one the page names', async () => {
    const t = desk({ node: true, pick: '/Users/ana/loja' })
    expect(await t.desk.ask('s1', { do: 'add-folder' })).toEqual({ done: true })
    expect(t.deps.folder).toHaveBeenCalledWith('add', '/Users/ana/loja')
    expect(lendingAsk({ do: 'add-folder', path: '/etc' })).toEqual({ do: 'add-folder' })
  })

  it('a folder that cannot be lent says why; none picked is a no', async () => {
    expect(await desk({ node: true, pick: '/etc', why: 'fora da sua pasta' }).desk.ask('s1', { do: 'add-folder' })).toEqual({ done: false, error: 'fora da sua pasta' })
    expect(await desk({ node: true }).desk.ask('s1', { do: 'add-folder' })).toEqual({ done: false })
  })

  it('a server it is not lent to touches no folder', async () => {
    const t = desk({ pick: '/Users/ana/loja' })
    await t.desk.ask('s1', { do: 'add-folder' })
    await t.desk.ask('s1', { do: 'remove-folder', path: '/Users/ana/dev' })
    expect(t.deps.pick).not.toHaveBeenCalled()
    expect(t.deps.folder).not.toHaveBeenCalled()
  })

  it('one dialog at a time', async () => {
    const t = desk()
    let answer = (_: boolean): void => {}
    t.deps.confirm.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    const first = t.desk.ask('s1', { do: 'lend' })
    expect(await t.desk.ask('s1', { do: 'net-on' })).toEqual({ done: false })
    answer(true)
    expect(await first).toEqual({ done: true })
    expect(t.deps.confirm).toHaveBeenCalledTimes(1)
  })

  it('forgotten while the dialog was up: nothing is lent', async () => {
    const t = desk()
    t.deps.confirm.mockImplementationOnce(async () => (t.deps.server.mockReturnValue(undefined), true))
    expect(await t.desk.ask('s1', { do: 'lend' })).toEqual({ done: false })
    expect(t.deps.set).not.toHaveBeenCalled()
  })
})

it('reads only what it knows how to do', () => {
  for (const bad of [null, 'lend', {}, { do: 'erase' }, { do: 'remove-folder' }, { do: 'remove-folder', path: 1 }]) expect(lendingAsk(bad)).toBeNull()
  expect(lendingAsk({ do: 'remove-folder', path: '/a' })).toEqual({ do: 'remove-folder', path: '/a' })
})

it("a server's name for the lists is one short line", () => {
  expect(placeLabel('  Costa\n Lima ‮ ')).toBe('Costa Lima')
  expect(placeLabel('x'.repeat(200))).toHaveLength(60)
  expect(placeLabel('   ')).toBeUndefined()
  expect(placeLabel(7)).toBeUndefined()
})
