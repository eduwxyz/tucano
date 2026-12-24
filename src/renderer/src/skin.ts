import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { DEFAULT_SKIN, type Skin } from '../../shared/skins'
import { useOmarchy } from './omarchy'
import { useStore } from './store'

// A look being tried on (components/Looks.tsx): worn by the whole window, and saved nowhere.
let trying: Skin | null = null
const watchers = new Set<() => void>()
export function trySkin(skin: Skin | null): void {
  if (skin === trying) return
  const put = (): void => {
    trying = skin
    for (const w of watchers) w()
  }
  const fade = (document as Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } }).startViewTransition
  // One look melts into the next, where the window can and the person hasn't asked for less motion.
  if (!fade || matchMedia('(prefers-reduced-motion: reduce)').matches) return put()
  const melting = fade.call(document, () => flushSync(put))
  // Another look picked before this one finished arriving skips the rest of it, which these say by failing.
  for (const p of [melting.ready, melting.finished]) p.catch(() => {})
}

// The look on now. None while an Omarchy desktop's own colors are followed: the bar is drawn in those.
export function useSkin(): Skin | null {
  const tried = useSyncExternalStore(
    (l) => (watchers.add(l), () => void watchers.delete(l)),
    () => trying,
    () => null
  )
  const omarchy = useOmarchy()
  const skin = useStore((s) => s.settings.skin ?? DEFAULT_SKIN)
  return omarchy?.on && omarchy.palette ? null : (tried ?? skin)
}

const query = (): MediaQueryList | null => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null)

// Whether the window is dark now, by the person's theme or, following the system, by the computer's.
export function useDark(): boolean {
  const theme = useStore((s) => s.settings.theme)
  const system = useSyncExternalStore(
    (l) => {
      const q = query()
      q?.addEventListener?.('change', l)
      return () => q?.removeEventListener?.('change', l)
    },
    () => !!query()?.matches,
    () => false
  )
  return theme === 'dark' || (theme !== 'light' && system)
}
