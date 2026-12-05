import { describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { Push, pushUrl, sealToken, watchCategory, type PushTarget } from '../src/core/push'

describe('push targets on device keys', () => {
  it('keeps a handle per device, for the people asked, and forgets it with the device', () => {
    const db = new Db(':memory:')
    const owner = db.ownerId()
    db.addPersonKey('phone', owner, 'iPhone')
    db.addPersonKey('laptop', owner, 'Chrome')
    expect(db.setKeyPush(owner, 'phone', { handle: 'h1', tag: 'srv' })).toBe(true)
    expect(db.setKeyPush('someone-else', 'laptop', { handle: 'x' })).toBe(false)
    expect(db.pushTargets()).toEqual([{ hash: 'phone', personId: owner, handle: 'h1', tag: 'srv' }])
    expect(db.pushTargets([owner])).toHaveLength(1)
    expect(db.pushTargets(['nobody'])).toEqual([])
    db.dropKeyPush('phone')
    expect(db.pushTargets()).toEqual([])
    db.setKeyPush(owner, 'phone', { handle: 'h2' })
    db.removePersonKey(owner, 'phone')
    expect(db.pushTargets()).toEqual([])
  })
})

describe('Push', () => {
  const targets: PushTarget[] = [{ hash: 'a', handle: 'ha', tag: 't1' }, { hash: 'b', handle: 'hb' }]

  it('posts the note with each phone, and forgets the ones Apple dropped', async () => {
    const calls: { url: string; body: unknown }[] = []
    const gone: string[] = []
    const push = new Push({
      url: 'https://relay.example/api/push',
      targets: (to) => (to?.includes('ana') ? targets : []),
      gone: (h) => void gone.push(h),
      fetch: (async (url: string, init: RequestInit) => (calls.push({ url, body: JSON.parse(String(init.body)) }), Response.json({ sent: 1, gone: ['hb'] }))) as typeof fetch
    })
    await push.send({ title: 'Ana', body: 'Posso enviar?', conversationId: 'c1', kind: 'approval' }, ['ana'])
    expect(calls).toEqual([{ url: 'https://relay.example/api/push/send', body: { title: 'Ana', body: 'Posso enviar?', conversationId: 'c1', kind: 'approval', targets: [{ handle: 'ha', tag: 't1' }, { handle: 'hb' }] } }])
    expect(gone).toEqual(['b'])
    await push.send({ title: 'x', body: 'y' }, ['bob'])
    expect(calls).toHaveLength(1) // no phones: nothing sent
  })

  it('off sends nothing, and a relay that fails is only logged', async () => {
    let called = false
    const off = new Push({ url: undefined, targets: () => targets, gone: () => {}, fetch: (async () => ((called = true), new Response())) as unknown as typeof fetch })
    await off.send({ title: 'x', body: 'y' }, undefined)
    expect(called).toBe(false)
    const down = new Push({ url: 'https://r', targets: () => targets, gone: () => {}, fetch: (async () => { throw new Error('down') }) as typeof fetch })
    await expect(down.send({ title: 'x', body: 'y' }, undefined)).resolves.toBeUndefined()
  })

  it('reads the relay from the environment', () => {
    expect(pushUrl({})).toBe('https://tucano.sh/api/push')
    expect(pushUrl({ TUCANO_PUSH_URL: 'https://mine.example/push/' })).toBe('https://mine.example/push')
    expect(pushUrl({ TUCANO_PUSH_URL: 'off' })).toBeUndefined()
  })
})

describe('the Apple Watch through the relay', () => {
  it('its token is sealed by the relay, as a watch’s; a relay that is off, down or refuses gives no handle', async () => {
    const asked: unknown[] = []
    const ok = (async (url: string, init: RequestInit) => (asked.push({ url, body: JSON.parse(String(init.body)) }), Response.json({ handle: 'h-watch' }))) as typeof fetch
    expect(await sealToken('https://relay.example/api/push', 'ab'.repeat(32), 'sandbox', 'watch', ok)).toBe('h-watch')
    expect(asked).toEqual([{ url: 'https://relay.example/api/push/register', body: { token: 'ab'.repeat(32), env: 'sandbox', app: 'watch' } }])
    expect(await sealToken(undefined, 'ab', 'production', 'watch', ok)).toBeUndefined()
    expect(await sealToken('https://r', 'ab', 'production', 'watch', (async () => new Response('', { status: 400 })) as typeof fetch)).toBeUndefined()
    expect(await sealToken('https://r', 'ab', 'production', 'watch', (async () => { throw new Error('down') }) as typeof fetch)).toBeUndefined()
  })

  it('keeps a watch’s handle on its device key, apart from a phone’s, and forgets it with the device', () => {
    const db = new Db(':memory:')
    const owner = db.ownerId()
    db.addPersonKey('watch', owner, 'Apple Watch')
    expect(db.setKeyWatchPush(owner, 'watch', 'hw')).toBe(true)
    expect(db.setKeyWatchPush('someone-else', 'watch', 'x')).toBe(false)
    expect(db.watchPushTargets([owner])).toEqual([{ hash: 'watch', handle: 'hw' }])
    expect(db.pushTargets()).toEqual([]) // a phone's notifications never go to the watch
    db.removePersonKey(owner, 'watch')
    expect(db.watchPushTargets()).toEqual([])
  })

  it('picks the watch’s category from what the note is about', () => {
    expect(watchCategory({ approvalId: 'a', kind: 'normal' })).toBe('APPROVE')
    expect(watchCategory({ approvalId: 'a', kind: 'risk' })).toBe('OPEN')
    expect(watchCategory({ approvalId: 'a', kind: 'paste' })).toBe('OPEN')
    expect(watchCategory({ messageId: 'q' })).toBe('ASK')
    expect(watchCategory({ agentId: 'lia', replyId: 'm' })).toBe('DONE')
    expect(watchCategory({ skillId: 's', agentId: 'lia' })).toBe('SKILL')
    expect(watchCategory({})).toBeUndefined()
  })
})
