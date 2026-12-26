import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { Settings, parseJSON } from '../Models'
import { DEFAULT_SKIN, SKINS, SKIN_PALETTES, parseSkin, skinColors, type Skin, type SkinColors } from '../Skins'

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

function blend(fg: string, bg: string, alpha: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16)
  return (
    '#' +
    [1, 3, 5]
      .map((i) => Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha)).toString(16).padStart(2, '0'))
      .join('')
  )
}

type ColorSlot = Exclude<keyof SkinColors, 'art'>
const PAIRS: [ColorSlot, ColorSlot][] = [
  ['text', 'bg'],
  ['text', 'panel'],
  ['text', 'raised'],
  ['text', 'chip'],
  ['text', 'sunk'],
  ['text2', 'bg'],
  ['text2', 'panel'],
  ['text2', 'raised'],
  ['text2', 'chip'],
  ['text2', 'sunk'],
  ['text3', 'bg'],
  ['text3', 'panel'],
  ['text3', 'raised'],
  ['text3', 'chip'],
  ['text3', 'sunk'],
  ['text', 'accentSoft'],
  ['text2', 'accentSoft'],
  ['actionText', 'accentSoft'],
  ['actionText', 'bg'],
  ['actionText', 'panel'],
  ['actionText', 'raised'],
  ['accent', 'bg'],
  ['accent', 'panel'],
  ['onAction', 'action'],
  ['onInk', 'ink'],
  ['ink', 'bg'],
]

function parseHexFields(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/(\w+):\s*0x([0-9A-Fa-f]{6})/g)].map((kv) => [kv[1], '#' + kv[2].toLowerCase()]),
  )
}

function readBalancedCall(src: string, startIndex: number): { content: string; end: number } {
  const open = src.indexOf('(', startIndex)
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')') {
      depth--
      if (depth === 0) return { content: src.slice(open + 1, i), end: i + 1 }
    }
  }
  throw new Error('Unbalanced parentheses in Skins.swift')
}

function parseSwiftBlock(content: string): { colors: Record<string, string>; art: Record<string, string> | null } {
  const artMarker = content.indexOf('art: SkinArt(')
  if (artMarker !== -1) {
    const artCall = readBalancedCall(content, artMarker)
    const withoutArt = content.slice(0, artMarker) + content.slice(artCall.end)
    return { colors: parseHexFields(withoutArt), art: parseHexFields(artCall.content) }
  }
  return { colors: parseHexFields(content), art: null }
}

function parseSwiftSkins(): Record<string, { light: ReturnType<typeof parseSwiftBlock>; dark: ReturnType<typeof parseSwiftBlock> }> {
  const swiftPath = join(import.meta.dirname, '..', '..', '..', '..', 'ios', 'Core', 'Sources', 'TucanoCore', 'Skins.swift')
  const src = readFileSync(swiftPath, 'utf8')
  const result: Record<string, { light: ReturnType<typeof parseSwiftBlock>; dark: ReturnType<typeof parseSwiftBlock> }> = {}
  const caseRe = /case \.(\w+):\s*SkinPalette\(/g
  for (const m of src.matchAll(caseRe)) {
    const palette = readBalancedCall(src, m.index!)
    const lightIdx = palette.content.indexOf('light: SkinColors(')
    const lightCall = readBalancedCall(palette.content, lightIdx)
    const darkIdx = palette.content.indexOf('dark: SkinColors(', lightCall.end)
    const darkCall = readBalancedCall(palette.content, darkIdx)
    result[m[1]] = { light: parseSwiftBlock(lightCall.content), dark: parseSwiftBlock(darkCall.content) }
  }
  return result
}

describe('Skins', () => {
  test('matches desktop skin ids and order', () => {
    const desktopPath = join(import.meta.dirname, '..', '..', '..', '..', '..', 'src', 'shared', 'skins.ts')
    const desktop = readFileSync(desktopPath, 'utf8')
    const match = desktop.match(/export const SKINS = \[([^\]]+)\]/)
    expect(match).not.toBeNull()
    const ids = [...match![1].matchAll(/'(\w+)'/g)].map((m) => m[1])
    expect([...SKINS]).toEqual(ids)
    expect(DEFAULT_SKIN).toBe('papel')
  })

  test('validates skin ids strictly', () => {
    for (const skin of SKINS) expect(parseSkin(skin)).toBe(skin)
    expect(parseSkin(undefined)).toBeNull()
    expect(parseSkin(null)).toBeNull()
    expect(parseSkin('')).toBeNull()
    expect(parseSkin('arara')).toBeNull()
  })

  test('decodes Settings.skin while keeping raw', () => {
    const withSkin = Settings.decode(parseJSON('{"workspaceName":"DM","theme":"dark","skin":"mata","extra":1}'))
    expect(withSkin.skin).toBe('mata')
    expect(withSkin.raw.extra).toBe(1)

    const missing = Settings.decode(parseJSON('{"workspaceName":"DM"}'))
    expect(missing.skin).toBeNull()

    const unknown = Settings.decode(parseJSON('{"workspaceName":"DM","skin":"arara"}'))
    expect(unknown.skin).toBeNull()
    expect(unknown.raw.skin).toBe('arara')
  })

  test('OLED keeps a true black canvas over the dark palette', () => {
    for (const skin of SKINS) {
      const dark = skinColors(skin, true, false)
      const oled = skinColors(skin, true, true)
      expect(oled.bg, skin).toBe('#000000')
      expect({ ...oled, bg: dark.bg }).toEqual(dark)
    }
  })

  test('keeps every text and control pair WCAG AA readable in light, dark, and OLED', () => {
    const weak: string[] = []
    for (const skin of SKINS as readonly Skin[]) {
      for (const mode of [
        { name: 'light', dark: false, oled: false },
        { name: 'dark', dark: true, oled: false },
        { name: 'oled', dark: true, oled: true },
      ]) {
        const c = skinColors(skin, mode.dark, mode.oled)
        for (const [fg, bg] of PAIRS) {
          // Papel preserves today's legacy mobile accent hue (#d9581a / #ff8a3d).
          if (skin === 'papel' && fg === 'accent') continue
          const ratio = contrast(c[fg], c[bg])
          if (ratio < 4.5) weak.push(`${skin} ${mode.name}: ${fg}(${c[fg]}) on ${bg}(${c[bg]}) = ${ratio.toFixed(2)}`)
        }
        // Inactive TabBar label: onInk at 74% over ink.
        const inactive = blend(c.onInk, c.ink, 0.74)
        const tabRatio = contrast(inactive, c.ink)
        if (tabRatio < 4.5) weak.push(`${skin} ${mode.name}: onInk@74%(${inactive}) on ink(${c.ink}) = ${tabRatio.toFixed(2)}`)
      }
    }
    expect(weak).toEqual([])
  })

  test('has art tokens for the seven scenic looks and keeps art.logo WCAG AA readable', () => {
    const weak: string[] = []
    for (const skin of SKINS as readonly Skin[]) {
      for (const dark of [false, true]) {
        const mode = dark ? 'dark' : 'light'
        const art = skinColors(skin, dark, false).art
        if (skin === 'papel') {
          expect(art, `${skin} ${mode}`).toBeNull()
          continue
        }
        expect(art, `${skin} ${mode}`).not.toBeNull()
        const onSky = contrast(art!.logo, art!.sky)
        const onGlow = contrast(art!.logo, art!.glow)
        const dateOnSky = contrast(blend(art!.logo, art!.sky, 0.78), art!.sky)
        if (onSky < 4.5) weak.push(`${skin} ${mode}: art.logo on art.sky = ${onSky.toFixed(2)}`)
        if (onGlow < 4.5) weak.push(`${skin} ${mode}: art.logo on art.glow = ${onGlow.toFixed(2)}`)
        if (dateOnSky < 4.5) weak.push(`${skin} ${mode}: art.logo@78% on art.sky = ${dateOnSky.toFixed(2)}`)
      }
    }
    expect(weak).toEqual([])
  })

  test('matches iOS Skins.swift hex values and art tokens identically', () => {
    const swift = parseSwiftSkins()
    expect(Object.keys(swift).sort()).toEqual([...SKINS].sort())
    for (const skin of SKINS) {
      const { art: lArt, ...lColors } = SKIN_PALETTES[skin].light
      const { art: dArt, ...dColors } = SKIN_PALETTES[skin].dark
      expect(swift[skin].light.colors, `${skin} light colors`).toEqual(lColors)
      expect(swift[skin].dark.colors, `${skin} dark colors`).toEqual(dColors)
      expect(swift[skin].light.art, `${skin} light art`).toEqual(lArt)
      expect(swift[skin].dark.art, `${skin} dark art`).toEqual(dArt)
    }
  })
})
