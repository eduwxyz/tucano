// The result card on screen: the proof on top, the reply's other pictures folded away, a page that opens
// apart from the buttons that write, and nothing green about what nobody checked. And, in the sidebar,
// how the work the person hasn't seen ended.
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Artifact, Conversation, Message, ResultCard as Card, Run } from '../src/shared/types'
import type { State } from '../src/renderer/src/store'

let fake: State
vi.mock('open-bot-avatar/dom', () => ({ mountAvatar: () => new Proxy({}, { get: () => () => {} }) }))
vi.mock('../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../src/renderer/src/store')>()
  return { ...real, useStore: <T,>(select: (s: State) => T): T => select(fake) }
})
const { getState } = await import('../src/renderer/src/store')
const { ReplyFiles, ResultCard, TestPictures, wayTo } = await import('../src/renderer/src/components/ResultCard')
const { endedUnseen } = await import('../src/renderer/src/components/Sidebar')

const art = (id: string, kind: Artifact['kind'] = 'image'): Artifact => ({ id, agentId: 'lia', conversationId: 'dm', messageId: 'm', kind, name: `${id}.png`, title: id, source: '', size: 1, createdAt: 1 })
const message = (result?: Card, run: Partial<Run> = {}, extra: Partial<Message> = {}): Message => ({ id: 'm', conversationId: 'dm', author: { kind: 'agent', id: 'lia' }, text: 'Pronto.', at: 1, run: { status: 'done', steps: [], endedAt: 2, ...(result ? { result } : {}), ...run }, ...extra })
const html = (node: ReactNode): string => renderToStaticMarkup(node)
const card = (r: Partial<Card>): Card => ({ title: 'Página', state: 'done', rows: [{ label: 'Onde', value: 'aqui' }], ...r })
const imgs = (out: string): string[] => [...out.matchAll(/<img[^>]*src="[^"]*\/([^/"]+)\.png"/g)].map((m) => m[1]!)

beforeEach(() => {
  setLang('pt')
  fake = { ...getState(), ready: true, you: 'ana', artifacts: ['a', 'b', 'c'].map((id) => art(id)).concat(art('doc', 'pdf')), messages: {}, conversations: [{ id: 'dm', kind: 'dm', name: 'lia', members: ['lia'], unread: 1 } as Conversation] }
})

describe('the pictures of a reply', () => {
  const ids = ['a', 'b', 'c', 'doc']
  it('without a card, all of them show, as before', () => {
    const m = message(undefined, { artifactIds: ids })
    expect(imgs(html(createElement(ReplyFiles, { message: m })))).toEqual(['a', 'b', 'c'])
    expect(html(createElement(TestPictures, { message: m }))).toBe('')
    // So does a card from before proofs, which says nothing of them.
    expect(imgs(html(createElement(ReplyFiles, { message: message({ title: 'x', rows: [] }, { artifactIds: ids }) })))).toEqual(['a', 'b', 'c'])
  })

  it('with one, the proof is on it, the rest is a line, and a file that is no picture stays', () => {
    const m = message(card({ proof: { image: 'b', imageBefore: 'a' } }), { artifactIds: ids })
    const drawn = html(createElement(ResultCard, { message: m }))
    expect(imgs(drawn)).toEqual(['a', 'b'])
    expect(drawn.indexOf('Antes')).toBeLessThan(drawn.indexOf('Depois'))
    const files = html(createElement(ReplyFiles, { message: m }))
    expect(imgs(files)).toEqual([])
    expect(files).toContain('doc')
    expect(html(createElement(TestPictures, { message: m }))).toContain('1 imagem dos testes')
  })
})

describe('what the card says of itself', () => {
  const badge = (r: Partial<Card>): string => /<span class="rcard__badge ([^"]+)">([^<]+)</.exec(html(createElement(ResultCard, { message: message(card(r)) })))!.slice(1).join(' ')
  it('is green only with something the app saw behind it', () => {
    const step = { messageId: 'm', id: 's', what: 'npm test' }
    expect(badge({ badge: 'corrigido', proof: { step } })).toBe('is-ok corrigido')
    expect(badge({ badge: 'corrigido', proof: { step: { ...step, failed: true } } })).toBe('is-unsure corrigido')
    expect(badge({ badge: 'corrigido', unchecked: 'o site não abriu' })).toBe('is-unsure sem conferir')
    expect(badge({ badge: 'pronta', state: 'stopped' })).toBe('is-stopped parou no meio')
  })
})

describe('where its link goes', () => {
  const service = (over: object): State => ({ ...fake, computers: [{ agentId: 'lia', services: [{ name: 'loja', port: 3000, running: true, url: 'http://127.0.0.1:41000/', ...over }] }] }) as unknown as State
  it('a web page opens in the browser, and nothing else does', () => {
    expect(wayTo(fake, 'lia', 'https://example.com/a')).toEqual({ url: 'https://example.com/a' })
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'nada']) expect(wayTo(fake, 'lia', bad)).toBeUndefined()
  })
  it('localhost is the service on the agent’s computer, at the address it is reached by', () => {
    expect(wayTo(service({}), 'lia', 'http://localhost:3000/')).toEqual({ service: 'loja' })
    expect(wayTo(service({}), 'lia', 'http://localhost:3000/encomendas?x=1')).toEqual({ url: 'http://127.0.0.1:41000/encomendas?x=1' })
    expect(wayTo(service({ running: false }), 'lia', 'http://localhost:3000/')).toBeUndefined()
  })
})

describe('in the sidebar, how what I have not seen ended', () => {
  const ended = (...list: Message[]): string | undefined => endedUnseen({ ...fake, messages: { dm: list } }, 'dm')
  it('done, stopped halfway, or nothing to say of a failure', () => {
    expect(ended(message())).toBe('done')
    expect(ended(message(card({ state: 'stopped' })))).toBe('stopped')
    expect(ended(message(undefined, { status: 'failed' }))).toBeUndefined()
    expect(ended(message(undefined, { endedAt: 9 }), message(undefined, { status: 'failed', endedAt: 5 }, { id: 'n', at: 4 }))).toBe('done')
  })
})
