// Tuco, for whoever put him in the toucan's place (Settings.tucoMascot): what TucaMark and SleepingToucan
// (ui.tsx) draw then. One drawing in pieces, at rest exactly the icon's (build/icon-tuco.png); each state
// is a class that moves the pieces (styles.css, .avatar--tuco).
import { useId, type ReactNode } from 'react'

const INK = '#141416'
const CREAM = '#F6F1E6'
const HEAD_AND_BODY = 'M465 145A343 343 0 0 0 122 488C122 725 290 880 610 880C612 720 565 604 465 537Z'
const UPPER_BEAK = 'M501 140H581C863 140 1031 274.5 1042 466H742A241 171.1 0 0 1 501 294.9Z'
const LOWER_BEAK = 'M501 319C507 449 613 542 781 542C835 542 876 526 904 494L918 478H742Z'
// Three feathers, drawn from the shoulder; the CSS puts each wing in its place.
const WING = 'M-52 0C-52 -104 104 -150 296 -132C392 -122 452 -92 448 -48C444 -8 384 2 316 -14C376 20 380 66 326 78C284 88 232 74 196 48C240 84 232 124 180 130C60 138 -52 78 -52 0Z'

// Under this he is too small for his breathing to show (it moves him by 1%), and there can be many of him:
// only his eye moves.
const BREATHES_FROM = 40

// asks: he is waiting on the person. He pecks the edge of his tile, three times, then looks at them and waits.
export function Tuco({ size, busy, happy, asleep, asks, onHat }: { size: number; busy?: boolean; happy?: boolean; asleep?: boolean; asks?: boolean; onHat?: () => void }): ReactNode {
  // Of his own: a gradient taken from another drawing goes away when that one is hidden.
  const id = useId()
  const calls = !!asks && !busy
  const state = `${busy ? 'is-busy' : ''} ${happy ? 'is-happy' : ''} ${asleep ? 'is-asleep' : ''} ${calls ? 'is-asking' : ''} ${size >= BREATHES_FROM ? 'is-breathing' : ''}`
  return (
    <svg className={`avatar avatar--tuca avatar--tuco ${state}`} width={size} height={size} viewBox="0 0 1024 1024" {...(asleep ? { 'aria-hidden': true } : { 'aria-label': 'Tuca' })}>
      <defs>
        <linearGradient id={`${id}beak`} gradientUnits="userSpaceOnUse" x1="420" y1="200" x2="1010" y2="680">
          <stop offset="0" stopColor="#FFB020" />
          <stop offset=".5" stopColor="#FF7A12" />
          <stop offset="1" stopColor="#E8331C" />
        </linearGradient>
        <linearGradient id={`${id}shoulder`} gradientUnits="userSpaceOnUse" x1="-10" y1="0" x2="130" y2="0">
          <stop offset="0" stopColor={CREAM} />
          <stop offset="1" stopColor={CREAM} stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}tile`}>
          <rect width="1024" height="1024" rx="230" />
        </clipPath>
        <clipPath id={`${id}upper`}>
          <path d={UPPER_BEAK} />
        </clipPath>
        <mask id={`${id}tip`} maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="1024">
          <path fill="#fff" d="M0 0H1200V1024H0Z" />
          <circle cx="1042" cy="466" r="135.4" />
        </mask>
      </defs>
      <g className="tuco__tile" clipPath={`url(#${id}tile)`}>
        <path fill={CREAM} d="M0 0H1024V1024H0Z" />
        <g transform="translate(-67 -18)">
          <g className="tuco__whole">
            <g className="tuco__under-hat">
              <g className="tuco__bird">
                <g className="tuco__wing tuco__wing--back">
                  <path className="tuco__feathers" fill="#33333A" d={WING} />
                </g>
                <path fill={INK} d={HEAD_AND_BODY} />
                <g transform="translate(-8 0)">
                  <path className="tuco__jaw" fill="#E4490F" d={LOWER_BEAK} />
                  <path fill="none" stroke={CREAM} strokeWidth="56" d={UPPER_BEAK} />
                  <path mask={`url(#${id}tip)`} fill={`url(#${id}beak)`} d={UPPER_BEAK} />
                  <circle clipPath={`url(#${id}upper)`} cx="1042" cy="466" r="138.4" fill={INK} />
                </g>
                <g className="tuco__eye">
                  <circle cx="338" cy="353" r="95" fill="#fff" />
                  <circle className="tuco__pupil" cx="380" cy="353" r="48" fill={INK} />
                  {calls && <circle className="tuco__glint" cx="370" cy="334" r="15" fill="#fff" />}
                </g>
                {asleep ? (
                  <path d="M262 345Q338 435 414 345" fill="none" stroke="#fff" strokeWidth="32" strokeLinecap="round" />
                ) : (
                  <path className="tuco__squint" d="M262 385Q338 285 414 385" fill="none" stroke="#fff" strokeWidth="34" strokeLinecap="round" />
                )}
                <g className="tuca__hat" onClick={onHat}>
                  <g className="tuco__hat">
                    <g className="tuco__pompom">
                      <path d="M160 262C156 120 280 30 420 62C500 80 540 120 556 168C510 150 470 160 448 172Q262 150 160 262Z" fill="#C8302B" />
                      <circle cx="558" cy="172" r="42" fill="#fff" />
                    </g>
                    <path d="M150 286Q262 150 448 172" fill="none" stroke="#fff" strokeWidth="66" strokeLinecap="round" />
                  </g>
                </g>
                <g className="tuco__wing tuco__wing--front">
                  <g className="tuco__feathers">
                    <path fill="none" stroke={`url(#${id}shoulder)`} strokeWidth="24" strokeLinejoin="round" d={WING} />
                    <path fill={INK} d={WING} />
                  </g>
                </g>
              </g>
            </g>
          </g>
        </g>
        {asleep && (
          <g fill="none" stroke={INK} strokeLinecap="round" strokeLinejoin="round">
            <path className="tuco__z" strokeWidth="20" d="M680 830H750L680 910H750" />
            <path className="tuco__z tuco__z--2" strokeWidth="24" d="M784 756H864L784 848H864" />
          </g>
        )}
      </g>
      {calls && <path className="tuco__knock" fill="none" stroke="#FFC078" strokeWidth="18" strokeLinecap="round" d="M1052 440L1092 404M1064 505H1118M1052 570L1092 606" />}
    </svg>
  )
}
