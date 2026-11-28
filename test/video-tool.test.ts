import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'
import type { Artifact } from '../src/shared/types'
import { VIDEO_INDEX_NAME, VIDEO_SECRET, type VideoIndex } from '../src/shared/video'
import { Db } from '../src/core/db'
import { Transcriber } from '../src/core/transcribe'
import { VideoService } from '../src/core/video'
import { VideoLocal } from '../src/core/video-local'
import { indexText, VER_VIDEO_NAME, verVideo, videoCall, videoNames, videoStep } from '../src/core/video-tool'

afterEach(() => setLang('pt'))

const ready = (extra: Partial<VideoIndex> = {}, duration = 125): VideoIndex => ({ status: { phase: 'ready', engine: 'local', duration }, duration, frames: [], ...extra })

describe('the ver_video tool', () => {
  it('is named ver_video and asks only for what is optional', () => {
    const tool = verVideo({ gemini: false })
    expect(tool.name).toBe(VER_VIDEO_NAME)
    expect(VER_VIDEO_NAME).toBe('ver_video')
    expect(tool.inputSchema.required).toBeUndefined()
    expect(Object.keys(tool.inputSchema.properties ?? {})).toEqual(['nome', 'de', 'ate'])
  })
  it('offers pergunta only with Gemini connected', () => {
    expect(Object.keys(verVideo({ gemini: true }).inputSchema.properties ?? {})).toEqual(['nome', 'de', 'ate', 'pergunta'])
    expect(verVideo({ gemini: true }).description).toContain('pergunta')
    expect(verVideo({ gemini: false }).description).not.toContain('pergunta')
  })
  it('describes itself in the workspace language', () => {
    expect(verVideo({ gemini: false }).description).toContain('Olha de novo')
    setLang('en')
    expect(verVideo({ gemini: false }).description).toContain('Looks again')
  })
})

describe('what an agent reads of a video', () => {
  it('names the video and its length, with what is said and when', () => {
    const text = indexText('aula.mp4', ready({ transcript: [{ from: 0, to: 6, text: 'bem-vindos' }, { from: 3725, to: 3730, text: 'e é isso' }] }))
    expect(text.split('\n')[0]).toBe('[vídeo anexado: aula.mp4, 2:05 de duração]')
    expect(text).toContain('[0:00] bem-vindos')
    expect(text).toContain('[1:02:05] e é isso')
    expect(text.endsWith('[fim de aula.mp4]')).toBe(true)
  })
  it('says the same in English', () => {
    setLang('en')
    const text = indexText('class.mp4', ready({ transcript: [{ from: 61, to: 64, text: 'welcome' }] }))
    expect(text.split('\n')[0]).toBe('[attached video: class.mp4, 2:05 long]')
    expect(text).toContain('What is said, with timestamps:')
    expect(text).toContain('[1:01] welcome')
    expect(text.endsWith('[end of class.mp4]')).toBe(true)
  })
  it('warns that a recording can end in the middle of an action', () => {
    expect(indexText('a.mp4', ready())).toContain('pode terminar no meio de uma ação')
    setLang('en')
    expect(indexText('a.mp4', ready())).toContain('end in the middle of an action')
  })
  it('gives Gemini’s description instead of a transcript', () => {
    const text = indexText('a.mp4', ready({ description: '  0:00 uma tela de login\n0:10 o painel  ', transcript: [{ from: 0, to: 1, text: 'não deve aparecer' }] }))
    expect(text).toContain('O que o Gemini viu nele:')
    expect(text).toContain('0:10 o painel')
    expect(text).not.toContain('não deve aparecer')
  })
  it('works for a Gemini-only index, with no length', () => {
    const text = indexText('grande.mp4', { status: { phase: 'ready', engine: 'gemini', duration: 0 }, frames: [], description: '0:00 abertura' })
    expect(text.split('\n')[0]).toBe('[vídeo anexado: grande.mp4]')
    expect(text).toContain('0:00 abertura')
  })
  it('says why there is no speech', () => {
    expect(indexText('a.mp4', ready())).toContain('Não há fala transcrita')
    expect(indexText('a.mp4', { ...ready(), status: { phase: 'ready', engine: 'local', duration: 5, noVoice: true } })).toContain('ainda não foi baixado')
  })
  it('does not say nobody speaks when the speech could not be transcribed', () => {
    const text = indexText('a.mp4', { ...ready(), speechFailed: true })
    expect(text).toContain('não deu pra transcrever a fala')
    expect(text).not.toContain('Não há fala transcrita')
  })
  it('points to the sheet, the frames and the question only when they exist', () => {
    const bare = indexText('a.mp4', ready())
    expect(bare).not.toContain('folha com quadros')
    expect(bare).not.toContain('ver_video')
    const full = indexText('a.mp4', ready({ sheet: 'sheet.jpg', frames: [{ at: 1, file: 'frame-1.jpg' }], gemini: { uri: 'u', mime: 'video/mp4', expires: 1 } }))
    expect(full).toContain('folha com quadros')
    expect(full).toContain('ver_video com de e ate')
    expect(full).toContain('ver_video com pergunta')
  })
  it('cuts a long transcript at 30,000 characters and says where the rest is', () => {
    const transcript = Array.from({ length: 3000 }, (_, i) => ({ from: i, to: i + 1, text: 'palavra '.repeat(5).trim() }))
    const text = indexText('longo.mp4', ready({ transcript }))
    expect(text).toContain('[o resto não coube aqui')
    expect(text.endsWith('[fim de longo.mp4]')).toBe(true)
    expect(text.length).toBeLessThan(30_000 + 300)
    expect(text.length).toBeGreaterThan(30_000)
  })
  it('does not cut one that fits', () => {
    expect(indexText('a.mp4', ready({ transcript: [{ from: 0, to: 1, text: 'oi' }] }))).not.toContain('o resto não coube')
  })
  it('says a video is not ready, or could not be prepared', () => {
    expect(indexText('a.mp4', undefined)).toContain('Não deu pra preparar')
    expect(indexText('a.mp4', { status: { phase: 'failed', reason: 'format' }, frames: [] })).toContain('Não deu pra preparar')
    expect(indexText('a.mp4', { status: { phase: 'frames', pct: 10 }, frames: [] })).toContain('Ainda está sendo preparado')
    setLang('en')
    expect(indexText('a.mp4', undefined)).toContain("couldn't be prepared")
  })
})

describe('the step a look leaves on the reply', () => {
  it('says whole video, stretch and question', () => {
    expect(videoStep('a.mp4', undefined)).toMatchObject({ label: 'Viu um vídeo anexado', detail: 'a.mp4', tool: 'ver_video', status: 'done' })
    expect(videoStep('a.mp4', { from: 65, to: 75 })).toMatchObject({ label: 'Viu 1:05 a 1:15 do vídeo', detail: 'a.mp4' })
    expect(videoStep('a.mp4', { question: 'quem fala?' })).toMatchObject({ label: 'Perguntou sobre o vídeo', detail: 'a.mp4 · quem fala?' })
  })
  it('shortens a long question and carries the status', () => {
    const step = videoStep('a.mp4', { question: 'x'.repeat(300) }, 'error')
    expect(step.status).toBe('error')
    expect(step.detail!.length).toBeLessThan(120)
  })
  it('speaks English in an English workspace', () => {
    setLang('en')
    expect(videoStep('a.mp4', { from: 0, to: 10 }).label).toBe('Watched 0:00 to 0:10 of the video')
  })
})

describe('the names of the videos each message brought', () => {
  const art = (id: string, messageId: string, name: string): Artifact => ({ id, agentId: '', conversationId: 'c', messageId, kind: 'video', name, title: name, source: 'anexo', size: 1, createdAt: 1 })
  it('groups them by message', () => {
    const names = videoNames([art('1', 'm1', 'a.mp4'), art('2', 'm2', 'b.mp4'), art('3', 'm1', 'c.mov')])
    expect(names.get('m1')).toEqual(['a.mp4', 'c.mov'])
    expect(names.get('m2')).toEqual(['b.mp4'])
    expect(names.get('m3')).toBeUndefined()
  })
})

describe('ver_video answering for a video kept on disk', () => {
  let data: string
  let db: Db
  let video: VideoService
  const keepAs = (id: string, name: string, index: VideoIndex): Artifact => {
    const artifact: Artifact = { id, agentId: '', conversationId: 'c1', messageId: 'm1', kind: 'video', name, title: name, source: 'anexo', size: 10, createdAt: 1 }
    db.saveArtifact(artifact)
    mkdirSync(join(data, 'artifacts', id), { recursive: true })
    writeFileSync(join(data, 'artifacts', id, VIDEO_INDEX_NAME), JSON.stringify(index))
    return artifact
  }
  const first = (r: { result: { content: { type: string; text?: string }[] } }): string => r.result.content.find((c) => c.type === 'text')?.text ?? ''

  beforeEach(() => {
    data = mkdtempSync(join(tmpdir(), 'video-tool-'))
    db = new Db(join(data, 'test.db'))
    video = new VideoService({ dataDir: data, db, emit: () => {}, secrets: { get: async () => undefined, set: async () => {} }, serverMode: true, local: new VideoLocal({ serverMode: true }), transcriber: new Transcriber(), voice: async () => ({ ready: false }), listenIn: () => undefined })
  })

  it('gives the summary of the newest video when no name is given', async () => {
    const a = keepAs('v1', 'um.mp4', ready({ transcript: [{ from: 0, to: 1, text: 'primeiro' }] }))
    const b = keepAs('v2', 'dois.mp4', ready({ transcript: [{ from: 0, to: 1, text: 'segundo' }] }))
    const r = await videoCall(video, [a, b], {})
    expect(first(r)).toContain('segundo')
    expect(r.step).toMatchObject({ label: 'Viu um vídeo anexado', detail: 'dois.mp4' })
  })
  it('finds a video by the name as the transcript writes it, whatever the case', async () => {
    const a = keepAs('v1', 'Aula.mp4', ready({ transcript: [{ from: 0, to: 1, text: 'primeiro' }] }))
    const b = keepAs('v2', 'dois.mp4', ready())
    expect(first(await videoCall(video, [a, b], { nome: '[vídeo anexado: aula.mp4]' }))).toContain('primeiro')
  })
  it('says which names exist when the name is wrong, and leaves no step', async () => {
    const a = keepAs('v1', 'um.mp4', ready())
    const r = await videoCall(video, [a], { nome: 'outro.mp4' })
    expect(r.result.isError).toBe(true)
    expect(first(r)).toContain('um.mp4')
    expect(r.step).toBeUndefined()
  })
  it('refuses a question when Gemini is not connected', async () => {
    const a = keepAs('v1', 'um.mp4', ready())
    const r = await videoCall(video, [a], { pergunta: 'o que acontece?' })
    expect(r.result.isError).toBe(true)
    expect(first(r)).toContain('Gemini não está conectado')
  })
  it('says the frames of a stretch are not available where videos cannot be opened', async () => {
    const a = keepAs('v1', 'um.mp4', ready())
    const r = await videoCall(video, [a], { de: 5, ate: 9 })
    expect(r.result.isError).toBe(true)
    expect(first(r)).toContain('quadros não estão disponíveis')
  })
  it('says a video still being prepared is not ready', async () => {
    const a = keepAs('v1', 'um.mp4', { status: { phase: 'frames', pct: 4 }, frames: [] })
    expect(first(await videoCall(video, [a], {}))).toContain('Ainda está sendo preparado')
  })
  it('knows whether Gemini is connected from the saved key', () => {
    expect(video.hasKey()).toBe(false)
    db.setSecret(VIDEO_SECRET, 'sealed')
    expect(video.hasKey()).toBe(true)
  })
})
