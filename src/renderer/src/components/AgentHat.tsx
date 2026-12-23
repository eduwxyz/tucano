// The agents' Christmas hat: one picture (assets/santa-hat.webp, the same fur as felt), set on each character
// where its head is. Only the season shows it: styles.css, under :root[data-holiday].
import type { ReactNode } from 'react'

// Where the middle of the rim goes and how wide the rim is, in the character's own 100-wide box, and the tilt in
// degrees. By hand: between a cat's ears, on one of a bunny's, on the tip of a brush, and never over the eyes.
export const HATS: Record<string, readonly [x: number, y: number, width: number, tilt: number]> = {
  controller: [52, 24, 44, 6],
  barbell: [50, 34, 38, 0],
  mug: [44, 21, 46, 6],
  lightbulb: [51, 12, 42, 8],
  chat: [54, 17, 48, 8],
  sprout: [66, 20, 30, 16],
  'watering-can': [49, 38, 42, 4],
  cat: [50, 24, 37, 0],
  bunny: [64, 17, 25, 14],
  bull: [50, 28, 38, 0],
  ghost: [52, 16, 44, 9],
  rocket: [51, 14, 32, 7],
  brain: [54, 19, 44, 8],
  book: [52, 29, 42, 5],
  camera: [51, 21, 34, 5],
  cloud: [51, 26, 44, 6],
  magnifier: [43, 14, 42, 6],
  'paint-brush': [76, 20, 24, 32],
  palette: [54, 20, 44, 7],
  shield: [53, 17, 46, 7],
  star: [51, 22, 28, 7],
  'witch-hat': [62, 20, 38, 14],
  'tucano-face': [55, 16, 48, 9]
}

// The rim inside the picture: how much of its width it takes. Where its middle is, styles.css has.
const RIM = 0.84

/** `scale`: how much of the box the hat is laid in the character's own box takes (felt leaves air around it). */
export function AgentHat({ id, scale = 1 }: { id: string; scale?: number }): ReactNode {
  const at = HATS[id]
  if (!at) return null
  const [x, y, width, tilt] = at
  return <span className="agent-hat" style={{ left: `${50 + (x - 50) * scale}%`, top: `${50 + (y - 50) * scale}%`, width: `${(width * scale) / RIM}%`, rotate: `${tilt}deg` }} aria-hidden />
}
