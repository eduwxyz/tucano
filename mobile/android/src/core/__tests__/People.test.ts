import { describe, expect, test } from 'vitest'
import { Link } from '../Link'
import { Author, type DecodableLike, Memory, Message, Person, Question, Snapshot, decodeWith, parseJSON } from '../Models'
import { Pairing } from '../Pairing'
import { Incoming } from '../Wire'
import { assertNotNullOf, env, receiveWithin } from './live'

/** A Tucano shared by several people (src/core/people.ts), as the app reads it. */
describe('PeopleTests', () => {
  const decode = <T,>(json: string, type: DecodableLike<T>): T => decodeWith(parseJSON(json), type)

  test("a person's message is theirs, an older server's 'me' still reads as a person", () => {
    const m = decode('{"id":"m","conversationId":"c","author":{"kind":"person","id":"p1"},"text":"Oi","at":1}', Message)
    expect(m.author).toEqual(Author.Person('p1'))
    expect(Author.personId(m.author) === 'p1' && Author.isHuman(m.author) && Author.agentId(m.author) === null).toBe(true)
    const old = decode('{"id":"m","conversationId":"c","author":{"kind":"me"},"text":"Oi","at":1}', Message)
    expect(old.author).toEqual(Author.Me)
    expect(Author.isHuman(old.author)).toBe(true)
    const agent = decode('{"id":"m","conversationId":"c","author":{"kind":"agent","id":"a"},"text":"","at":1}', Message)
    expect(Author.isHuman(agent.author)).toBe(false)
  })

  test("the snapshot says who I am, who's in, and what waits on me", () => {
    const s = decode(
      `
      {"agents":[],"messages":[],"you":"p2","needsName":false,
       "people":[{"id":"p1","name":"Eduardo","role":"owner","about":""},{"id":"p2","name":"Ana Souza","role":"member","about":"vendas","delegateTo":"p1","delegateUntil":99999999999999}],
       "former":[{"id":"p0","name":"Bia"}],
       "inbox":{"approvals":[],"questions":[{"id":"q","conversationId":"c","agentId":"a","text":"Pra quando?","askedTo":"p2","requestedBy":"p1","state":"open","deadlineAt":1,"createdAt":1}],"proposals":[{"id":"x"}]}}
      `,
      Snapshot,
    )
    expect(s.you === 'p2' && s.people.length === 2 && s.former[0]?.name === 'Bia').toBe(true)
    expect(s.people[1].covering() === 'p1' && !s.people[1].isAdmin && s.people[0].isAdmin).toBe(true)
    expect(s.inbox?.questions[0]?.askedTo === 'p2' && s.inbox.proposals.length === 1).toBe(true)
    const older = decode('{"agents":[],"messages":[]}', Snapshot)
    expect(older.you === null && older.people.length === 0 && older.inbox === null).toBe(true)
  })

  test("a question in someone's DM waits for their yes before it reaches another person", () => {
    const q = decode('{"id":"q","agentId":"a","text":"?","askedTo":"p2","requestedBy":"p1","confirm":"pending","state":"open","deadlineAt":1,"createdAt":1}', Question)
    expect(q.needsConfirm && q.conversationId === null).toBe(true)
  })

  test('people and the inbox come down the stream', () => {
    const people = Incoming.parse('message', '{"event":{"type":"people","people":[{"id":"p1","name":"Ana","role":"admin","about":""}],"former":[]}}')
    if (people?.kind !== 'event' || people.event.kind !== 'people') throw new Error('people')
    expect(people.event.people[0]?.role === 'admin' && people.event.former.length === 0).toBe(true)
    const inbox = Incoming.parse('message', '{"event":{"type":"inbox","inbox":{"approvals":[],"questions":[]}}}')
    if (inbox?.kind !== 'event' || inbox.event.kind !== 'inbox') throw new Error('inbox')
    expect(inbox.event.inbox.questions.length).toBe(0)
  })

  test("a memory is someone's own, or an agent's", () => {
    const own = decode('{"id":"m","text":"x","scope":"person:p1"}', Memory)
    expect(own.person === 'p1' && own.agentScope === null).toBe(true)
    const old = decode('{"id":"m","text":"x","scope":"me"}', Memory)
    expect(old.person).toBe('me')
    const agents = decode('{"id":"m","text":"x","scope":"agent-1"}', Memory)
    expect(agents.person === null && agents.agentScope === 'agent-1').toBe(true)
  })

  test('@ calls a person by the first name, plain', () => {
    for (const [name, handle] of [
      ['Ana Souza', 'ana'],
      ['João Pedro', 'joao'],
      ['  Élise ', 'elise'],
      ["O'Neil", 'oneil'],
    ]) {
      expect(new Person({ id: 'p', name }).handle, name).toBe(handle)
    }
  })

  test("an invite link opens the join, only on the server's own address", () => {
    const p = assertNotNullOf(Pairing.parse('https://ana.example.com/?invite=AbCdEfGhIjKlMnOpQrStUv'))
    expect(p.invite === 'AbCdEfGhIjKlMnOpQrStUv' && p.token === null && p.code === null && p.origin === 'https://ana.example.com').toBe(true)
    expect(Pairing.parse('https://ana.example.com/other?invite=AbCdEfGhIjKlMnOpQrStUv')).toBeNull()
    expect(Pairing.parse('http://ana.example.com/?invite=AbCdEfGhIjKlMnOpQrStUv')).toBeNull() // plain http only on this device
    expect(Pairing.parse('https://ana.example.com/?invite=short')).toBeNull()
    expect(Pairing.parse('tucano://connect?url=https://ana.example.com&invite=AbCdEfGhIjKlMnOpQrStUv')).toBeNull()
  })

  test("a key the server made is a person's or an older device's", () => {
    expect(Pairing.isKey('p_' + 'a'.repeat(43))).toBe(true)
    expect(Pairing.isKey('d_' + 'a'.repeat(43))).toBe(true)
    expect(Pairing.isKey('x_' + 'a'.repeat(43))).toBe(false)
    expect(Pairing.isKey('p_short')).toBe(false)
  })
})

/** Joining a real server by an invite, when TUCANO_TEST_INVITE has its link (it makes a person there). */
describe.skipIf(!env('TUCANO_TEST_INVITE'))('LiveJoinTests', () => {
  test("an invite and a name become a key of one's own, and the server says who that is", async () => {
    const raw = assertNotNullOf(env('TUCANO_TEST_INVITE'))
    const p = assertNotNullOf(Pairing.parse(raw))
    const invite = assertNotNullOf(p.invite)
    const info = await Pairing.inviteInfo(p.origin, invite)
    expect(info).not.toBeNull()
    const name = 'Teste RN ' + Date.now()
    const key = await Pairing.join(p.origin, invite, name)
    expect(Pairing.isKey(key)).toBe(true)
    await expect(Pairing.join(p.origin, invite, 'De novo')).rejects.toBeInstanceOf(Pairing.RedeemError) // a used invite
    const link = new Link(p.origin, key)
    const events = link.incoming()
    if ((await receiveWithin(events, 30_000))?.kind !== 'hello') expect.fail('no hello')
    const snap = await link.call('snapshot', Snapshot)
    const me = assertNotNullOf(snap.people.find((x) => x.id === snap.you))
    expect(me.name === name && me.role === 'member').toBe(true)
    link.stop()
    events.cancel()
  }, 60_000)
})
