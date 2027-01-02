// Tucano na tela (src/main/screen-ask.ts): what its settings, the program and the bar share.
import type { ScreenContext } from './types'

// The shortcut that opens the bar, the same names on every system (on a Mac, ctrl is Control and alt is Option).
export type ScreenHotkey = 'ctrl+space' | 'ctrl+alt+space' | 'ctrl+shift+space' | 'alt+space'
export const HOTKEYS: ScreenHotkey[] = ['ctrl+space', 'ctrl+alt+space', 'ctrl+shift+space', 'alt+space']
export const DEFAULT_HOTKEY: ScreenHotkey = 'ctrl+space'

// Settings › Geral › Tucano na tela, for this computer (the key is the computer's, not a workspace's).
export interface ScreenPrefs {
  on: boolean
  hotkey: ScreenHotkey
}

// How it stands, for that section.
export interface ScreenState extends ScreenPrefs {
  available: boolean // the program is in this build
  running: boolean // watching for the shortcut now
  platform?: 'mac' | 'windows' | 'x11' | 'wayland'
  accessibility: boolean // macOS: Tucano may read other apps and see the shortcut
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
  image?: { data: string; mime: 'image/png' | 'image/jpeg'; width: number; height: number } // the window, base64
  icon?: string // the app's icon, a data URL
  pending?: boolean // opened at once: the picture and the window's text are on their way
  outline?: Box // what was clicked, in the image's pixels
  label: string // "Slack · #suporte"
  server?: string // the server's name, when the place on screen is one
  canPick: boolean // a click on screen points the question at what was clicked
  update?: boolean // a click while the bar was open: the same question, about something else
}

// Where a question came from, in two parts: the app, and the place in it (the site in a browser, else
// the window's title without the app's name, a "(3)" of unread things or anything past 48 characters).
export function placeParts(s: Pick<ScreenContext, 'app' | 'title' | 'url'>): { app: string; place: string } {
  let where = ''
  if (s.url) {
    try {
      where = new URL(s.url).hostname.replace(/^www\./, '')
    } catch {
      where = ''
    }
  }
  if (!where && s.title && s.title !== s.app) {
    const app = s.app.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    where = s.title
      .replace(/^\(\d+\+?\)\s*/, '')
      .replace(new RegExp(`\\s*[-–—|·:]\\s*${app}$`), '')
      .replace(new RegExp(`^${app}\\s*[-–—|·:]\\s*`), '')
      .trim()
    if (where === s.app) where = ''
  }
  return { app: s.app, place: where.length > 48 ? `${where.slice(0, 47).trimEnd()}…` : where }
}

// "Slack · #suporte", "Google Chrome · github.com": where a question came from, as the DM shows it.
export function placeLabel(s: Pick<ScreenContext, 'app' | 'title' | 'url'>): string {
  const { app, place } = placeParts(s)
  return place ? `${app} · ${place}` : app
}

// How the shortcut reads: "⌃ Espaço" on a Mac, "Ctrl+Espaço" elsewhere.
export function hotkeyLabel(k: ScreenHotkey, space: string, mac: boolean): string {
  const keys = k.split('+').map((x) => (x === 'ctrl' ? (mac ? '⌃' : 'Ctrl') : x === 'alt' ? (mac ? '⌥' : 'Alt') : x === 'shift' ? (mac ? '⇧' : 'Shift') : space))
  return mac ? `${keys.slice(0, -1).join('')} ${keys.at(-1)}` : keys.join('+')
}
