import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Message } from '../src/shared/types'
import { MAX_VIDEO_LOCAL, type VideoStatus, type VideoUpload } from '../src/shared/video'
import { Db } from '../src/core/db'
import { Transcriber } from '../src/core/transcribe'
import { VideoService, videoUploads } from '../src/core/video'
import { VideoLocal } from '../src/core/video-local'

describe('the videos a sendMessage call brings', () => {
  it('takes a name with the field of its kind', () => {
    expect(videoUploads([{ name: 'a.mp4', path: '/x/a.mp4' }], true)).toEqual([{ name: 'a.mp4', path: '/x/a.mp4' }])
    expect(videoUploads([{ name: 'a.mp4', upload: '/h/Enviados/a.mp4' }], false)).toEqual([{ name: 'a.mp4', upload: '/h/Enviados/a.mp4' }])
    expect(videoUploads([{ name: 'a.mp4', data: 'AAAA' }], false)).toEqual([{ name: 'a.mp4', data: 'AAAA' }])
  })
  it('drops a path that did not come from the computer’s own window', () => {
    expect(videoUploads([{ name: 'a.mp4', path: '/etc/passwd' }], false)).toEqual([{ name: 'a.mp4' }])
  })
  it('drops what has no name, what is not an object and what is not a list', () => {
    expect(videoUploads([{ path: '/x/a.mp4' }, null, 7, 'a.mp4', { name: '' }], true)).toEqual([])
    expect(videoUploads(undefined, true)).toEqual([])
    expect(videoUploads({ name: 'a.mp4' }, true)).toEqual([])
  })
  it('ignores fields of the wrong type', () => {
    expect(videoUploads([{ name: 'a.mp4', path: 3, upload: {}, data: false }], true)).toEqual([{ name: 'a.mp4' }])
  })
  it('keeps one video per message', () => {
    expect(videoUploads([{ name: 'a.mp4' }, { name: 'b.mp4' }], true)).toEqual([{ name: 'a.mp4' }])
  })
})

// The folders a video may come from are read from the home folder, so these tests give the core a
// home of its own for their duration.
describe('where a video may come from', () => {
  let home: string
  let data: string
  let outside: string
  let db: Db
  const saved: Record<string, string | undefined> = {}
  const owner = { id: 'ana', role: 'owner' } as const
  const member = { id: 'bia', role: 'member' } as const

  const service = (serverMode: boolean): VideoService =>
    new VideoService({ dataDir: data, db, emit: () => {}, secrets: { get: async () => undefined, set: async () => {} }, serverMode, local: new VideoLocal({ serverMode: true }), transcriber: new Transcriber(), voice: async () => ({ ready: false }), listenIn: () => undefined })
  const message = (): Message => ({ id: 'm1', conversationId: 'c1', author: { kind: 'person', id: 'ana' }, text: '', at: 1 })
  const sent = (who: string | null, name: string, bytes = 'video'): string => {
    const folder = who ? join(home, 'Enviados', who) : join(home, 'Enviados')
    mkdirSync(folder, { recursive: true })
    const file = join(folder, name)
    writeFileSync(file, bytes)
    return file
  }
  const keep = async (svc: VideoService, upload: VideoUpload, sender: { id: string; role: 'owner' | 'member' }): Promise<{ id: string; status: VideoStatus | null; size: number }> => {
    await svc.keep(message(), upload, sender)
    const a = db.artifacts().find((x) => x.kind === 'video')!
    return { id: a.id, status: svc.status(a.id), size: a.size }
  }

  beforeEach(() => {
    for (const key of ['HOME', 'USERPROFILE']) saved[key] = process.env[key]
    home = realpathSync(mkdtempSync(join(tmpdir(), 'video-home-')))
    process.env['HOME'] = home
    process.env['USERPROFILE'] = home
    data = mkdtempSync(join(tmpdir(), 'video-data-'))
    outside = realpathSync(mkdtempSync(join(tmpdir(), 'video-outside-')))
    db = new Db(join(data, 'test.db'))
  })
  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  it('refuses a path in server mode', async () => {
    const file = join(outside, 'a.mp4')
    writeFileSync(file, 'video')
    expect((await keep(service(true), { name: 'a.mp4', path: file }, owner)).status).toEqual({ phase: 'failed', reason: 'other' })
  })
  it('refuses a name that is not a video, before reading anything', async () => {
    expect((await keep(service(false), { name: 'notas.pdf', data: Buffer.from('x').toString('base64') }, owner)).status).toEqual({ phase: 'failed', reason: 'format' })
  })
  it('refuses a path whose file is not a video', async () => {
    const file = join(outside, 'a.txt')
    writeFileSync(file, 'texto')
    expect((await keep(service(false), { name: 'a.mp4', path: file }, owner)).status).toEqual({ phase: 'failed', reason: 'other' })
  })
  it('refuses a file over what this computer opens, when Gemini is not connected', async () => {
    const file = join(outside, 'grande.mp4')
    writeFileSync(file, '')
    truncateSync(file, MAX_VIDEO_LOCAL + 1)
    const r = await keep(service(false), { name: 'grande.mp4', path: file }, owner)
    expect(r.status).toEqual({ phase: 'failed', reason: 'too-big' })
    expect(existsSync(join(data, 'artifacts', r.id, 'grande.mp4'))).toBe(false)
  })
  it('refuses an upload outside the sender’s own folder', async () => {
    const file = join(outside, 'a.mp4')
    writeFileSync(file, 'video')
    expect((await keep(service(true), { name: 'a.mp4', upload: file }, owner)).status).toEqual({ phase: 'failed', reason: 'other' })
    expect(existsSync(file)).toBe(true)
  })
  it('refuses a member’s upload from somebody else’s folder, and from the owner’s top folder', async () => {
    sent('bia', 'minha.mp4') // her folder exists, so it is the other folder that is refused
    for (const file of [sent('caio', 'a.mp4'), sent(null, 'b.mp4')]) {
      expect((await keep(service(true), { name: 'a.mp4', upload: file }, member)).status).toEqual({ phase: 'failed', reason: 'other' })
      expect(existsSync(file)).toBe(true)
    }
  })
  it('refuses a link inside the folder that leads out of it', async () => {
    const target = join(outside, 'segredo.mp4')
    writeFileSync(target, 'video')
    const folder = join(home, 'Enviados')
    mkdirSync(folder, { recursive: true })
    const link = join(folder, 'atalho.mp4')
    try {
      symlinkSync(target, link)
    } catch {
      return // a system that doesn't let this account make links has nothing to refuse
    }
    expect((await keep(service(true), { name: 'atalho.mp4', upload: link }, owner)).status).toEqual({ phase: 'failed', reason: 'other' })
    expect(readFileSync(target, 'utf8')).toBe('video')
  })
  it('refuses an upload in the right folder that is not a video', async () => {
    const file = sent(null, 'a.txt')
    expect((await keep(service(true), { name: 'a.mp4', upload: file }, owner)).status).toEqual({ phase: 'failed', reason: 'other' })
  })
  it('refuses an upload in server mode off the server', async () => {
    const file = sent(null, 'a.mp4')
    expect((await keep(service(false), { name: 'a.mp4', upload: file }, owner)).status).toEqual({ phase: 'failed', reason: 'other' })
  })
  it('adopts an upload from the sender’s own folder, and moves it', async () => {
    const file = sent('bia', 'reuniao.mp4', 'conteudo do video')
    const r = await keep(service(true), { name: 'reuniao.mp4', upload: file }, member)
    expect(existsSync(file)).toBe(false)
    expect(readFileSync(join(data, 'artifacts', r.id, 'reuniao.mp4'), 'utf8')).toBe('conteudo do video')
    expect(r.size).toBe(Buffer.byteLength('conteudo do video'))
    // Nothing here can open a video, so it ends saying so, not that the file was refused.
    expect(r.status).toEqual({ phase: 'failed', reason: 'no-engine' })
  })
  it('adopts an owner’s upload from the top of the folder', async () => {
    const file = sent(null, 'a.mp4')
    const r = await keep(service(true), { name: 'a.mp4', upload: file }, owner)
    expect(existsSync(file)).toBe(false)
    expect(r.status).toEqual({ phase: 'failed', reason: 'no-engine' })
  })
  it('keeps the name clean', async () => {
    const r = await keep(service(false), { name: '../../fora/a b.mp4', data: Buffer.from('x').toString('base64') }, owner)
    expect(db.artifact(r.id)!.name).toBe('_.._fora_a b.mp4')
    expect(existsSync(join(data, 'artifacts', r.id, '_.._fora_a b.mp4'))).toBe(true)
  })
})
