// Tucano na tela (src/main/screen-ask.ts): what its settings, the program and the bar share.
import type { ScreenContext } from './types'

export type ScreenHotkey = 'right-option' | 'ctrl+space' | 'ctrl+alt+space' | 'ctrl+shift+space' | 'alt+space'
export const HOTKEYS: Record<'mac' | 'other', ScreenHotkey[]> = { mac: ['right-option'], other: ['ctrl+space', 'ctrl+alt+space', 'ctrl+shift+space', 'alt+space'] }

// Settings › Geral › Tucano na tela, for this computer (the key is the computer's, not a workspace's).
export interface ScreenPrefs {
  on: boolean
  hotkey: ScreenHotkey
}

// How it stands, for that section.
export interface ScreenState extends ScreenPrefs {
  available: boolean // the program is in this build
  running: boolean // watching for the key now
  platform?: 'mac' | 'windows' | 'x11' | 'wayland'
  accessibility: boolean // macOS: Tucano may read other apps and see the key
  screenRecording: boolean // macOS: Tucano may take the window's picture
  error?: string
}

export type Box = { x: number; y: number; w: number; h: number }

// What the bar gets when it opens.
export interface AskPayload {
  id: number
  lang: string
  os: string // process.platform
  hotkey: ScreenHotkey
  screen: ScreenContext
  image?: { data: string; mime: 'image/png'; width: number; height: number } // the window, base64
  outline?: Box // what was clicked, in the image's pixels
  label: string // "Slack · #suporte"
  server?: string // the server's name, when the place on screen is one
}

// "Slack · #suporte", "Google Chrome · github.com": where a question came from, as the bar and the DM show it.
export function placeLabel(s: Pick<ScreenContext, 'app' | 'title' | 'url'>): string {
  let where = ''
  if (s.url) {
    try {
      where = new URL(s.url).hostname.replace(/^www\./, '')
    } catch {
      where = ''
    }
  }
  if (!where && s.title && s.title !== s.app) where = s.title.replace(new RegExp(`\\s*[-–—|]\\s*${s.app.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '')
  return where ? `${s.app} · ${where.length > 48 ? `${where.slice(0, 47)}…` : where}` : s.app
}

// How the key reads: "⌥ direito", "Ctrl+Espaço".
export function hotkeyLabel(k: ScreenHotkey, words: { rightOption: string; space: string }): string {
  return k === 'right-option' ? words.rightOption : k.split('+').map((x) => (x === 'ctrl' ? 'Ctrl' : x === 'alt' ? 'Alt' : x === 'shift' ? 'Shift' : words.space)).join('+')
}
