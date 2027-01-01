// The place over the sidebar in each look (src/shared/skins.ts), drawn in the look's own colors
// (skins.css, --art-…), so the same drawing is a day in the light theme and a night in the dark one. It melts into the
// bar: the ground is the bar's color. 'papel' has none.
import { useId, type ReactNode } from 'react'
import type { Skin } from '../../../shared/skins'

const W = 252
const H = 136
const art = (name: string): string => `var(--art-${name})`
const GROUND = 'var(--bar)'

const Land = ({ d, c }: { d: string; c: string }): ReactNode => <path d={`${d}V${H}H0Z`} fill={c} />
const Sun = ({ x, y, r }: { x: number; y: number; r: number }): ReactNode => (
  <g className="landscape__sun">
    <circle cx={x} cy={y} r={r * 1.4} fill={art('sun')} opacity=".16" />
    <circle cx={x} cy={y} r={r} fill={art('sun')} />
  </g>
)
const Birds = ({ x, y }: { x: number; y: number }): ReactNode => (
  <path className="landscape__day" transform={`translate(${x} ${y})`} d="M0 13q5-1 8 3 2-6 8-7M20 0q3 0 5 3 1-4 5-5" fill="none" stroke={art('5')} strokeWidth="1.55" strokeLinecap="round" />
)
const STARS = [[171, 38, 1], [146, 52, 0.8], [240, 12, 0.6], [126, 11, 0.8], [237, 56, 0.9], [193, 15, 0.7], [22, 70, 0.8], [88, 62, 0.6], [112, 66, 0.8]] as const
const Stars = (): ReactNode => (
  <g className="landscape__night" fill={art('spark')}>
    {STARS.map(([x, y, r]) => (
      <circle key={x} cx={x} cy={y} r={r} />
    ))}
    <path d="m155 22 1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
  </g>
)

// ---------- what grows and stands in them ----------
const Fronds = ({ at, c }: { at: string; c: string }): ReactNode => (
  <path transform={at} fill={c} d="M0 0Q2-13 16-21Q14-12 0 0M-2-4Q-7-17 2-34Q6-18-2-4M-7-12Q-19-19-22-36Q-9-31-7-12M-12-18Q-25-18-36-30Q-22-33-12-18M-6-8Q-25-8-31-18Q-17-19-6-8M0 0Q-10 0-20-5Q-11-9 0 0" />
)
const Palm = ({ x, y, s, flip }: { x: number; y: number; s: number; flip?: boolean }): ReactNode => (
  <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`} fill={GROUND}>
    <path d="M-2 62Q4 30-3 0L1-1Q9 30 5 62Z" />
    {[-168, -140, -108, -72, -40, -12, 14].map((a) => (
      <path key={a} transform={`rotate(${a})`} d="M0 0Q14-9 32-1Q38 3 41 9Q30 4 24 6Q27 3 20 3Q22 6 14 4Q9 4 0 0" />
    ))}
  </g>
)
const Cactus = ({ x, y, s }: { x: number; y: number; s: number }): ReactNode => (
  <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 40V-24M0 12H-13V-6M0 2H13V-15" fill="none" stroke={GROUND} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
)
const Araucaria = ({ x, y, s, c = GROUND }: { x: number; y: number; s: number; c?: string }): ReactNode => (
  <g transform={`translate(${x} ${y}) scale(${s})`} fill={c}>
    <path d="M-1.5 46-1-14H1L1.5 46ZM0-16Q-14-14-22-25Q-17-10 0-9Q17-10 22-25Q14-14 0-16M0-6Q-10-5-16-13Q-12-1 0-1Q12-1 16-13Q10-5 0-6" />
    <ellipse cy="-20" rx="9" ry="4.5" />
    {[[-21, -25, 4], [21, -25, 4], [-15, -13, 3.2], [15, -13, 3.2]].map(([cx, cy, r]) => (
      <circle key={cx} cx={cx} cy={cy} r={r} />
    ))}
  </g>
)
const Dots = ({ at, c }: { at: readonly (readonly [number, number, number])[]; c: string }): ReactNode => (
  <g fill={c}>
    {at.map(([x, y, r]) => (
      <circle key={`${x} ${y}`} cx={x} cy={y} r={r} />
    ))}
  </g>
)
const Ipe = ({ x, y, s }: { x: number; y: number; s: number }): ReactNode => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M-3 46Q0 22-2 6L-16-8L-13-10L0 1L12-13L15-11L3 8Q2 26 5 46Z" fill={GROUND} />
    <Dots c={art('3')} at={[[-20, -10, 14], [2, -22, 18], [22, -12, 14], [-4, -6, 13], [12, -2, 10]]} />
    <Dots c={art('spark')} at={[[-23, -15, 9], [-8, -28, 10], [8, -30, 9], [22, -19, 9], [2, -14, 9], [-14, -4, 6], [16, -6, 6]]} />
  </g>
)
// A building; the near ones have their windows lit, in a pattern that is always the same.
const Tower = ({ x, y, w, c, lit }: { x: number; y: number; w: number; c: string; lit?: boolean }): ReactNode => {
  const windows: ReactNode[] = []
  for (let row = 0; lit && row < (110 - y) / 6; row++)
    for (let col = 0; col < Math.floor((w - 3) / 4.5); col++)
      if ((row * 7 + col * 5 + x) % 3) windows.push(<rect key={`${row} ${col}`} x={x + 2.5 + col * 4.5} y={y + 4 + row * 6} width="2" height="2.8" fill={art('spark')} opacity={(row + col + x) % 4 ? 0.85 : 0.4} />)
  return (
    <>
      <rect x={x} y={y} width={w} height={H - y} fill={c} />
      {windows}
    </>
  )
}
const Towers = ({ at, c, lit }: { at: readonly (readonly [number, number, number])[]; c: string; lit?: boolean }): ReactNode => at.map(([x, y, w]) => <Tower key={x} x={x} y={y} w={w} c={c} lit={lit} />)

// A colonial house on the street: arched door and windows, an upper floor when it is tall.
const House = ({ x, w, top, c, two }: { x: number; w: number; top: number; c: string; two?: boolean }): ReactNode => {
  const mid = x + w / 2
  const arch = (cx: number, y: number, half: number, foot: number, fill: string): ReactNode => <path key={`${cx} ${y}`} d={`M${cx - half} ${foot}V${y + half}A${half} ${half} 0 0 1 ${cx + half} ${y + half}V${foot}Z`} fill={fill} />
  const panes = (y: number, at: number[]): ReactNode => at.map((dx) => arch(mid + dx, y, 2.1, y + 7, art('spark')))
  return (
    <>
      <rect x={x} y={top} width={w + 0.4} height={H - top} fill={c} />
      <path d={`M${x - 1.2} ${top}L${x + 3.5} ${top - 6}H${x + w - 3.5}L${x + w + 1.2} ${top}Z`} fill={GROUND} opacity=".78" />
      <rect x={x} y={top} width={w + 0.4} height="1.8" fill={art('spark')} opacity=".75" />
      {two && panes(top + 4.5, [-8.5, 0, 8.5])}
      {panes(106, [-8.5, 8.5])}
      {arch(mid, 105.6, 2.9, 122, GROUND)}
    </>
  )
}

// ---------- the places ----------
const PLACES: Record<Exclude<Skin, 'papel'>, () => ReactNode> = {
  mata: () => (
    <>
      <Sun x={183} y={85} r={26} />
      <Land c={art('1')} d="M0 86Q23 78 46 87T88 92Q107 89 123 94T157 91Q179 84 206 91L252 70" />
      <Land c={art('2')} d="M0 84Q36 71 73 90T130 100Q151 93 184 97Q220 98 252 69" />
      <Land c={art('3')} d="M0 96Q29 83 72 97Q114 113 161 104T252 78" />
      <Land c={art('4')} d="M0 93C24 93 41 96 69 104C100 114 156 120 194 101Q220 89 252 92" />
      <Birds x={109} y={61} />
      <Fronds c={art('5')} at="translate(30 117) rotate(34) scale(1.28)" />
      <Fronds c={art('5')} at="translate(212 120) rotate(-20) scale(.79)" />
      <Land c={GROUND} d="M0 61Q15 68 16 94Q23 79 44 79Q40 88 27 96Q50 89 65 94Q58 100 43 102Q61 103 76 111Q106 119 145 117Q174 116 202 108Q211 88 227 81Q227 94 216 102Q229 96 236 80Q244 66 252 65" />
      <Fronds c={GROUND} at="translate(254 111) scale(1.08)" />
      <Fronds c={GROUND} at="translate(68 119) rotate(73) scale(.58)" />
      <path fill={art('4')} d="M0 84Q7 87 19 109Q4 102 0 99M0 101Q21 108 34 119Q8 115 0 109M252 88Q249 100 229 113Q238 94 252 88M252 104Q246 115 236 118Q240 109 252 104" />
    </>
  ),
  praia: () => (
    <>
      <Sun x={178} y={88} r={24} />
      <path d="M0 90Q8 72 26 70Q42 70 50 84Q58 80 64 90ZM58 90Q71 57 84 56Q98 57 105 77Q111 80 118 90Z" fill={art('1')} />
      <rect y="89" width={W} height="47" fill={art('2')} />
      <path d="M162 92h32M168 96h21M158 100h18M181 101h14" stroke={art('sun')} strokeWidth="1.6" strokeLinecap="round" opacity=".75" />
      <g transform="translate(131 76)">
        <path d="M0 14V-6L10 12Z" fill={art('spark')} />
        <path d="M-2 0V13H-9Z" fill={art('spark')} opacity=".8" />
        <path d="M-10 15H12L8 19H-6Z" fill={art('5')} />
      </g>
      <Land c={art('3')} d="M0 104Q20 98 40 104T80 104T120 104T160 104T200 104T240 104T280 104" />
      <Land c={art('4')} d="M-12 112Q10 105 32 112T76 112T120 112T164 112T208 112T252 112" />
      <path d="M-12 112Q10 105 32 112T76 112T120 112T164 112T208 112T252 112" fill="none" stroke={art('spark')} strokeWidth="1.2" opacity=".5" />
      <Land c={GROUND} d="M0 121Q28 114 58 120T126 121T190 119T252 114" />
      <Palm x={229} y={84} s={0.86} flip />
      <Palm x={13} y={88} s={0.72} />
      <Birds x={104} y={58} />
    </>
  ),
  ipe: () => (
    <>
      <Sun x={150} y={88} r={24} />
      <Land c={art('1')} d="M0 92Q50 74 104 90T200 88T252 82" />
      <Land c={art('2')} d="M0 100Q44 88 96 100T190 100T252 92" />
      <Ipe x={96} y={92} s={0.42} />
      <Land c={art('4')} d="M0 110Q60 98 122 110T252 104" />
      <Ipe x={217} y={94} s={0.86} />
      <Ipe x={22} y={97} s={0.72} />
      <Land c={GROUND} d="M0 120Q40 111 92 119T182 119T252 114" />
      <Dots c={art('spark')} at={[[62, 82, 1.7], [74, 98, 1.4], [118, 76, 1.5], [168, 92, 1.7], [176, 70, 1.3], [128, 112, 1.6], [56, 113, 1.8], [152, 116, 1.5], [188, 115, 1.8], [84, 117, 1.3]]} />
    </>
  ),
  sertao: () => (
    <>
      <Sun x={172} y={78} r={29} />
      <path d="M0 96V80L10 78 14 71H52L58 82 74 85 82 96ZM196 98 206 84 210 72H252V98Z" fill={art('1')} />
      <Land c={art('2')} d="M0 96Q60 84 122 97T252 92" />
      <Land c={art('3')} d="M0 105Q70 92 140 106T252 101" />
      <Land c={art('4')} d="M0 113Q50 104 110 113T252 109" />
      <Cactus x={222} y={88} s={0.95} />
      <Cactus x={196} y={104} s={0.5} />
      <Cactus x={28} y={92} s={0.8} />
      <Land c={GROUND} d="M0 121Q42 113 98 120T190 119T252 115" />
      <Birds x={102} y={58} />
    </>
  ),
  serra: () => (
    <>
      <Sun x={160} y={78} r={22} />
      <Land c={art('1')} d="M0 92 24 74 40 84 70 56 92 78 112 68 146 94 176 72 200 86 228 62 252 80" />
      <Land c={art('2')} d="M0 98 30 86 58 74 88 98 118 86 150 104 190 82 222 98 252 86" />
      <Land c={art('3')} d="M0 104 36 96 70 106 112 98 158 112 204 98 252 108" />
      <Araucaria x={92} y={92} s={0.42} c={art('4')} />
      <Araucaria x={110} y={96} s={0.34} c={art('4')} />
      <Araucaria x={176} y={94} s={0.4} c={art('4')} />
      <Land c={art('4')} d="M0 113Q60 102 124 114T252 109" />
      <Araucaria x={222} y={84} s={1} />
      <Araucaria x={196} y={100} s={0.55} />
      <Araucaria x={25} y={91} s={0.82} />
      <Araucaria x={50} y={104} s={0.45} />
      <Land c={GROUND} d="M0 121Q50 113 108 120T252 116" />
      <Birds x={100} y={60} />
    </>
  ),
  cidade: () => (
    <>
      <Sun x={168} y={82} r={24} />
      <Towers c={art('1')} at={[[0, 82, 14], [18, 74, 12], [46, 84, 16], [74, 78, 11], [100, 88, 15], [128, 80, 10], [196, 84, 14], [226, 76, 13]]} />
      <Towers c={art('2')} at={[[8, 90, 13], [34, 82, 11], [60, 93, 16], [86, 86, 11], [112, 95, 15], [184, 92, 12], [212, 84, 11], [240, 90, 13]]} />
      <g stroke={art('3')} fill="none">
        <path d="M143 116 156 66 169 116M148 96H164" strokeWidth="2.6" />
        <path d={[0, 1, 2, 3, 4].map((i) => `M${154 - i * 1.6} ${72 + i * 6} ${112 + i * 7} 112M${158 + i * 1.6} ${72 + i * 6} ${200 - i * 7} 112`).join('')} strokeWidth=".7" />
      </g>
      <rect x="100" y="111" width="112" height="3" fill={art('3')} />
      <Towers c={art('4')} lit at={[[0, 98, 18], [22, 88, 15], [41, 102, 20], [205, 100, 17], [225, 86, 16]]} />
      <Land c={GROUND} d="M0 121Q8 113 18 119Q26 112 38 119Q52 113 64 120Q90 116 124 120T190 119Q198 112 210 118Q222 111 234 118Q244 113 252 118" />
    </>
  ),
  olinda: () => (
    <>
      <Sun x={176} y={80} r={23} />
      <Land c={art('1')} d="M0 96Q40 78 92 74T190 90T252 84" />
      <Land c={art('2')} d="M0 104Q60 88 120 92T252 98" />
      <path fill={art('spark')} d="M86 64H93V80H86ZM105 64H112V80H105ZM92 80V69L99 63L106 69V80Z" />
      <g fill={GROUND} opacity=".8">
        <path d="M85.5 64 89.5 57 93.5 64ZM104.5 64 108.5 57 112.5 64ZM97 80V75A2 2 0 0 1 101 75V80Z" />
        <circle cx="99" cy="70" r="1.3" />
      </g>
      <Palm x={136} y={72} s={0.44} />
      <House x={-6} w={30} top={88} c={art('4')} two />
      <House x={24} w={27} top={97} c={art('3')} />
      <House x={51} w={29} top={89} c={art('5')} two />
      <House x={80} w={27} top={99} c={art('1')} />
      <House x={107} w={29} top={95} c={art('3')} />
      <House x={136} w={27} top={99} c={art('4')} />
      <House x={163} w={29} top={90} c={art('5')} two />
      <House x={192} w={28} top={98} c={art('3')} />
      <House x={220} w={33} top={87} c={art('4')} two />
      <Land c={GROUND} d="M0 121Q60 114 126 119T252 115" />
    </>
  )
}

export function Landscape({ skin }: { skin: Skin | null }): ReactNode {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (!skin || skin === 'papel') return null
  const Place = PLACES[skin]
  return (
    <svg className="landscape" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={`sky-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={art('sky')} />
          <stop offset=".72" stopColor={art('glow')} />
        </linearGradient>
        {/* A little grain, like a print. */}
        <filter id={`grain-${id}`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".73" numOctaves="3" stitchTiles="stitch" />
        </filter>
      </defs>
      <rect width={W} height={H} fill={`url(#sky-${id})`} />
      <Stars />
      <Place />
      <rect width={W} height="128" filter={`url(#grain-${id})`} opacity=".12" style={{ mixBlendMode: 'soft-light' }} />
    </svg>
  )
}

// The same place behind who did a finished piece of work (components/ResultCard.tsx): in the colors of the card
// (work.css fades them), coming out of plain hills on the right, over a ground that is the card itself. The sky is the
// one of the hour it ended: the sun high or low, or the moon.
export function WorkScene({ skin, at }: { skin: Skin | null; at: number }): ReactNode {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  if (!skin || skin === 'papel') return null
  const Place = PLACES[skin]
  const hour = new Date(at).getHours() + new Date(at).getMinutes() / 60
  const night = hour >= 18.5 || hour < 5.5
  const y = night ? 40 : 42 + Math.min(18, Math.abs(hour - 12.5) * 3)
  return (
    <svg className={`work-scene ${night ? 'is-night' : ''}`} viewBox="0 0 560 112" preserveAspectRatio="xMaxYMax slice" aria-hidden>
      <defs>
        <linearGradient id={`in-${id}`} x1="0" x2="1">
          <stop offset=".14" stopColor="#000" />
          <stop offset=".42" stopColor="#fff" />
        </linearGradient>
        <mask id={`place-${id}`} maskUnits="userSpaceOnUse" x="196" y="0" width="364" height="112">
          <rect x="196" width="364" height="112" fill={`url(#in-${id})`} />
        </mask>
      </defs>
      {night && (
        <g className="work-scene__stars">
          {([[352, 18, 1.5], [388, 44, 1], [470, 14, 1.3], [508, 42, 1], [316, 40, 1], [258, 22, 1.2], [534, 20, 1], [206, 38, 1]] as const).map(([cx, cy, r]) => (
            <circle key={cx} cx={cx} cy={cy} r={r} />
          ))}
        </g>
      )}
      <g className="work-scene__light">
        <circle cx="424" cy={y} r={night ? 31 : 43} className="is-glow" />
        {night ? <path d={`M430 ${y - 22}a23 23 0 1 0 17 34a19 19 0 0 1-17-34z`} /> : <circle cx="424" cy={y} r="30" />}
      </g>
      <path d="M0 78Q60 58 130 72T270 76Q330 60 400 74T560 68V112H0Z" fill={art('1')} />
      <path d="M0 86Q80 74 170 86T340 88Q420 80 560 84V112H0Z" fill={art('2')} />
      <g mask={`url(#place-${id})`}>
        <g transform="translate(182 -70) scale(1.5)">
          <Place />
        </g>
      </g>
      <path d="M0 98Q90 86 190 93T380 99Q470 103 560 92V113H0Z" className="work-scene__ground" />
    </svg>
  )
}
