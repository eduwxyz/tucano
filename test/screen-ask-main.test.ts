// Tucano na tela, the app's side: where a question came from as it reads, the window's picture cut to
// what's on screen, the client of tucano-screen (over a stand-in program), and a call to a server's
// Tucano from its page (over a stand-in event stream).
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { hotkeyLabel, placeLabel } from '../src/shared/screen'

vi.mock('electron', () => ({}))
const { clampRect, serverCall } = await import('../src/main/screen-ask')
const { ScreenHelper } = await import('../src/main/screen-helper')

describe('where a question came from', () => {
  it('reads as the app and the place in it', () => {
    expect(placeLabel({ app: 'Slack', title: '#suporte - Acme - Slack' })).toBe('Slack · #suporte - Acme')
    expect(placeLabel({ app: 'Google Chrome', title: 'Pull request #12', url: 'https://www.github.com/eduwxyz/tucano/pull/12' })).toBe('Google Chrome · github.com')
    expect(placeLabel({ app: 'Finder' })).toBe('Finder')
    expect(placeLabel({ app: 'Finder', title: 'Finder' })).toBe('Finder')
  })
  it('names the shortcut', () => {
    expect(hotkeyLabel('ctrl+space', 'Espaço', true)).toBe('⌃ Espaço')
    expect(hotkeyLabel('ctrl+shift+space', 'Espaço', true)).toBe('⌃⇧ Espaço')
    expect(hotkeyLabel('ctrl+space', 'Espaço', false)).toBe('Ctrl+Espaço')
    expect(hotkeyLabel('ctrl+shift+space', 'Space', false)).toBe('Ctrl+Shift+Space')
  })
})

describe('the picture', () => {
  it('keeps only what is on the image', () => {
    expect(clampRect({ x: -10, y: 5, w: 50, h: 20 }, { width: 100, height: 100 })).toEqual({ x: 0, y: 5, w: 40, h: 20 })
    expect(clampRect({ x: 90, y: 90, w: 50, h: 50 }, { width: 100, height: 100 })).toEqual({ x: 90, y: 90, w: 10, h: 10 })
    expect(clampRect({ x: 200, y: 0, w: 5, h: 5 }, { width: 100, height: 100 })).toBeUndefined()
  })
})

const dirs: string[] = []
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

describe.skipIf(process.platform === 'win32')('the client of tucano-screen', () => {
  // A program that speaks the protocol: ready, an answer per request, the shortcut and a press after start.
  const fake = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano-screen-'))
    dirs.push(dir)
    const bin = join(dir, 'tucano-screen')
    writeFileSync(
      bin,
      `#!/usr/bin/env node
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
out({ event: 'ready', version: 'test' })
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const r = JSON.parse(line)
  if (r.cmd === 'start') { out({ id: r.id, ok: true, result: { platform: 'mac', units: 'points', canPick: true } }); out({ event: 'trigger' }); out({ event: 'press', x: 10, y: 20 }) }
  else if (r.cmd === 'pointing') out({ id: r.id, ok: true, result: {} })
  else if (r.cmd === 'at') out({ id: r.id, ok: true, result: { window: { app: 'Slack', x: 0, y: 0, w: 100, h: 100 }, element: { role: 'button', name: 'Responder', x: r.x, y: r.y, w: 5, h: 5 } } })
  else if (r.cmd === 'shutdown') { out({ id: r.id, ok: true, result: {} }); process.exit(0) }
  else out({ id: r.id, ok: false, error: { code: 'unknown_command', message: 'no ' + r.cmd } })
})
`
    )
    chmodSync(bin, 0o755)
    return bin
  }

  it('starts, answers, sends what happens and stops', async () => {
    const helper = new ScreenHelper(fake())
    const events: unknown[] = []
    helper.on('event', (e) => events.push(e))
    helper.start()
    await vi.waitFor(() => expect(events).toContainEqual({ event: 'ready', version: 'test' }))
    expect(await helper.request('start', { hotkey: 'ctrl+space' })).toEqual({ platform: 'mac', units: 'points', canPick: true })
    await vi.waitFor(() => expect(events).toContainEqual({ event: 'press', x: 10, y: 20 }))
    expect(events).toContainEqual({ event: 'trigger' })
    expect(await helper.request('pointing', { on: true })).toEqual({})
    expect(await helper.request('at', { x: 3, y: 4 })).toMatchObject({ element: { role: 'button', x: 3, y: 4 } })
    await expect(helper.request('nope')).rejects.toMatchObject({ code: 'unknown_command' })
    helper.stop()
    await vi.waitFor(() => expect(helper.running()).toBe(false))
  })

  it("says so when the program isn't there", async () => {
    const helper = new ScreenHelper('/nonexistent/tucano-screen')
    expect(helper.available()).toBe(false)
    helper.start()
    await expect(helper.request('at', { x: 1, y: 1 })).rejects.toMatchObject({ code: 'not_running' })
  })
})

describe("a call to a server's Tucano from its page", () => {
  it('opens its own event stream, posts the call and takes the answer from the stream', async () => {
    const posted: { url: string; body: { id: number; method: string; params: unknown } }[] = []
    let stream: { listeners: Record<string, (e: { data: string }) => void>; onmessage?: (e: { data: string }) => void; readyState: number; close: () => void } | undefined
    class FakeEventSource {
      listeners: Record<string, (e: { data: string }) => void> = {}
      onmessage?: (e: { data: string }) => void
      onerror?: () => void
      readyState = 1
      constructor(readonly url: string) {
        stream = this
        setTimeout(() => this.listeners['hello']?.({ data: 'client-1' }), 5)
      }
      addEventListener(name: string, fn: (e: { data: string }) => void): void {
        this.listeners[name] = fn
      }
      close(): void {
        this.readyState = 2
      }
    }
    const fetch = async (url: string, init: { body: string }): Promise<{ ok: boolean; status: number }> => {
      const body = JSON.parse(init.body) as { id: number; method: string; params: unknown }
      posted.push({ url, body })
      setTimeout(() => {
        stream!.onmessage?.({ data: JSON.stringify({ event: { type: 'inbox' } }) })
        stream!.onmessage?.({ data: JSON.stringify({ id: body.id, result: { state: 'done', text: 'oi' } }) })
      }, 5)
      return { ok: true, status: 204 }
    }
    const page: Record<string, unknown> = {}
    const run = new Function('window', 'EventSource', 'fetch', `return ${serverCall('screenAnswer', { messageId: 'm1' })}`)
    expect(await run(page, FakeEventSource, fetch)).toEqual({ state: 'done', text: 'oi' })
    expect(posted[0]!.url).toBe('./rpc?c=client-1')
    expect(posted[0]!.body).toMatchObject({ method: 'screenAnswer', params: { messageId: 'm1' } })
    // The second call reuses the stream.
    const again = new Function('window', 'EventSource', 'fetch', `return ${serverCall('screenAgents', undefined)}`)
    expect(await again(page, FakeEventSource, fetch)).toEqual({ state: 'done', text: 'oi' })
    expect(posted).toHaveLength(2)
    expect(posted[1]!.body.params).toBeNull()
  })
})
