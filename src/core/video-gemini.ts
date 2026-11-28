// Videos too big for this computer go to Gemini: the file is sent to Google's Files API, which keeps
// it for 48 hours, and generateContent is asked about it by reference. Everything here talks plain
// HTTP with `fetch` handed in, like classifiers.ts, and every failure is thrown already in words a
// non-technical person can read.
import { open, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { L } from '../shared/lang'

type Fetch = typeof fetch
export interface GeminiDeps {
  fetch?: Fetch
}

export interface GeminiFile {
  uri: string
  mime: string
  expires: number // epoch ms: when Google forgets the file
}

// An alias, not a pinned version: pinned Flash versions get retired and a saved key would then
// break for everyone at once, while the alias follows the current one.
export const GEMINI_VIDEO_MODEL = 'gemini-flash-latest'

const API = 'https://generativelanguage.googleapis.com'
const CHUNK = 8 * 1024 * 1024 // Google wants a multiple of 256 KiB for every chunk but the last
const POLL_MS = 2_000
const POLL_LIMIT_MS = 10 * 60_000
const FILE_LIFETIME_MS = 48 * 3600_000 // what the Files API documents; the file's own expirationTime wins when it comes
const RETRY_WAIT_MS = [1_000, 3_000] // before the 2nd and the 3rd try of one chunk
// .mov is named 'video/mov' because that is the type the Gemini video guide lists as supported.
const MIMES: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mov', '.webm': 'video/webm' }

export const videoMime = (name: string): string => MIMES[extname(name).toLowerCase()] ?? 'video/mp4'

const unreachable = (): Error => new Error(L('Não consegui falar com o Gemini. Confira a internet e tente de novo.', "I couldn't reach Gemini. Check the internet and try again."))

// A refused request, said in words. Google puts the reason in error.message; only the cases a person
// can act on get their own sentence.
async function refused(res: Response): Promise<Error> {
  const keyRefused = (): Error => new Error(L('O Gemini recusou essa chave.', 'Gemini refused that key.'))
  // An unread body would hold the connection open, so it is released before answering.
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel().catch(() => {})
    return keyRefused()
  }
  if (res.status === 429) {
    await res.body?.cancel().catch(() => {})
    return new Error(L('O Gemini pediu para esperar um pouco (limite de uso). Tente de novo daqui a pouco.', 'Gemini asked to wait a moment (usage limit). Try again shortly.'))
  }
  const raw = await res.text().catch(() => '')
  // A wrong key can also come back as 400 "API key not valid": the same answer as 401/403.
  if (res.status === 400 && /api key not valid|API_KEY_INVALID/i.test(raw)) return keyRefused()
  let said = ''
  try {
    said = (JSON.parse(raw) as { error?: { message?: string } } | null)?.error?.message ?? ''
  } catch {
    // not JSON: there is no message to quote
  }
  if (res.status === 400 && /too (long|large|big)|exceeds|maximum/i.test(said)) return new Error(L('Esse vídeo é longo demais para o Gemini assistir.', 'That video is too long for Gemini to watch.'))
  if (res.status >= 500) return new Error(L('O Gemini está fora do ar agora. Tente de novo daqui a pouco.', 'Gemini is down right now. Try again shortly.'))
  return new Error(L(`O Gemini respondeu ${res.status}.`, `Gemini answered ${res.status}.`))
}

const call = async (f: Fetch, url: string, init: RequestInit, ms: number, signal?: AbortSignal): Promise<Response> => {
  try {
    return await f(url, { ...init, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) })
  } catch {
    if (signal?.aborted) throw new Error(L('Cancelado.', 'Cancelled.'))
    throw unreachable()
  }
}

// Same cheap check classifiers.ts does for a Google key: listing the models.
export async function checkVideoKey(key: string, deps: GeminiDeps = {}): Promise<void> {
  const res = await call(deps.fetch ?? fetch, `${API}/v1beta/models`, { headers: { 'x-goog-api-key': key } }, 10_000)
  if (!res.ok) throw await refused(res)
  await res.body?.cancel().catch(() => {})
}

type RawFile = { name?: string; uri?: string; mimeType?: string; state?: string; expirationTime?: string }

const expiryOf = (f: RawFile): number => {
  const t = f.expirationTime ? Date.parse(f.expirationTime) : NaN
  return Number.isFinite(t) ? t : Date.now() + FILE_LIFETIME_MS
}

// Resumable upload, a chunk at a time from disk so a 1 GB video never sits in memory, then a wait
// until Google has finished preparing it (state ACTIVE).
export async function uploadVideo(
  key: string,
  file: string,
  mime: string,
  opts: { onProgress?: (pct: number) => void; signal?: AbortSignal } & GeminiDeps = {}
): Promise<GeminiFile> {
  const f = opts.fetch ?? fetch
  const { signal } = opts
  const size = (await stat(file)).size
  const start = await call(
    f,
    `${API}/upload/v1beta/files`,
    {
      method: 'POST',
      headers: {
        'x-goog-api-key': key,
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(size),
        'X-Goog-Upload-Header-Content-Type': mime,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ file: { display_name: 'video' } })
    },
    30_000,
    signal
  )
  if (!start.ok) throw await refused(start)
  const url = start.headers.get('x-goog-upload-url')
  await start.body?.cancel().catch(() => {})
  if (!url) throw unreachable()

  const handle = await open(file, 'r')
  let sent: Response | undefined
  try {
    const buf = Buffer.allocUnsafe(Math.min(CHUNK, Math.max(size, 1)))
    for (let offset = 0; offset < size || !sent; ) {
      const { bytesRead } = await handle.read(buf, 0, buf.length, offset)
      if (bytesRead === 0 && offset < size) throw new Error(L('Não consegui ler o vídeo até o fim.', "I couldn't read the video to the end."))
      const last = offset + bytesRead >= size
      // copied: fetch may still hold the view while the next read overwrites the shared buffer
      const init: RequestInit = {
        method: 'POST',
        headers: { 'X-Goog-Upload-Offset': String(offset), 'X-Goog-Upload-Command': last ? 'upload, finalize' : 'upload', 'Content-Length': String(bytesRead) },
        body: Buffer.from(buf.subarray(0, bytesRead))
      }
      // One blip in a hundred chunks should not send a 1 GB upload back to the start: the same bytes at
      // the same offset go again, three tries in all. Not after an abort, nor for a 4xx other than 429.
      let attempt = 0
      for (;;) {
        try {
          sent = await call(f, url, init, 5 * 60_000, signal)
        } catch (e) {
          if (signal?.aborted || ++attempt > 2) throw e
          await new Promise((r) => setTimeout(r, RETRY_WAIT_MS[attempt - 1]))
          continue
        }
        const retryable = sent.status === 429 || sent.status >= 500
        if (sent.ok || !retryable || signal?.aborted || ++attempt > 2) break
        await sent.body?.cancel().catch(() => {})
        await new Promise((r) => setTimeout(r, RETRY_WAIT_MS[attempt - 1]))
      }
      if (!sent.ok) throw await refused(sent)
      if (!last) await sent.body?.cancel().catch(() => {})
      offset += bytesRead
      opts.onProgress?.(size ? offset / size : 1)
      if (last) break
    }
  } finally {
    await handle.close()
  }

  let info = ((await sent!.json().catch(() => null)) as { file?: RawFile } | null)?.file
  if (!info?.name || !info.uri) throw unreachable()
  const deadline = Date.now() + POLL_LIMIT_MS
  while (info.state === 'PROCESSING') {
    if (Date.now() > deadline) throw new Error(L('O Gemini está demorando demais para preparar o vídeo. Tente de novo mais tarde.', 'Gemini is taking too long to prepare the video. Try again later.'))
    await new Promise((r) => setTimeout(r, POLL_MS))
    if (signal?.aborted) throw new Error(L('Cancelado.', 'Cancelled.'))
    const res = await call(f, `${API}/v1beta/${info.name}`, { headers: { 'x-goog-api-key': key } }, 30_000, signal)
    if (!res.ok) throw await refused(res)
    info = ((await res.json().catch(() => null)) as RawFile | null) ?? info
  }
  if (info.state === 'FAILED') throw new Error(L('O Gemini não conseguiu abrir esse vídeo. O arquivo pode estar com defeito.', "Gemini couldn't open that video. The file may be damaged."))
  return { uri: info.uri ?? '', mime: info.mimeType ?? mime, expires: expiryOf(info) }
}

// What the model is asked to write for the whole video. One place, so the wording is easy to read.
const describePrompt = (lang: 'pt' | 'en'): string =>
  lang === 'pt'
    ? [
        'Assista a este vídeo inteiro e escreva, em português, em texto simples (sem tabelas nem markdown):',
        '1. Uma linha do tempo do que acontece, com horários no formato m:ss.',
        '2. Todo texto que aparece na tela e importa, copiado exatamente como está escrito.',
        '3. A fala transcrita, com horários m:ss.',
        '4. Em uma ou duas frases, o que a pessoa que gravou parece querer ou reclamar.',
        'Quando algo não puder ser visto ou ouvido, diga isso claramente em vez de supor.'
      ].join('\n')
    : [
        'Watch this whole video and write, in English, in plain text (no tables, no markdown):',
        '1. A timeline of what happens, with m:ss timestamps.',
        '2. Every piece of on-screen text that matters, quoted exactly as written.',
        '3. The speech, transcribed with m:ss timestamps.',
        '4. In one or two sentences, what the person who recorded it seems to want or complain about.',
        'When something cannot be seen or heard, say so plainly instead of guessing.'
      ].join('\n')

// Google renames its models, and an alias missing for a key would fail every video. So the model is
// looked up for the key (kept six hours): the preferred id when the key has it, else the newest plain Flash.
const MODEL_CACHE_MS = 6 * 3600_000
const modelCache = new Map<string, { model: string; at: number }>()
const FLASH = /^models\/gemini-(\d+(?:\.\d+)?)-flash$/
// "3.10" is newer than "3.8": compared part by part, never as one number
const ver = (v: string): number[] => v.split('.').map(Number)

async function modelFor(key: string, deps: GeminiDeps): Promise<string> {
  const hit = modelCache.get(key)
  if (hit && Date.now() - hit.at < MODEL_CACHE_MS) return hit.model
  let names: string[]
  try {
    const res = await call(deps.fetch ?? fetch, `${API}/v1beta/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } }, 10_000)
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      return GEMINI_VIDEO_MODEL
    }
    const body = (await res.json()) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] }
    names = (body.models ?? []).filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name ?? '')
  } catch {
    return GEMINI_VIDEO_MODEL // not cached: the next video asks again
  }
  const best = names
    .flatMap((n) => {
      const m = FLASH.exec(n)
      return m ? [{ n, v: m[1]! }] : []
    })
    .sort((a, b) => ver(b.v)[0]! - ver(a.v)[0]! || (ver(b.v)[1] ?? 0) - (ver(a.v)[1] ?? 0))[0]
  const model = names.includes(`models/${GEMINI_VIDEO_MODEL}`) ? GEMINI_VIDEO_MODEL : best ? best.n.slice('models/'.length) : GEMINI_VIDEO_MODEL
  modelCache.set(key, { model, at: Date.now() })
  return model
}

async function generate(key: string, ref: GeminiFile, prompt: string, deps: GeminiDeps): Promise<string> {
  const model = await modelFor(key, deps)
  const res = await call(
    deps.fetch ?? fetch,
    `${API}/v1beta/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ fileData: { fileUri: ref.uri, mimeType: ref.mime } }, { text: prompt }] }] })
    },
    10 * 60_000
  )
  if (!res.ok) {
    // A reference Google already forgot answers 403 or 404 naming the file: say that, not "key
    // refused". The same codes about anything else (a model this key doesn't have) keep their own answer.
    if (res.status === 403 || res.status === 404) {
      const raw = await res.clone().text().catch(() => '')
      if (/files\/|\bfile\b/i.test(raw)) {
        await res.body?.cancel().catch(() => {})
        throw new Error(L('O Gemini já esqueceu esse vídeo. Envie de novo.', 'Gemini has already forgotten that video. Send it again.'))
      }
    }
    throw await refused(res)
  }
  const body = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null
  const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim()
  if (!text) throw new Error(L('O Gemini não conseguiu responder sobre esse vídeo.', "Gemini couldn't answer about that video."))
  return text
}

export const describeVideo = (key: string, ref: GeminiFile, lang: 'pt' | 'en', deps: GeminiDeps = {}): Promise<string> => generate(key, ref, describePrompt(lang), deps)

// The stretch goes in the prompt, not in videoMetadata: the answer then keeps the video's own clock.
export function askVideo(key: string, ref: GeminiFile, question: string, range: { from?: number; to?: number } | undefined, lang: 'pt' | 'en', deps: GeminiDeps = {}): Promise<string> {
  const s = (n: number): string => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`
  const part =
    range?.from !== undefined && range.to !== undefined
      ? lang === 'pt'
        ? `Olhe só o trecho de ${s(range.from)} a ${s(range.to)} do vídeo. `
        : `Look only at the stretch from ${s(range.from)} to ${s(range.to)} of the video. `
      : ''
  const tail = lang === 'pt' ? ' Responda em português, em texto simples, citando horários m:ss. Se não der para ver ou ouvir, diga.' : ' Answer in English, in plain text, citing m:ss timestamps. If it cannot be seen or heard, say so.'
  return generate(key, ref, part + question + tail, deps)
}
