import type { Agent, JSON } from './Models'

/** A drawn avatar's finish (`src/shared/types.ts` AvatarFinish). Flat is null/unset. */
export type AvatarFinish = 'felt' | 'glass'

/** Maps legacy `'fluffy'` to `'felt'` (plush) and drops unknown values. */
export function parseFinish(raw: string | null | undefined): AvatarFinish | null {
  if (raw === 'fluffy' || raw === 'felt') return 'felt'
  if (raw === 'glass') return 'glass'
  return null
}

/** All 23 character IDs that have plush fur bodies in `plush.json`. */
export const PLUSH_IDS = new Set<string>([
  'tucano-face',
  'barbell',
  'book',
  'brain',
  'bull',
  'bunny',
  'camera',
  'cat',
  'chat',
  'cloud',
  'controller',
  'ghost',
  'lightbulb',
  'magnifier',
  'mug',
  'paint-brush',
  'palette',
  'rocket',
  'shield',
  'sprout',
  'star',
  'watering-can',
  'witch-hat',
])

export function hasPlush(id: string | null | undefined): boolean {
  return id != null && PLUSH_IDS.has(id)
}

export function avatarIdOf(def: JSON | null | undefined): string | null {
  if (def != null && typeof def === 'object' && !Array.isArray(def)) {
    const id = def.id
    return typeof id === 'string' ? id : null
  }
  return null
}

type Look = Pick<Agent, 'avatar' | 'avatarFinish' | 'picture' | 'kind'>

/** Its character shows in plush: no picture over it, and one of the characters the plush was made for. */
export function inPlush(a: Look): boolean {
  return a.picture == null && a.kind !== 'tuca' && a.avatarFinish === 'felt' && hasPlush(avatarIdOf(a.avatar))
}

/** It shows a drawn character. The plain face with no finish is the app's own, drawn by the app. */
export function isDrawn(a: Look): boolean {
  return a.avatar != null && a.picture == null && a.kind !== 'tuca' && (a.avatarFinish != null || avatarIdOf(a.avatar) !== 'tucano-face')
}

/** The default face as a drawn character (`src/shared/felt.ts` FACE), so it can wear plush. */
export const DEFAULT_FACE: JSON = {
  version: 1,
  id: 'tucano-face',
  name: 'Face',
  body: { path: 'M35 12H65Q88 12 88 35V65Q88 88 65 88H35Q12 88 12 65V35Q12 12 35 12Z' },
  eyes: { x: 50, y: 47, spacing: 25, scale: 1.2 },
}
