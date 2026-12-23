import { describe, expect, it } from 'vitest'
import { CALM_MS, isPreviewOf, isServerFile, onServer, pairingLink, parsePairing, retryIn, serverMayHave, serverName, serverNote, unreachablePage } from '../src/shared/servers'

const token = 'Zx9-abc_DEF0123456789xyzQ'

describe('pairing with a Tucano on a server', () => {
  it('reads the link `server.js link` prints, down to the origin', () => {
    expect(parsePairing(`tucano://connect?url=https://ana.example.com&token=${token}`)).toEqual({ origin: 'https://ana.example.com', token })
    expect(parsePairing(`tucano://connect?url=${encodeURIComponent('https://ana.example.com/some/path?x=1')}&token=${token}`)?.origin).toBe('https://ana.example.com')
    // A server under test, on this machine.
    expect(parsePairing(`tucano://connect?url=http://127.0.0.1:7400&token=${token}`)?.origin).toBe('http://127.0.0.1:7400')
  })

  it('refuses what a page could send to take the app somewhere else', () => {
    for (const bad of [
      `tucano://connect?url=http://ana.example.com&token=${token}`, // plain http on the internet
      `tucano://connect?url=file:///etc/passwd&token=${token}`,
      `tucano://connect?url=javascript:alert(1)&token=${token}`,
      `tucano://connect?url=https://user:pw@ana.example.com&token=${token}`,
      `tucano://artifact/x?url=https://ana.example.com&token=${token}`, // the app's own pages, not a pairing
      `https://connect?url=https://ana.example.com&token=${token}`,
      'tucano://connect?url=https://ana.example.com&token=short',
      'tucano://connect?url=https://ana.example.com&token=has spaces and <tags>',
      'tucano://connect?url=https://ana.example.com',
      'not a link'
    ])
      expect(parsePairing(bad), bad).toBeNull()
  })

  it('reads a one-time code, in the app\'s link or the browser\'s, and nothing else in its place', () => {
    const code = 'abcDEF123_-abcDEF123_-ab'
    expect(parsePairing(`tucano://connect?url=https://ana.example.com&code=${code}`)).toEqual({ origin: 'https://ana.example.com', code })
    expect(parsePairing(`https://ana.example.com/?code=${code}`)).toEqual({ origin: 'https://ana.example.com', code })
    for (const bad of [
      'tucano://connect?url=https://ana.example.com&code=short',
      `tucano://connect?url=http://ana.example.com&code=${code}`, // plain http on the internet
      `http://ana.example.com/?code=${code}`,
      `https://ana.example.com/elsewhere?code=${code}`,
      `https://u:p@ana.example.com/?code=${code}`,
      'https://ana.example.com/?code=<script>'
    ])
      expect(parsePairing(bad), bad).toBeNull()
    expect(parsePairing(pairingLink({ origin: 'https://ana.example.com', code }))).toEqual({ origin: 'https://ana.example.com', code })
  })

  it('makes the same link again', () => {
    const p = { origin: 'https://ana.example.com', token }
    expect(parsePairing(pairingLink(p))).toEqual(p)
  })

  it("keeps a server's window on its own pages", () => {
    const o = 'https://ana.example.com'
    expect(onServer('https://ana.example.com/#/agent/1', o)).toBe(true)
    expect(onServer('https://bruno.example.com/', o)).toBe(false)
    expect(onServer('http://ana.example.com/', o)).toBe(false)
    expect(onServer('file:///etc/hosts', o)).toBe(false)
    expect(onServer('garbage', o)).toBe(false)
    expect(serverName(o)).toBe('ana.example.com')
  })

  it("knows a server's preview addresses from anything else", () => {
    const o = 'https://ana.example.com'
    expect(isPreviewOf('https://5173-ana.example.com/app', o)).toBe(true)
    expect(isPreviewOf('https://5173-bruno.example.com/', o)).toBe(false)
    expect(isPreviewOf('http://5173-ana.example.com/', o)).toBe(false)
    expect(isPreviewOf('https://5173-anaxexample.com/', o)).toBe(false)
    expect(isPreviewOf('https://evil-ana.example.com/', o)).toBe(false)
  })

  it("knows a server's files from its pages", () => {
    const o = 'https://ana.example.com'
    const id = '0193b6a0-1111-7aaa-8bbb-cccccccccccc'
    // Shown in the app's window, a PDF (or any file) would replace the page: these open in a window of their own.
    expect(isServerFile(`https://ana.example.com/artifact/${id}/sample.pdf`, o)).toBe(true)
    expect(isServerFile(`https://ana.example.com/doc/${id}/Contract.pdf?v=2`, o)).toBe(true)
    expect(isServerFile(`https://ana.example.com/doc/${id}/Notes.html`, o)).toBe(true) // /doc/ has no download mode
    expect(isServerFile('https://ana.example.com/local/signed.sample.pdf', o)).toBe(true)
    // ?download on artifact and /local/ is a download, not a page: the app's page stays.
    expect(isServerFile(`https://ana.example.com/artifact/${id}/sample.pdf?download=1`, o)).toBe(false)
    expect(isServerFile('https://ana.example.com/local/signed.sample.pdf?download', o)).toBe(false)
    for (const not of [
      'https://ana.example.com/',
      'https://ana.example.com/index.html',
      'https://ana.example.com/#/artifact/x',
      'https://ana.example.com/preview/5173/',
      'https://ana.example.com/artifactish/x',
      'https://ana.example.com/artifacts/x',
      `https://bruno.example.com/artifact/${id}/sample.pdf`,
      `http://ana.example.com/artifact/${id}/sample.pdf`,
      'file:///etc/hosts',
      'not a url'
    ])
      expect(isServerFile(not, o), not).toBe(false)
  })
})

describe("a server's page in the app's window", () => {
  it('has notifications on its own address, though Electron gives the origin with a slash at the end', () => {
    expect(serverMayHave('notifications', 'https://ana.example.com/', 'https://ana.example.com')).toBe(true)
    expect(serverMayHave('notifications', 'https://ana.example.com', 'https://ana.example.com')).toBe(true)
    expect(serverMayHave('clipboard-sanitized-write', 'http://127.0.0.1:7400/', 'http://127.0.0.1:7400')).toBe(true)
    expect(serverMayHave('notifications', 'https://evil.example.com/', 'https://ana.example.com')).toBe(false)
    expect(serverMayHave('geolocation', 'https://ana.example.com/', 'https://ana.example.com')).toBe(false)
    expect(serverMayHave('notifications', 'not a url', 'https://ana.example.com')).toBe(false)
  })

  it('hands the app only a notification of sane shape', () => {
    expect(serverNote({ title: 'Lia · Lembrete', body: 'Oi!', conversationId: 'c-1', threadId: 't_2', kind: 'done', sound: false, extra: 'x' })).toEqual({
      title: 'Lia · Lembrete',
      body: 'Oi!',
      conversationId: 'c-1',
      threadId: 't_2',
      kind: 'done',
      sound: false
    })
    expect(serverNote({ title: 'Skills', body: 'nova', page: 'skills' })).toEqual({ title: 'Skills', body: 'nova', page: 'skills' })
    // Ids not of the core's shape, kinds and pages it doesn't make: left out.
    expect(serverNote({ title: 'T', body: 'b', conversationId: '../x', threadId: 't', kind: 'evil', page: 'settings' })).toEqual({ title: 'T', body: 'b' })
    // A thread only with its conversation.
    expect(serverNote({ title: 'T', threadId: 't' })).toEqual({ title: 'T', body: '' })
    expect(serverNote({ title: 'x'.repeat(1000), body: 'y'.repeat(5000) })).toMatchObject({ title: 'x'.repeat(200), body: 'y'.repeat(500) })
    for (const bad of [null, 'text', 3, {}, { title: '' }, { title: '  ' }, { title: 5 }]) expect(serverNote(bad)).toBeNull()
  })
})

describe('a server’s page that didn’t load', () => {
  it('is tried again by itself, sooner first, then every 30 s at most', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 50].map(retryIn)).toEqual([1, 2, 3, 5, 8, 13, 20, 30, 30])
    // Calm for the first half minute: about seven tries before it says the server didn't answer.
    expect([0, 1, 2, 3, 4].reduce((t, n) => t + retryIn(n), 0) * 1000).toBeLessThan(CALM_MS)
  })

  it('says it is reconnecting the first seconds, with nothing to do, and a link to try now', () => {
    const page = unreachablePage('kobi.pro.tucano.sh', 'https://kobi.pro.tucano.sh', 'https://kobi.pro.tucano.sh/#/routines', 2, false)
    expect(page).toContain('Reconectando ao Tucano em kobi.pro.tucano.sh…')
    expect(page).toContain('A página volta sozinha assim que a conexão voltar.')
    expect(page).not.toContain('não respondeu')
    expect(page).toContain('<a href="https://kobi.pro.tucano.sh/#/routines">Tentar agora</a>')
  })

  it('says the server didn’t answer only after that, and when it tries again', () => {
    const page = unreachablePage('kobi.pro.tucano.sh', 'https://kobi.pro.tucano.sh', 'https://kobi.pro.tucano.sh/#/routines', 30, true)
    expect(page).toContain('O Tucano em kobi.pro.tucano.sh não respondeu')
    expect(page).toContain('Tento de novo sozinho em 30 s.')
    expect(page).toContain('<a href="https://kobi.pro.tucano.sh/#/routines">Tentar agora</a>')
  })

  it('links back to the server’s own page from anywhere else, escaped', () => {
    const page = unreachablePage('x', 'https://x.example', 'https://evil.example/"><script>', 2, true)
    expect(page).toContain('<a href="https://x.example/">')
    expect(page).not.toContain('"><script>')
  })
})
