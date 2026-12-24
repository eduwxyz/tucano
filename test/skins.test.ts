// The looks of Completo: each has every color, on its light and its dark side, and what is read over
// each color stays readable. Reads skins.css as text: the colors are plain hex in light-dark().
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Db } from '../src/core/db'
import { isPersonalSetting } from '../src/core/policy-people'
import { initializeWorkspace } from '../src/core/seed'
import { settingsPatchError } from '../src/core/settings-patch'
import { DEFAULT_SKIN, NEW_INSTALL_SKIN, SKINS, type Skin } from '../src/shared/skins'

const css = readFileSync(join(import.meta.dirname, '..', 'src/renderer/src/skins.css'), 'utf8')
type Side = 'light' | 'dark'

function colors(skin: Skin, side: Side): Record<string, string> {
  const at = css.indexOf(`.skin-tile[data-skin='${skin}'] {`)
  expect(at, skin).toBeGreaterThan(0)
  const block = css.slice(at, css.indexOf('\n}', at))
  return Object.fromEntries([...block.matchAll(/--([\w-]+): light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/g)].map((m) => [m[1]!, side === 'light' ? m[2]! : m[3]!]))
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
// color-mix(in srgb, a N%, b), as completo.css makes its soft blocks.
function mix(a: string, part: number, b: string): string {
  const at = (hex: string, i: number): number => parseInt(hex.slice(i, i + 2), 16)
  return '#' + [1, 3, 5].map((i) => Math.round(at(a, i) * part + at(b, i) * (1 - part)).toString(16).padStart(2, '0')).join('')
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m) as [number, number]
  return (x + 0.05) / (y + 0.05)
}

// [what is read, what it is over]
const PAIRS: [string, string][] = [
  ['text', 'panel'],
  ['text', 'bg'],
  ['text', 'bubble'],
  ['text-2', 'panel'],
  ['text-3', 'panel'],
  ['text-3', 'bg'],
  ['accent', 'panel'],
  ['accent', 'ticket'],
  ['text', 'ticket'],
  ['text-2', 'ticket'],
  ['primary-text', 'primary'],
  ['on-notice', 'notice'],
  ['bar-text', 'bar'],
  ['bar-text', 'bar-foot'],
  ['bar-text', 'bar-on'],
  ['bar-dim', 'bar']
]

describe('the looks', () => {
  it('have the same colors each, none missing', () => {
    const names = Object.keys(colors('mata', 'light')).filter((k) => !k.startsWith('art-')).sort()
    expect(names.length).toBeGreaterThan(20)
    for (const skin of SKINS) expect(Object.keys(colors(skin, 'dark')).filter((k) => !k.startsWith('art-')).sort(), skin).toEqual(names)
  })

  it('keep what is read readable, on both sides', () => {
    const weak: string[] = []
    for (const skin of SKINS)
      for (const side of ['light', 'dark'] as const) {
        const c = colors(skin, side)
        for (const [over, under] of PAIRS) {
          const got = contrast(c[over]!, c[under]!)
          if (!(got >= 4.5)) weak.push(`${skin} ${side}: ${over} over ${under} ${got.toFixed(2)}`)
        }
      }
    expect(weak).toEqual([])
  })

  it('stay readable on the soft blocks, on a page and in a window', () => {
    const weak: string[] = []
    for (const skin of SKINS)
      for (const side of ['light', 'dark'] as const) {
        const c = colors(skin, side)
        for (const [where, soft] of [['page', mix(c['text']!, 0.04, c['panel']!)], ['window', mix(c['text']!, 0.05, c['field']!)]] as const)
          for (const over of ['text', 'text-2', 'text-3', 'accent']) {
            const got = contrast(c[over]!, soft)
            if (!(got >= 4.5)) weak.push(`${skin} ${side}: ${over} on a soft block, ${where} ${got.toFixed(2)}`)
          }
      }
    expect(weak).toEqual([])
  })

  it('are a choice of each person, and only one of them', () => {
    expect(isPersonalSetting('skin')).toBe(true)
    for (const skin of SKINS) expect(settingsPatchError({ skin })).toBeUndefined()
    expect(settingsPatchError({ skin: 'arara' })).toBeTruthy()
  })
})

describe('the look a workspace starts in', () => {
  const dirs: string[] = []
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

  it('is the forest on a new install, and paper on one from before the looks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tucano-skins-'))
    dirs.push(dir)
    const db = new Db(join(dir, 'tucano.db'))
    // Nothing chosen: what an install from before the looks has.
    expect(db.getSettings({} as never).skin ?? DEFAULT_SKIN).toBe('papel')
    initializeWorkspace(db, {})
    expect(db.getSettings({} as never).skin).toBe(NEW_INSTALL_SKIN)
    db.close()
  })
})
