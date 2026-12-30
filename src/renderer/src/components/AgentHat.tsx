// The agents' Christmas hat (assets/hats, one picture per character, by scripts/plush): the same fur as the body, drawn on that
// character's own head. The rim bows round it, the head's fur comes up over the rim's edge, and the shade it
// throws is in the picture. Only the season shows it: styles.css, under :root[data-holiday].
import type { CSSProperties, ReactNode } from 'react'
import { FELT_SCALE } from '../felt'

const HAT = import.meta.glob<string>('../assets/hats/*.webp', { eager: true, query: '?url', import: 'default' })
export const hatOf = (id: string): string | undefined => HAT[`../assets/hats/${id}.webp`]

/** `scale`: how much of the box the hat is laid in the character's own box takes (the plush leaves air around it). */
export function AgentHat({ id, scale = 1 }: { id: string; scale?: number }): ReactNode {
  const picture = hatOf(id)
  // The pictures are made for the plush's box: over any other finish the hat grows with the body, from the middle.
  return picture && <span className="agent-hat" style={{ backgroundImage: `url(${picture})`, '--hat-grow': scale / FELT_SCALE } as CSSProperties} aria-hidden />
}
