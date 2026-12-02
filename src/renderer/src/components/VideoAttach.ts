// A video picked, dropped or pasted into a message: what it may be, and how it gets to the core
// without its bytes ever riding in an RPC (a path on the desktop, an upload on a server).
import { L } from '../../../shared/lang'
import { MAX_FILE_BYTES } from '../../../shared/types'
import { MAX_VIDEO_GEMINI, MAX_VIDEO_LOCAL, type VideoUpload } from '../../../shared/video'
import { navigate, setTab } from '../store'
import { dataUrlOf } from './Attachments'
import { glideTo } from './SettingsLayout'

// The chip a video leaves in the composer while it goes up: `upload` is filled once the core has
// something to read; `pct` is how far the upload is (a server only).
export type VideoChip = { id: number; name: string; upload: VideoUpload | null; pct?: number | undefined }

// What the composer shows when it won't take a video; `connect` adds the one button that opens Settings.
export type VideoNote = { text: string; connect: boolean }

export type PreparedVideo = { upload: VideoUpload } | { note: VideoNote }

export interface VideoContext {
  gemini: boolean // a Gemini key is saved: bigger videos can go
  server: boolean // a browser on a server: the file goes up first, and the core reads it there
  admin: boolean // only an admin can connect Gemini
  onProgress?: (pct: number) => void
}

// The words for a video too big to understand on this computer, shared with the message's card.
export const needGeminiText = (admin: boolean): string =>
  admin ? L('Esse vídeo é grande demais para entender aqui. Conecte o Gemini e ele assiste por você.', 'This video is too big to understand here. Connect Gemini and it watches for you.') : L('Peça a um administrador para conectar o Gemini.', 'Ask an admin to connect Gemini.')

// Checked before anything is read or sent, so a refused video never shows up as a chip.
export function videoLimit(file: File, ctx: Pick<VideoContext, 'gemini' | 'admin'>): VideoNote | null {
  if (file.size === 0) return { text: L(`${file.name} está vazio.`, `${file.name} is empty.`), connect: false }
  if (file.size > MAX_VIDEO_GEMINI) return { text: L('Vídeos de até 1 GB.', 'Videos up to 1 GB.'), connect: false }
  if (file.size > MAX_VIDEO_LOCAL && !ctx.gemini) return { text: needGeminiText(ctx.admin), connect: ctx.admin }
  return null
}

const unreadable = (): VideoNote => ({ text: L('Não deu para ler esse vídeo. Salve o arquivo e anexe de novo.', "I couldn't read that video. Save the file and attach it again."), connect: false })

export async function prepareVideo(file: File, ctx: VideoContext): Promise<PreparedVideo> {
  const refused = videoLimit(file, ctx)
  if (refused) return { note: refused }
  const name = file.name || L('vídeo', 'video')
  // On a server the file has to go up first: its bytes are not where the core can read them.
  const upload = window.tucano?.upload
  if (ctx.server && upload) {
    try {
      return { upload: { name, upload: await upload(file, 'message', ctx.onProgress) } }
    } catch (e) {
      // The core's error text is bilingual and technical: the person gets a plain line instead (the size case stays readable).
      const text = e instanceof Error && e.message.includes('1 GB') ? L('Vídeos de até 1 GB.', 'Videos up to 1 GB.') : L('Não consegui enviar o vídeo. Confira a conexão e anexe de novo.', "I couldn't send the video. Check your connection and attach it again.")
      return { note: { text, connect: false } }
    }
  }
  const path = window.tucano?.pathOf?.(file)
  if (path) return { upload: { name, path } }
  // A pasted video has no path: only a small one can travel as bytes.
  if (file.size > MAX_FILE_BYTES) return { note: unreadable() }
  try {
    const url = await dataUrlOf(file)
    return { upload: { name, data: url.slice(url.indexOf(',') + 1) } }
  } catch {
    return { note: unreadable() }
  }
}

// Takes the person to a subject of Settings > General, parked the way the page's own jump row does it.
// The page draws after the navigation, so it waits (a second at most) for the subject to exist.
export function openSettingsAt(section: 'app-video' | 'app-dictation'): void {
  setTab('settings', 'geral')
  navigate({ kind: 'settings' })
  let tries = 0
  const go = (): void => {
    const scroller = document.querySelector<HTMLElement>(`[data-settings-section="${section}"]`)?.closest<HTMLElement>('.page__scroll')
    if (scroller) return glideTo(scroller, section, false, { current: null })
    if (++tries < 60) requestAnimationFrame(go)
  }
  requestAnimationFrame(go)
}
