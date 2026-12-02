// A video I attach to a message: adopted into the artifact store, then prepared once for the agents
// (an index beside it: frames, a contact sheet, what is said or Gemini's timeline). The card follows
// along through the artifact event, and the index on disk is what survives a restart.
import { randomBytes, randomUUID } from 'node:crypto'
import { constants, existsSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { copyFile, lstat, mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { L, lang } from '../shared/lang'
import type { CoreEvent } from '../shared/rpc'
import { MAX_FILE_BYTES, type Artifact, type Message, type Person, type VoiceStatus } from '../shared/types'
import { isVideoName, MAX_VIDEO_GEMINI, MAX_VIDEO_LOCAL, MAX_VIDEOS_PER_MESSAGE, VIDEO_INDEX_NAME, VIDEO_SECRET, type VideoFailure, type VideoIndex, type VideoPhase, type VideoStatus, type VideoUpload } from '../shared/video'
import type { Db } from './db'
import type { Transcriber } from './transcribe'
import { askVideo, checkVideoKey, describeVideo, uploadVideo, videoMime } from './video-gemini'
import { AUDIO_FILE, type VideoLocal } from './video-local'

export interface VideoDeps {
  dataDir: string
  db: Pick<Db, 'artifact' | 'artifacts' | 'saveArtifact' | 'getSecret'>
  emit: (e: CoreEvent) => void
  secrets: { get(name: string): Promise<string | undefined>; set(name: string, value: string | undefined): Promise<void> }
  serverMode: boolean
  local: VideoLocal
  transcriber: Pick<Transcriber, 'transcribeFile'>
  voice: () => Promise<VoiceStatus>
  listenIn: () => string | undefined // whisper's language, as dictation chooses it (undefined: it detects)
}

const CEILING_MS = 15 * 60_000 // the reply waits this long at most; the preparation itself goes on
const TICK_MS = 250 // progress is written and sent at most this often; a phase change always goes
const WORKING = new Set<string>(['copying', 'frames', 'listening', 'gemini-upload', 'gemini-watching'])

// Where src/server/index.ts leaves a message's upload: the owner's straight in ~/Enviados, anyone
// else's in a folder of their own under it. Only the sender's own folder counts.
const sentFolder = (sender: Pick<Person, 'id' | 'role'>): string => (sender.role === 'owner' ? join(homedir(), 'Enviados') : join(homedir(), 'Enviados', sender.id))

const cleanName = (name: string): string =>
  name.replace(/[/\\]/g, '_').replace(/[^\p{L}\p{N}._ ()-]+/gu, '').replace(/^\.+/, '').trim().slice(-120)

// The videos a sendMessage call brought, each field of its kind. A path on this computer only from
// its own window (`own`): from a phone or a browser it is dropped, and the card says the video
// couldn't be prepared instead of the app copying whatever file was named.
export function videoUploads(raw: unknown, own: boolean): VideoUpload[] {
  if (!Array.isArray(raw)) return []
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
  return raw.slice(0, MAX_VIDEOS_PER_MESSAGE).flatMap((v: unknown) => {
    const u = (v ?? {}) as Record<string, unknown>
    const name = str(u['name'])
    if (!name) return []
    const path = own ? str(u['path']) : undefined
    const upload = str(u['upload'])
    const data = str(u['data'])
    return [{ name, ...(path ? { path } : {}), ...(upload ? { upload } : {}), ...(data ? { data } : {}) }]
  })
}

class Refused extends Error {
  constructor(readonly reason: VideoFailure) {
    super(reason)
  }
}

export class VideoService {
  private building = new Map<string, Promise<void>>()
  private ticked = new Map<string, number>()

  constructor(private deps: VideoDeps) {
    // A preparation the app was in the middle of when it closed will never finish: the card offers
    // "Tentar de novo" instead of spinning forever.
    for (const a of deps.db.artifacts()) {
      if (a.kind !== 'video' || a.agentId !== '') continue
      const idx = this.read(a.id)
      if (idx && WORKING.has(idx.status.phase)) this.write(a.id, { ...idx, status: { phase: 'failed', reason: 'other' } }, false)
    }
  }

  hasKey(): boolean {
    return this.deps.db.getSecret(VIDEO_SECRET) !== undefined
  }

  // Checked with Google before it is kept; null (or empty) removes it.
  async setKey(key: string | null): Promise<void> {
    const k = key?.trim()
    if (k) await checkVideoKey(k)
    await this.deps.secrets.set(VIDEO_SECRET, k || undefined)
  }

  // Adopts the file into the store with my message and prepares it. Resolves when the index is
  // ready or failed, or after CEILING_MS; never rejects: a refusal is a failed card, and the agent
  // is told the video couldn't be prepared.
  async keep(message: Message, upload: VideoUpload, sender: Pick<Person, 'id' | 'role'>): Promise<void> {
    const id = randomUUID()
    const name = cleanName(typeof upload.name === 'string' ? upload.name : '') || 'video.mp4'
    const dir = this.dir(id)
    try {
      await mkdir(dir, { recursive: true })
    } catch {
      return
    }
    // The row is written once, with the size the file turned out to have: a refused video still
    // gets its card, so the person sees why nothing came of it.
    let size = 0
    let refused: VideoFailure | undefined
    try {
      if (!isVideoName(name)) throw new Refused('format')
      size = await this.adopt(upload, sender, join(dir, name))
    } catch (e) {
      refused = e instanceof Refused ? e.reason : 'other'
    }
    let saved = false
    try {
      this.deps.db.saveArtifact({ id, agentId: '', conversationId: message.conversationId, messageId: message.id, kind: 'video', name, title: name, source: 'anexo', size, createdAt: message.at })
      saved = true
      if (refused) return this.write(id, { status: { phase: 'failed', reason: refused }, frames: [] })
      this.write(id, { status: { phase: 'copying' }, frames: [] })
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([this.build(id), new Promise<void>((resolve) => (timer = setTimeout(resolve, CEILING_MS)).unref?.())])
      clearTimeout(timer)
    } catch {
      // Once the row is saved, its card must show the failure rather than wait forever; before that there is no card to tell.
      if (saved) {
        try {
          this.write(id, { status: { phase: 'failed', reason: 'other' }, frames: [] })
        } catch {
          // Even this write failing must not make keep reject.
        }
      }
    }
  }

  // Prepares it again from the stored file: after a failure, or once the voice model has arrived.
  retry(id: string): void {
    // Only a failure, or a ready video still missing its voice model, is prepared again: anything else
    // is ready or running, and another run would cost a Gemini upload and could lose a good index.
    const a = this.attached(id)
    const idx = a ? this.read(id) : undefined
    if (!a || !idx) return
    const status = idx.status
    const again = status.phase === 'failed' || (status.phase === 'ready' && status.noVoice === true)
    // A refused video was never copied, so there is nothing to prepare again; the card still gets its status back.
    if (again && existsSync(join(this.dir(id), a.name))) void this.build(id)
    else this.write(id, idx)
  }

  status(id: string): VideoStatus | null {
    return this.attached(id) ? (this.read(id)?.status ?? null) : null
  }

  index(id: string): VideoIndex | undefined {
    return this.attached(id) ? this.read(id) : undefined
  }

  sheet(id: string): { path: string; mime: string } | undefined {
    const idx = this.index(id)
    const path = idx?.sheet ? join(this.dir(id), idx.sheet) : undefined
    return path && existsSync(path) ? { path, mime: 'image/jpeg' } : undefined
  }

  // Whether full frames of a stretch can be taken here: the file is within what this computer opens.
  canSee(id: string): boolean {
    const a = this.attached(id)
    return !!a && a.size > 0 && a.size <= MAX_VIDEO_LOCAL && this.deps.local.available()
  }

  // Up to three full frames of [from, to], read and their folder gone before this returns.
  // undefined: this video can't be opened here (too big, or no way to open videos).
  async see(id: string, from: number, to: number): Promise<{ data: string; at: number }[] | undefined> {
    const a = this.attached(id)
    if (!a || !this.canSee(id)) return undefined
    const duration = this.read(id)?.duration ?? 0
    const start = Math.max(0, from)
    const end = Math.max(start + 0.5, duration > 0 ? Math.min(to, duration) : to)
    const out = join(this.dir(id), `zoom-${randomBytes(6).toString('hex')}`)
    try {
      const page = await this.deps.local.zoom(join(this.dir(id), a.name), out, start, end, 3)
      if (page.error) throw new Error(L('Não consegui abrir esse trecho do vídeo.', "I couldn't open that stretch of the video."))
      return page.frames.slice(0, 3).map((f) => ({ at: f.at, data: readFileSync(join(out, f.file)).toString('base64') }))
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  }

  // Gemini's answer about the video; the file goes up again when Google has already forgotten it.
  async ask(id: string, question: string, from?: number, to?: number): Promise<string> {
    const a = this.attached(id)
    const key = await this.deps.secrets.get(VIDEO_SECRET)
    if (!a || !key) throw new Error(L('O Gemini não está conectado.', 'Gemini is not connected.'))
    const idx: VideoIndex = this.read(id) ?? { status: { phase: 'failed', reason: 'other' }, frames: [] }
    const range = from !== undefined && to !== undefined ? { from, to } : undefined
    const stored = idx.gemini && idx.gemini.expires > Date.now() + 60_000 ? idx.gemini : undefined
    if (stored) {
      try {
        return await askVideo(key, stored, question, range, lang())
      } catch (e) {
        // Google can forget a file before its time is up: the stored reference is tried once more, uploaded again.
        if (!existsSync(join(this.dir(id), a.name))) throw e
      }
    }
    if (a.size > MAX_VIDEO_GEMINI) throw new Error(L('Esse vídeo é grande demais para o Gemini.', 'That video is too big for Gemini.'))
    const ref = await uploadVideo(key, join(this.dir(id), a.name), videoMime(a.name))
    this.write(id, { ...(this.read(id) ?? idx), gemini: ref }, false)
    return askVideo(key, ref, question, range, lang())
  }

  private attached(id: string): Artifact | undefined {
    const a = this.deps.db.artifact(id)
    return a && a.kind === 'video' && a.agentId === '' ? a : undefined
  }

  private dir(id: string): string {
    return join(this.deps.dataDir, 'artifacts', id)
  }

  // Into the store, and only from where each kind of upload may come from. Returns the size.
  private async adopt(upload: VideoUpload, sender: Pick<Person, 'id' | 'role'>, dest: string): Promise<number> {
    const cap = this.hasKey() ? MAX_VIDEO_GEMINI : MAX_VIDEO_LOCAL
    if (typeof upload.path === 'string' && upload.path) {
      // A file on this computer, named by its own window (index.ts lets only that one send a path).
      if (this.deps.serverMode || !isVideoName(upload.path)) throw new Refused('other')
      const s = await stat(upload.path)
      if (!s.isFile()) throw new Refused('other')
      if (s.size > cap) throw new Refused('too-big')
      await copyFile(upload.path, dest, constants.COPYFILE_FICLONE)
      return s.size
    }
    if (typeof upload.upload === 'string' && upload.upload) {
      // What /upload?for=message left in the sender's own folder, and nowhere else: both sides
      // resolved, so a link can't lead out of it.
      if (!this.deps.serverMode) throw new Refused('other')
      let root: string
      let real: string
      try {
        root = realpathSync(sentFolder(sender))
        real = realpathSync(upload.upload)
      } catch {
        throw new Refused('other')
      }
      if (!real.startsWith(root + sep) || !isVideoName(real)) throw new Refused('other')
      const s = await lstat(real)
      if (!s.isFile()) throw new Refused('other')
      if (s.size > cap) throw new Refused('too-big')
      try {
        await rename(real, dest)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e
        await copyFile(real, dest)
        await unlink(real)
      }
      // The file could have been swapped for a link between the check above and the move: only a plain file stays.
      if (!(await lstat(dest)).isFile()) {
        await unlink(dest)
        throw new Refused('other')
      }
      return s.size
    }
    if (typeof upload.data === 'string' && upload.data) {
      // Refused before decoding: a string this long could only decode to a file too big anyway.
      if (upload.data.length > Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8) throw new Refused('too-big')
      const data = Buffer.from(upload.data, 'base64')
      if (data.length === 0) throw new Refused('other')
      if (data.length > MAX_FILE_BYTES) throw new Refused('too-big')
      await writeFile(dest, data)
      return data.length
    }
    throw new Refused('other')
  }

  // One preparation per video at a time: a retry while one runs joins it.
  private build(id: string): Promise<void> {
    const running = this.building.get(id)
    if (running) return running
    const job = this.prepare(id)
      .catch(() => this.write(id, { ...(this.read(id) ?? { frames: [] }), status: { phase: 'failed', reason: 'other' } }))
      .finally(() => {
        this.building.delete(id)
        this.ticked.delete(id)
      })
    this.building.set(id, job)
    return job
  }

  private async prepare(id: string): Promise<void> {
    const a = this.attached(id)
    if (!a) return
    const dir = this.dir(id)
    const file = join(dir, a.name)
    const size = statSync(file).size
    const key = await this.deps.secrets.get(VIDEO_SECRET)
    const local = this.deps.local
    const fits = size <= MAX_VIDEO_LOCAL && local.available()
    const idx: VideoIndex = { status: { phase: key ? 'gemini-upload' : 'frames', pct: 0 }, frames: [] }
    const set = (status: VideoStatus): void => this.write(id, { ...idx, status: (idx.status = status) })
    const fail = (reason: VideoFailure): void => set({ phase: 'failed', reason })
    const progress = (phase: VideoPhase, pct: number): void => {
      const now = Date.now()
      const next = Math.max(0, Math.min(100, Math.round(pct)))
      const was = idx.status
      if (was.phase === phase && 'pct' in was && (next === was.pct || now - (this.ticked.get(id) ?? 0) < TICK_MS)) return
      this.ticked.set(id, now)
      set({ phase, pct: next })
    }
    set(idx.status)

    let fellBack = false
    if (key && size <= MAX_VIDEO_GEMINI) {
      // Gemini watches; meanwhile, when the file is small enough, frames are taken here so the agent
      // can still look at pixels. Their failure fails nothing: they are a bonus.
      const frames = fits ? local.index(file, dir, { audio: false }).catch(() => undefined) : Promise.resolve(undefined)
      try {
        const ref = await uploadVideo(key, file, videoMime(a.name), { onProgress: (p) => progress('gemini-upload', p * 100) })
        idx.gemini = ref
        set({ phase: 'gemini-watching' })
        idx.description = await describeVideo(key, ref, lang())
        const page = await frames
        if (page && !page.error) Object.assign(idx, { duration: page.duration, width: page.width, height: page.height, frames: page.frames, ...(page.sheet ? { sheet: page.sheet } : {}) })
        return set({ phase: 'ready', engine: 'gemini', duration: idx.duration ?? 0 })
      } catch {
        await frames
        if (!fits) return fail('other')
        fellBack = true
        delete idx.description
      }
    }
    if (!fits) return fail(size > MAX_VIDEO_LOCAL ? 'too-big' : 'no-engine')

    // Here: frames and the soundtrack from the page, then whisper on the soundtrack. The page's own
    // listening (decoding the audio) is the first half of the bar, whisper the second.
    progress('frames', 0)
    const page = await local.index(file, dir, { audio: true, onProgress: (p) => progress(p.phase, p.phase === 'listening' ? p.pct / 2 : p.pct) })
    if (page.error) return fail(page.error === 'format' ? 'format' : 'other')
    Object.assign(idx, { duration: page.duration, width: page.width, height: page.height, frames: page.frames, ...(page.sheet ? { sheet: page.sheet } : {}) })
    const wav = join(dir, AUDIO_FILE)
    let noVoice = false
    try {
      if (page.audio) {
        const voice = await this.deps.voice()
        if (!voice.ready) noVoice = true
        else {
          progress('listening', 50)
          // Whisper runs slower than the video plays on a weak machine: twice its length, never under 5 minutes.
          const timeoutMs = Math.max(5 * 60_000, 60_000 + page.duration * 2 * 1000)
          idx.transcript = await this.deps.transcriber
            .transcribeFile(id, wav, voice, { language: this.deps.listenIn(), timeoutMs, onProgress: (pct) => progress('listening', 50 + pct / 2) })
            .catch(() => {
              // The sound was there but whisper failed: not the same as a video with no speech.
              idx.speechFailed = true
              return undefined
            })
        }
      }
    } finally {
      rmSync(wav, { force: true })
    }
    set({ phase: 'ready', engine: 'local', duration: page.duration, ...(noVoice ? { noVoice: true } : {}), ...(fellBack ? { fellBack: true } : {}) })
  }

  private read(id: string): VideoIndex | undefined {
    try {
      const idx = JSON.parse(readFileSync(join(this.dir(id), VIDEO_INDEX_NAME), 'utf8')) as VideoIndex
      return idx && typeof idx.status?.phase === 'string' ? { ...idx, frames: Array.isArray(idx.frames) ? idx.frames : [] } : undefined
    } catch {
      return undefined
    }
  }

  // Written whole and then swapped in, so a reader never sees half an index; sent to the card too.
  private write(id: string, idx: VideoIndex, announce = true): void {
    const path = join(this.dir(id), VIDEO_INDEX_NAME)
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify(idx))
      renameSync(`${path}.tmp`, path)
    } catch {
      return
    }
    const artifact = announce ? this.deps.db.artifact(id) : undefined
    if (artifact) this.deps.emit({ type: 'artifact', artifact, video: idx.status })
  }
}
