// The watch's read-aloud: one piece of text turned into speech by ElevenLabs (mp3), in the
// agent's own voice from Tucano or a default one. The key never leaves this file's request.
const SPEECH_MS = 10_000
const MODEL = 'eleven_multilingual_v2'
const FORMAT = 'mp3_44100_64'
const FALLBACK_VOICE = 'EXAVITQu4vr4xnSDxMaL' // premade Sarah
const CACHE_MAX = 40 // mp3s kept in memory: a repeat of a part costs no voice and no rate limit
export const SPEECH_PARTS_PER_MINUTE = 20
export const SPEECH_PARTS_PER_HOUR = 300

// A voice id goes into the URL path: only what ElevenLabs uses gets in.
const safeVoice = (v: string | undefined): string | undefined => (v && /^[A-Za-z0-9]{8,64}$/.test(v) ? v : undefined)

export const defaultVoice = (): string => safeVoice(process.env['TUCANO_WATCH_VOICE']?.trim()) ?? FALLBACK_VOICE

const voiceOf = (voiceId?: string): string => safeVoice(voiceId) ?? defaultVoice()
// `tag`: a different kind of audio of the same text (a reply's brief), so the two never share an entry.
const cacheKey = (text: string, voiceId?: string, tag?: string): string => `${tag ? `${tag}:` : ''}${voiceOf(voiceId)}:${text}`
const cache = new Map<string, Buffer>() // insertion order: the first key is the oldest

// The mp3 already made for this text and voice, if any. Callers check it after the core has said who may hear the text.
export const cachedSpeech = (text: string, voiceId?: string, tag?: string): Buffer | undefined => cache.get(cacheKey(text, voiceId, tag))

function remember(key: string, mp3: Buffer): void {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!)
  cache.set(key, mp3)
}

// The mp3 of `text`, or undefined (refused, slow, unreachable): the caller answers 502.
export async function speak(key: string, text: string, voiceId?: string, tag?: string): Promise<Buffer | undefined> {
  const hit = cachedSpeech(text, voiceId, tag)
  if (hit) return hit
  try {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceOf(voiceId)}?output_format=${FORMAT}`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ model_id: MODEL, text }),
      signal: AbortSignal.timeout(SPEECH_MS)
    })
    if (!r.ok) return void console.error('[watch] speech', r.status)
    const mp3 = Buffer.from(await r.arrayBuffer())
    remember(cacheKey(text, voiceId, tag), mp3)
    return mp3
  } catch (e) {
    console.error('[watch] speech', e instanceof Error ? e.name : 'failed') // never the key, never the text
    return undefined
  }
}
