import { describe, expect, test } from 'vitest'
import { Markdown } from '../Markdown'
import { Author, type Message, Snapshot, WikiIndex, WikiPage, arr, obj, plain } from '../Models'
import { assertNotNullOf, env, liveLink, receiveWithin } from './live'

/** Against a real server, when TUCANO_TEST_LINK has its pairing link (never committed, never printed). */
describe.skipIf(!env('TUCANO_TEST_LINK'))('LiveTests', () => {
  test('connects, reads the whole snapshot, and the wiki', async () => {
    const [link, events] = await liveLink()
    const started = Date.now()
    const raw = assertNotNullOf(obj(await link.call('snapshot')))
    const snap = Snapshot.decode(raw)
    console.log(
      `snapshot in ${Date.now() - started} ms: ${snap.agents.length} agents, ${snap.conversations.length} conversations, ${snap.messages.length} messages, ${snap.approvals.length} approvals, ${snap.routines.length} routines, ${snap.memories.length} memories`,
    )
    expect(snap.agents.length > 0 && snap.messages.length > 0).toBe(true)
    expect(snap.messages.every((m) => m.id.length > 0)).toBe(true)
    // The snapshot's answer is marked in the stream, in its place.
    let synced = false
    const until = Date.now() + 10_000
    while (!synced && Date.now() < until) {
      const i = await receiveWithin(events, until - Date.now())
      if (i === null) break
      if (i.kind === 'synced') synced = true
    }
    expect(synced, 'Synced after the snapshot').toBe(true)
    // Nothing the server sent was dropped: a list with one item the app can't read would come out empty.
    const read: Record<string, unknown[]> = {
      agents: snap.agents, conversations: snap.conversations, messages: snap.messages, approvals: snap.approvals,
      routines: snap.routines, memories: snap.memories, connectors: snap.connectors, skills: snap.skills,
      artifacts: snap.artifacts, computers: snap.computers, browsers: snap.browsers, people: snap.people, former: snap.former,
    }
    for (const [key, list] of Object.entries(read)) expect(list.length, key).toBe(arr(raw[key])?.length ?? 0)
    const wiki = await link.call('wiki', WikiIndex)
    console.log(`wiki: ${wiki.pages.length} pages, kinds: ${wiki.kinds.join(', ')}`)
    const first = wiki.pages[0]
    if (first !== undefined) {
      const page = await link.call('wikiPage', { title: first.title }, WikiPage)
      expect(page.title).toBe(first.title)
      console.log(`page '${page.title}': ${Markdown.blocks(page.body).length} blocks`)
    }
    link.stop()
    events.cancel()
  }, 120_000)
})

/** Sends a message and follows the reply live, as the chat does. Only with TUCANO_TEST_SEND (it spends a reply). */
describe.skipIf(!env('TUCANO_TEST_LINK') || !env('TUCANO_TEST_SEND'))('LiveReplyTests', () => {
  test('a message goes up and the reply comes down, live', async () => {
    const name = assertNotNullOf(env('TUCANO_TEST_SEND'))
    const [link, events] = await liveLink()
    const snap = await link.call('snapshot', Snapshot)
    const vera = assertNotNullOf(snap.agents.find((a) => a.name === name))
    const dm = assertNotNullOf(plain(await link.call('openDm', { agentId: vera.id })))
    const sentAt = Date.now()
    await link.call('sendMessage', { conversationId: dm, text: '[teste do app Android] Responda só: ok' })
    let mine = false
    let working = false
    let deltas = 0
    let final: Message | null = null
    while (final === null && Date.now() - sentAt < 120_000) {
      const next = await receiveWithin(events, 120_000 - (Date.now() - sentAt))
      if (next === null) break
      if (next.kind !== 'event') continue
      const e = next.event
      if (e.kind === 'message' && e.message.conversationId === dm) {
        const m = e.message
        if (m.author.kind === 'me' || (snap.you !== null && Author.personId(m.author) === snap.you)) mine = true
        const run = m.run
        if (Author.agentId(m.author) === vera.id && run !== null) {
          if (run.isWorking) working = true
          if (run.status === 'done') final = m
        }
      } else if (e.kind === 'delta') deltas += 1
    }
    console.log(
      `my message: ${mine} | working seen: ${working} | text pieces live: ${deltas} | reply in ${Math.trunc((Date.now() - sentAt) / 1000)} s: ${(final as Message | null)?.text.slice(0, 60) ?? 'none'}`,
    )
    expect(mine && working && final !== null).toBe(true)
    link.stop()
    events.cancel()
  }, 180_000)
})
