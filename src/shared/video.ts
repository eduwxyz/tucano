// A video attached to a message: the shapes the page, the core and the agents all share. The bytes of
// a big file never travel in an RPC; a path the core can read does.
export const VIDEO_EXTS = ['.mp4', '.m4v', '.mov', '.webm'] as const

// By extension, not by sniffing: the extractor page finds out whether Chromium can really open it.
export const isVideoName = (name: string): boolean => {
  const lower = name.toLowerCase()
  return VIDEO_EXTS.some((ext) => lower.endsWith(ext))
}

export const MAX_VIDEO_LOCAL = 110 * 1024 * 1024 // understood on this computer; shown as "100 MB"
export const MAX_VIDEO_GEMINI = 1024 * 1024 * 1024 // what the upload path takes; shown as "1 GB"
export const MAX_VIDEOS_PER_MESSAGE = 1
export const VIDEO_INDEX_NAME = '.video.json' // beside the file in artifacts/<id>/
export const VIDEO_SECRET = 'video:gemini:key'

// A video on its way to the core. Never the bytes of a big file: a path the core can read.
export interface VideoUpload {
  name: string
  path?: string // desktop: where the file is on this computer (preload's pathOf)
  upload?: string // server: where /upload?for=message left it (under ~/Enviados)
  data?: string // base64, only for a pasted video that has no path and fits MAX_FILE_BYTES
}

export type VideoPhase = 'copying' | 'frames' | 'listening' | 'gemini-upload' | 'gemini-watching'
// Only the reason travels; the words for it are built with L() where they are shown.
export type VideoFailure = 'format' | 'too-big' | 'no-engine' | 'other'
export type VideoStatus =
  | { phase: VideoPhase; pct?: number }
  | { phase: 'ready'; engine: 'local' | 'gemini'; duration: number; noVoice?: boolean; fellBack?: boolean }
  | { phase: 'failed'; reason: VideoFailure }

export interface VideoFrame { at: number; file: string }
export interface VideoLine { from: number; to: number; text: string }
// artifacts/<id>/.video.json: what the agents read, and where the card's state survives a restart.
export interface VideoIndex {
  status: VideoStatus
  duration?: number
  width?: number
  height?: number
  frames: VideoFrame[]
  sheet?: string // file name of the contact sheet, beside the index
  transcript?: VideoLine[] // local whisper
  speechFailed?: boolean // the sound was there, but it could not be transcribed
  description?: string // Gemini's timeline
  gemini?: { uri: string; mime: string; expires: number } // the uploaded file, reusable for 48 h
}

export const stamp = (seconds: number): string => {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
