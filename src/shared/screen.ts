// Tucano na tela (src/main/screen-ask.ts): what its settings, the program and the bar share.
import type { ScreenContext } from './types'

// The shortcut that opens the bar, the same names on every system (on a Mac, ctrl is Control and alt is Option).
export type ScreenHotkey = 'ctrl+space' | 'ctrl+alt+space' | 'ctrl+shift+space' | 'alt+space'
export const HOTKEYS: ScreenHotkey[] = ['ctrl+space', 'ctrl+alt+space', 'ctrl+shift+space', 'alt+space']
// Elsewhere Ctrl+Space completes code in most editors.
export const defaultHotkey = (platform: string): ScreenHotkey => (platform === 'darwin' ? 'ctrl+space' : 'ctrl+shift+space')

// Settings › Geral › Tucano na tela, for this computer (the key is the computer's, not a workspace's).
export interface ScreenPrefs {
  on: boolean
  hotkey: ScreenHotkey
  used?: boolean // opened at least once: its window is made ahead
  recordingLater?: boolean // macOS: "not now" to the window's picture, in the balloon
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

// What the balloon gets when it opens.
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
  needs?: 'recording' // macOS: the window's picture isn't allowed yet
  server?: string // the server's name, when the place on screen is one
  canPick: boolean // a click on screen points the question at what was clicked
  canArea?: boolean // Wayland: no click reaches Tucano there; an area is drawn on the picture of the screen
  grows: Place['grows'] // where the card is (placeCard)
  max: number
  stand: number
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

// ---------- an area drawn with the pointer ----------

const DRAWN = 10 // smaller than this, on either side, it was a click that slipped

// The area between where the button went down and where it came up, on that display.
export function areaBetween(from: { x: number; y: number }, to: { x: number; y: number }, display: Box): Box | undefined {
  const cut = (v: number, lo: number, size: number): number => Math.max(lo, Math.min(lo + size, v))
  const x = [from.x, to.x].map((v) => cut(v, display.x, display.w)).sort((a, b) => a - b)
  const y = [from.y, to.y].map((v) => cut(v, display.y, display.h)).sort((a, b) => a - b)
  const box = { x: x[0]!, y: y[0]!, w: x[1]! - x[0]!, h: y[1]! - y[0]! }
  return box.w >= DRAWN && box.h >= DRAWN ? box : undefined
}

// ---------- where the balloon goes ----------

export const CARD = 396 // its width
// Room in its window around the card: for the face that stands on its edge, and for its shadow.
export const PAD = { x: 30, top: 48, bottom: 44 }
const GAP = 44 // from what was clicked to the card under it: the face stands there
const EDGE = 18 // from the screen's edges
const ENOUGH = 300 // a card needs this much height to hold an answer

// The card's place: under what was clicked, else over it, else beside it, else by the pointer. `grows`
// says which edge stays still as the answer comes; `stand` is the face's place along the card's edge.
export interface Place {
  x: number
  y: number // the card's top when it grows down, its bottom when it grows up
  grows: 'down' | 'up'
  max: number // how tall it may get
  stand: number
}

export function placeCard(area: Box, target?: Box, pointer?: { x: number; y: number }): Place {
  const right = area.x + area.w
  const bottom = area.y + area.h
  const clamp = (v: number, lo: number, hi: number): number => Math.round(Math.max(lo, Math.min(hi, v)))
  // Nothing clicked: at the bottom, out of the way of what one wants to point at.
  if (!target) return { x: Math.round(area.x + (area.w - CARD) / 2), y: bottom - 28, grows: 'up', max: Math.round(area.h * 0.7), stand: 20 }
  const x = clamp(target.x + Math.min(8, target.w / 2), area.x + EDGE, right - CARD - EDGE)
  // By a small thing, the face stands right at it.
  const stand = target.w < 200 ? clamp(target.x + target.w / 2 - x - 23, 20, CARD - 92) : 20
  const below = bottom - (target.y + target.h) - GAP - EDGE
  if (below >= ENOUGH) return { x, y: Math.round(target.y + target.h + GAP), grows: 'down', max: Math.round(below), stand }
  const above = target.y - 14 - area.y - PAD.top
  if (above >= ENOUGH) return { x, y: Math.round(target.y - 14), grows: 'up', max: Math.round(above), stand }
  const top = clamp(target.y + 8, area.y + PAD.top, bottom - ENOUGH - EDGE)
  const side = { y: top, grows: 'down' as const, max: bottom - top - EDGE, stand: 20 }
  if (target.x + target.w + 16 + CARD + EDGE <= right) return { ...side, x: Math.round(target.x + target.w + 16) }
  if (target.x - 16 - CARD - EDGE >= area.x) return { ...side, x: Math.round(target.x - 16 - CARD) }
  // As big as the screen (a whole page): next to where it was clicked.
  const p = pointer ?? { x: target.x + target.w / 2, y: target.y + target.h / 2 }
  const y = clamp(p.y + GAP, area.y + PAD.top, bottom - ENOUGH - EDGE)
  return { x: clamp(p.x - 40, area.x + EDGE, right - CARD - EDGE), y, grows: 'down', max: bottom - y - EDGE, stand: 20 }
}

// ---------- what the balloon offers ----------

export type Suggestion = 'better' | 'shorter' | 'mistakes' | 'write' | 'explain' | 'solve' | 'why' | 'reply' | 'summary' | 'todo'

// Two or three ways to start, from what was clicked and nothing else (no model is asked).
export function suggestionsFor(s: ScreenContext): Suggestion[] {
  const el: ScreenContext['element'] = s.area ? { role: 'text', value: s.area.text ?? '' } : s.element
  if (!el) return ['summary', 'todo']
  // A field's name is its label: an empty one has a name too.
  if (el.editable) return el.value?.trim() ? ['better', 'shorter', 'mistakes'] : ['write']
  const text = (el.value || el.name || '').trim()
  if (/\b(erros?|falh(a|ou)|error|failed|failure|exception|denied|negado|inv[aá]lid[oa]|hata)\b/i.test(text)) return ['explain', 'solve']
  if (/\d/.test(text) && /^[\s\p{Sc}R+\-−–(]*[\d.,\s]+\s*[%)kKmMbi]*$/u.test(text)) return ['why', 'explain']
  if (text.length > 140) return ['reply', 'summary', 'todo']
  return ['explain', 'todo']
}

// A text the agent wrote for the field that was clicked: alone in one block (src/core/context.ts asks for
// it that way), so a button can put it there. With none, or more than one, the answer is only read.
export function splitDraft(answer: string): { before: string; draft: string; after: string; code?: true } | undefined {
  const blocks = [...answer.matchAll(/^```([^\n`]*)\n([\s\S]*?)\n?```[ \t]*$/gm)]
  if (blocks.length !== 1 || !blocks[0]![2]!.trim()) return undefined
  const b = blocks[0]!
  return { before: answer.slice(0, b.index).trim(), draft: b[2]!, after: answer.slice(b.index + b[0].length).trim(), ...(/^(|te?xt|plaintext|markdown|md)$/i.test(b[1]!.trim()) ? {} : { code: true as const }) }
}
