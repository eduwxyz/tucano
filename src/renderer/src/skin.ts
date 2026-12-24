import { useSyncExternalStore } from 'react'
import { DEFAULT_SKIN, type Skin } from '../../shared/skins'
import { useOmarchy } from './omarchy'
import { useStore } from './store'

// The look on now. None while an Omarchy desktop's own colors are followed: the bar is drawn in those.
export function useSkin(): Skin | null {
  const omarchy = useOmarchy()
  const skin = useStore((s) => s.settings.skin ?? DEFAULT_SKIN)
  return omarchy?.on && omarchy.palette ? null : skin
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
