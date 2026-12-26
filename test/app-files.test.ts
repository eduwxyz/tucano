import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { afterAll, describe, expect, it } from 'vitest'
import { accepts, appFile, bridgeFile, pickEncoding } from '../src/server/app-files'

const root = mkdtempSync(join(tmpdir(), 'tucano-app-files-'))
mkdirSync(join(root, 'assets'))
const script = 'console.log("tucano");\n'.repeat(4000)
writeFileSync(join(root, 'assets', 'index-AbC123.js'), script)
writeFileSync(join(root, 'favicon.png'), Buffer.alloc(4096, 7))
writeFileSync(join(root, 'tiny.css'), 'a{}')
afterAll(() => rmSync(root, { recursive: true, force: true }))

const JS = 'text/javascript; charset=utf-8'

describe('what a client takes', () => {
  it('prefers brotli, then gzip, and leaves out one refused with q=0', () => {
    expect(pickEncoding('gzip, deflate, br, zstd')).toBe('br')
    expect(pickEncoding('gzip, deflate')).toBe('gzip')
    expect(pickEncoding('br;q=0, gzip;q=0.5')).toBe('gzip')
    expect(pickEncoding('identity')).toBe('identity')
    expect(pickEncoding(undefined)).toBe('identity')
    expect(accepts('gzip;q=0', 'gzip')).toBe(false)
    expect(accepts('x-gzip', 'gzip')).toBe(false)
  })
})

describe("the app's own files", () => {
  it('keeps a built file with its hash in the name for good, and sends it compressed', () => {
    const path = join(root, 'assets', 'index-AbC123.js')
    const br = appFile(path, root, JS, { acceptEncoding: 'gzip, br' })
    expect(br.status).toBe(200)
    expect(br.headers['cache-control']).toBe('private, max-age=31536000, immutable')
    expect(br.headers['content-encoding']).toBe('br')
    expect(br.headers.vary).toBe('accept-encoding')
    expect(br.body!.length).toBeLessThan(script.length / 10)
    expect(brotliDecompressSync(br.body!).toString()).toBe(script)
    const gz = appFile(path, root, JS, { acceptEncoding: 'gzip' })
    expect(gz.headers['content-encoding']).toBe('gzip')
    expect(gunzipSync(gz.body!).toString()).toBe(script)
    const plain = appFile(path, root, JS, {})
    expect(plain.headers['content-encoding']).toBeUndefined()
    expect(plain.body!.toString()).toBe(script)
    expect(plain.headers['content-length']).toBe(String(script.length))
  })

  it('asks again for the others, and answers "unchanged" when the browser already has them', () => {
    const path = join(root, 'favicon.png')
    const first = appFile(path, root, 'image/png', { acceptEncoding: 'br' })
    expect(first.headers['cache-control']).toBe('private, no-cache')
    expect(first.headers['content-encoding']).toBeUndefined() // a picture is already compressed
    const again = appFile(path, root, 'image/png', { ifNoneMatch: first.headers.etag })
    expect(again.status).toBe(304)
    expect(again.body).toBeUndefined()
    // Changed on disk (a new version of the server): a new tag, the new bytes.
    writeFileSync(path, Buffer.alloc(4097, 8))
    utimesSync(path, new Date(), new Date(Date.now() + 5000))
    const changed = appFile(path, root, 'image/png', { ifNoneMatch: first.headers.etag })
    expect(changed.status).toBe(200)
    expect(changed.headers.etag).not.toBe(first.headers.etag)
    expect(changed.body!.length).toBe(4097)
  })

  it('tags each encoding apart, so "unchanged" is only said for the same bytes', () => {
    const path = join(root, 'assets', 'index-AbC123.js')
    const br = appFile(path, root, JS, { acceptEncoding: 'br' })
    const gz = appFile(path, root, JS, { acceptEncoding: 'gzip' })
    const plain = appFile(path, root, JS, {})
    expect(new Set([br.headers.etag, gz.headers.etag, plain.headers.etag]).size).toBe(3)
    expect(appFile(path, root, JS, { acceptEncoding: 'br', ifNoneMatch: gz.headers.etag }).status).toBe(200)
    expect(appFile(path, root, JS, { acceptEncoding: 'gzip', ifNoneMatch: `W/${gz.headers.etag}` }).status).toBe(304)
  })

  it('keeps one entry per file: another spelling of the same file (a case-insensitive disk) reads the same', () => {
    const path = join(root, 'assets', 'index-AbC123.js')
    const a = appFile(path, root, JS, { acceptEncoding: 'br' })
    const b = appFile(join(root, 'assets', '.', 'index-AbC123.js'), root, JS, { acceptEncoding: 'br' })
    expect(b.body).toBe(a.body) // the very same buffer: compressed once
  })

  it('leaves a small text as is, and answers 404 for a file that is not there', () => {
    expect(appFile(join(root, 'tiny.css'), root, 'text/css', { acceptEncoding: 'br' }).headers['content-encoding']).toBeUndefined()
    expect(appFile(join(root, 'nothing.js'), root, JS, {}).status).toBe(404)
    expect(appFile(join(root, 'assets'), root, JS, {}).status).toBe(404)
  })
})

describe("the page's bridge", () => {
  it('has its content in its address, so a page never runs on the one from before an update', () => {
    const now = bridgeFile('window.tucano = { a: 1 }')
    expect(now.src).toMatch(/^\.\/tucano-web\.js\?v=[0-9a-f]{16}$/)
    expect(bridgeFile('window.tucano = { a: 1 }').src).toBe(now.src)
    expect(bridgeFile('window.tucano = { a: 1, b: 2 }').src).not.toBe(now.src)
  })

  it('is kept by nobody without asking: no cache shared between people, and none on the way', () => {
    expect(bridgeFile('x').headers['cache-control']).toBe('private, no-cache')
  })

  it('is what the server puts in the page, and how it sends the script', () => {
    const server = readFileSync(join(import.meta.dirname, '..', 'src', 'server', 'index.ts'), 'utf8')
    expect(server).toContain('const BRIDGE = bridgeFile(WEB)')
    expect(server).toContain('<script src="${BRIDGE.src}"></script>')
    expect(server).toMatch(/url\.pathname === '\/tucano-web\.js'\) return void res\.writeHead\(200, \{[^}]*\.\.\.BRIDGE\.headers/)
  })
})
