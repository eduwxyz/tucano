// Through the real core: an agent set to read and write keeps the wiki while it answers, its write
// turns into a version with the agent as the author, and the same agent set back to read only is not
// given the tool at all.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Agent, Message, Person, WikiVersion } from '../src/shared/types'
import { setLang } from '../src/shared/lang'
import { bootCore, type Client, type TestCore } from './helpers/core'

let ana: Client
let lia: Agent
let dm: string
let core: TestCore
const crashes: unknown[] = []
const onCrash = (e: unknown): void => void crashes.push(e)

const until = async (ok: () => boolean | Promise<boolean>, ms = 8000): Promise<void> => {
  const end = Date.now() + ms
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 25))
  }
}
const ask = (text: string): Promise<void> => ana.call('sendMessage', { conversationId: dm, text })
const settled = async (since: number): Promise<Message> => {
  let last: Message | undefined
  await until(async () => {
    const snap = await ana.call<{ messages: Message[] }>('snapshot')
    last = snap.messages.filter((m) => m.conversationId === dm && m.author.kind === 'agent' && m.at >= since && m.run?.status !== 'working').at(-1)
    return !!last
  })
  return last!
}

beforeAll(async () => {
  process.env['TUCANO_LOCALE'] = 'en-US'
  setLang('en')
  process.on('unhandledRejection', onCrash)
  process.on('uncaughtException', onCrash)
  core = await bootCore({ server: true })
  ana = core.connect()
  await ana.call('setMyName', { name: 'Ana' })
  const snap = await ana.call<{ agents: Agent[] }>('snapshot')
  lia = snap.agents.find((a) => a.handle === 'lia')!
  dm = await ana.call<string>('openDm', { agentId: lia.id })
}, 40_000)
afterAll(() => {
  process.off('unhandledRejection', onCrash)
  process.off('uncaughtException', onCrash)
  setLang('pt')
})

describe('an agent that keeps the wiki', () => {
  it('(setup) one plain reply first, so the local tool server is up', async () => {
    await ana.call('saveAgent', { agent: { ...lia, wiki: 'read_write' }, channelIds: [] })
    const at = Date.now()
    await ask('oi')
    expect((await settled(at)).run).toMatchObject({ status: 'done' })
  })

  it('writes the page it was asked to write, and the version says it was her', async () => {
    const at = Date.now()
    await ask('note in the wiki: Trip to Morretes | Train over the Serra do Mar in February.')
    const reply = await settled(at)
    expect(reply.text).toContain('I noted it in the wiki')
    const step = reply.run!.steps.find((s) => s.label.includes('Created in the wiki'))!
    expect(step).toMatchObject({ detail: 'Trip to Morretes', status: 'done' })
    const page = await ana.call<{ title: string; body: string } | null>('wikiPage', { title: 'Trip to Morretes' })
    expect(page?.body).toContain('Train over the Serra do Mar in February.')
    const history = await ana.call<WikiVersion[]>('wikiHistory', { title: 'Trip to Morretes' })
    expect(history[0]).toMatchObject({ by: lia.id, action: 'create' })
  })

  it('adds to the page it already wrote, instead of writing over it', async () => {
    const at = Date.now()
    await ask('note in the wiki: Trip to Morretes | We stayed three days.')
    const reply = await settled(at)
    expect(reply.run!.steps.some((s) => s.label.includes('Wrote in the wiki'))).toBe(true)
    const page = await ana.call<{ body: string }>('wikiPage', { title: 'Trip to Morretes' })
    expect(page.body).toContain('Train over the Serra do Mar in February.')
    expect(page.body).toContain('We stayed three days.')
  })

  it('corrects a passage through the same tool, and leaves the rest of the page alone', async () => {
    const at = Date.now()
    await ask('fix in the wiki: Trip to Morretes | three days => four days')
    const reply = await settled(at)
    expect(reply.run!.steps.some((s) => s.label.includes('Corrected in the wiki'))).toBe(true)
    const page = await ana.call<{ body: string }>('wikiPage', { title: 'Trip to Morretes' })
    expect(page.body).toContain('We stayed four days.')
    expect(page.body).toContain('Train over the Serra do Mar in February.')
  })

  it('keeps her DM writes private when someone joins, and keeps new ones private too', async () => {
    const { code } = await ana.call<{ code: string }>('createInvite', { role: 'member' })
    const joined = await core.ask<{ data: { person: Person } }>({ type: 'join', code, name: 'Bia' }, 'join-result')
    const bia = core.connect(joined.data.person.id)
    expect(await bia.call('wikiPage', { title: 'Trip to Morretes' })).toBeNull()
    const at = Date.now()
    await ask('note in the wiki: Another private trip | Ana only.')
    expect((await settled(at)).run?.status).toBe('done')
    expect(await bia.call('wikiPage', { title: 'Another private trip' })).toBeNull()
    expect(await ana.call('wikiPage', { title: 'Another private trip' })).toMatchObject({ title: 'Another private trip' })
  })

  it('is not given the tool once it is back to reading, and the run says so', async () => {
    await ana.call('saveAgent', { agent: { ...lia, wiki: 'read' }, channelIds: [] })
    const at = Date.now()
    await ask('note in the wiki: Another page | This must not land.')
    const reply = await settled(at)
    expect(reply.run!.steps.some((s) => s.label.includes('Wrote in the wiki'))).toBe(false)
    expect(await ana.call('wikiPage', { title: 'Another page' })).toBeNull()
    expect(await ana.call<WikiVersion[]>('wikiHistory', { title: 'Another page' })).toEqual([])
  })

  it('nobody crashed on the way', () => {
    expect(crashes).toEqual([])
  })
})
