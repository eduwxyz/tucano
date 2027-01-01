import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { Agent, parseJSON } from '../Models'
import { DEFAULT_FACE, PLUSH_IDS, avatarIdOf, hasPlush, parseFinish } from '../Plush'
import { plushBodies, plushEye, plushScript } from '../../generated/plush'

const iosResources = join(import.meta.dirname, '..', '..', '..', '..', 'ios', 'Tucano', 'Resources')
const desktopFeltPath = join(import.meta.dirname, '..', '..', '..', '..', '..', 'src', 'shared', 'felt.ts')

describe('Plush', () => {
  test('parses avatar finishes strictly and maps legacy fluffy to felt', () => {
    expect(parseFinish('felt')).toBe('felt')
    expect(parseFinish('fluffy')).toBe('felt')
    expect(parseFinish('glass')).toBe('glass')
    expect(parseFinish(null)).toBeNull()
    expect(parseFinish(undefined)).toBeNull()
    expect(parseFinish('')).toBeNull()
    expect(parseFinish('paper')).toBeNull()
  })

  test('decodes Agent.avatarFinish while preserving raw JSON', () => {
    const felt = Agent.decode(parseJSON('{"id":"a1","name":"Lia","avatarFinish":"felt","extra":2}'))
    expect(felt.avatarFinish).toBe('felt')
    expect(felt.raw.extra).toBe(2)

    const fluffy = Agent.decode(parseJSON('{"id":"a2","name":"Bia","avatarFinish":"fluffy"}'))
    expect(fluffy.avatarFinish).toBe('felt')
    expect(fluffy.raw.avatarFinish).toBe('fluffy')

    const glass = Agent.decode(parseJSON('{"id":"a3","name":"Cia","avatarFinish":"glass"}'))
    expect(glass.avatarFinish).toBe('glass')

    const invalid = Agent.decode(parseJSON('{"id":"a4","name":"Dia","avatarFinish":"velvet"}'))
    expect(invalid.avatarFinish).toBeNull()
    expect(invalid.raw.avatarFinish).toBe('velvet')
  })

  test('matches desktop DEFAULT_FACE definition', () => {
    const src = readFileSync(desktopFeltPath, 'utf8')
    expect(src).toContain("id: 'tucano-face'")
    const pathMatch = src.match(/path:\s*'([^']+)'/)
    expect(pathMatch).not.toBeNull()
    const def = DEFAULT_FACE as { id: string; body: { path: string }; eyes: { x: number; y: number; spacing: number; scale: number } }
    expect(avatarIdOf(DEFAULT_FACE)).toBe('tucano-face')
    expect(def.body.path).toBe(pathMatch![1])
    expect(def.eyes).toEqual({ x: 50, y: 47, spacing: 25, scale: 1.2 })
    expect(hasPlush('tucano-face')).toBe(true)
    expect(hasPlush('unknown')).toBe(false)
    expect(hasPlush(null)).toBe(false)
  })

  test('bundles plush.json with eye and all 23 bodies matching avatars.json + tucano-face', () => {
    const avatars = JSON.parse(readFileSync(join(iosResources, 'avatars.json'), 'utf8')) as { id: string }[]
    const expectedIds = ['tucano-face', ...avatars.map((a) => a.id)].sort()
    const plushJson = JSON.parse(readFileSync(join(iosResources, 'plush.json'), 'utf8')) as {
      eye: string
      bodies: Record<string, string>
    }

    expect(plushJson.eye.startsWith('data:image/webp;base64,')).toBe(true)
    expect(Object.keys(plushJson.bodies).sort()).toEqual(expectedIds)
    expect([...PLUSH_IDS].sort()).toEqual(expectedIds)
    for (const id of expectedIds) {
      expect(plushJson.bodies[id].startsWith('data:image/webp;base64,'), id).toBe(true)
    }

    // Ensure Android generated plush.ts stays in sync with iOS Resources/plush.json + plush.js.
    expect(plushEye).toBe(plushJson.eye)
    expect(Object.keys(plushBodies).sort()).toEqual(expectedIds)
    expect(plushScript).toBe(readFileSync(join(iosResources, 'plush.js'), 'utf8'))
  })
})
