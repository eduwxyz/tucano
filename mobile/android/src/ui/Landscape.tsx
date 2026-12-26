import { useId, type ReactNode } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { skinArt, type Skin, type SkinArt } from '../core/Skins';
import type { Color } from './Theme';

const W = 252;
const H = 136;

type Ctx = { art: SkinArt; ground: Color; dark: boolean };

const Land = ({ d, c }: { d: string; c: Color }) => <Path d={`${d}V${H}H0Z`} fill={c} />;

const Sun = ({ x, y, r, c }: { x: number; y: number; r: number; c: Color }) => (
  <>
    <Circle cx={x} cy={y} r={r * 1.4} fill={c} opacity={0.16} />
    <Circle cx={x} cy={y} r={r} fill={c} />
  </>
);

const Birds = ({ x, y, c, dark }: { x: number; y: number; c: Color; dark: boolean }) =>
  dark ? null : (
    <Path
      transform={`translate(${x} ${y})`}
      d="M0 13q5-1 8 3 2-6 8-7M20 0q3 0 5 3 1-4 5-5"
      fill="none"
      stroke={c}
      strokeWidth={1.55}
      strokeLinecap="round"
    />
  );

const STARS = [
  [171, 38, 1],
  [146, 52, 0.8],
  [240, 12, 0.6],
  [126, 11, 0.8],
  [237, 56, 0.9],
  [193, 15, 0.7],
  [22, 70, 0.8],
  [88, 62, 0.6],
  [112, 66, 0.8],
] as const;

const Stars = ({ c, dark }: { c: Color; dark: boolean }) =>
  dark ? (
    <G fill={c}>
      {STARS.map(([x, y, r]) => (
        <Circle key={x} cx={x} cy={y} r={r} />
      ))}
      <Path d="m155 22 1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
    </G>
  ) : null;

const Fronds = ({ transform, c }: { transform: string; c: Color }) => (
  <Path
    transform={transform}
    fill={c}
    d="M0 0Q2-13 16-21Q14-12 0 0M-2-4Q-7-17 2-34Q6-18-2-4M-7-12Q-19-19-22-36Q-9-31-7-12M-12-18Q-25-18-36-30Q-22-33-12-18M-6-8Q-25-8-31-18Q-17-19-6-8M0 0Q-10 0-20-5Q-11-9 0 0"
  />
);

const Palm = ({ x, y, s, flip, c }: { x: number; y: number; s: number; flip?: boolean; c: Color }) => (
  <G transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`} fill={c}>
    <Path d="M-2 62Q4 30-3 0L1-1Q9 30 5 62Z" />
    {[-168, -140, -108, -72, -40, -12, 14].map((a) => (
      <Path
        key={a}
        transform={`rotate(${a})`}
        d="M0 0Q14-9 32-1Q38 3 41 9Q30 4 24 6Q27 3 20 3Q22 6 14 4Q9 4 0 0"
      />
    ))}
  </G>
);

const Cactus = ({ x, y, s, c }: { x: number; y: number; s: number; c: Color }) => (
  <Path
    transform={`translate(${x} ${y}) scale(${s})`}
    d="M0 40V-24M0 12H-13V-6M0 2H13V-15"
    fill="none"
    stroke={c}
    strokeWidth={7}
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

const Araucaria = ({ x, y, s, c }: { x: number; y: number; s: number; c: Color }) => (
  <G transform={`translate(${x} ${y}) scale(${s})`} fill={c}>
    <Path d="M-1.5 46-1-14H1L1.5 46ZM0-16Q-14-14-22-25Q-17-10 0-9Q17-10 22-25Q14-14 0-16M0-6Q-10-5-16-13Q-12-1 0-1Q12-1 16-13Q10-5 0-6" />
    <Ellipse cy={-20} rx={9} ry={4.5} />
    {[
      [-21, -25, 4],
      [21, -25, 4],
      [-15, -13, 3.2],
      [15, -13, 3.2],
    ].map(([cx, cy, r]) => (
      <Circle key={cx} cx={cx} cy={cy} r={r} />
    ))}
  </G>
);

const Dots = ({ at, c }: { at: readonly (readonly [number, number, number])[]; c: Color }) => (
  <G fill={c}>
    {at.map(([x, y, r]) => (
      <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
    ))}
  </G>
);

const Ipe = ({ x, y, s, art, ground }: { x: number; y: number; s: number; art: SkinArt; ground: Color }) => (
  <G transform={`translate(${x} ${y}) scale(${s})`}>
    <Path d="M-3 46Q0 22-2 6L-16-8L-13-10L0 1L12-13L15-11L3 8Q2 26 5 46Z" fill={ground} />
    <Dots
      c={art.c3}
      at={[
        [-20, -10, 14],
        [2, -22, 18],
        [22, -12, 14],
        [-4, -6, 13],
        [12, -2, 10],
      ]}
    />
    <Dots
      c={art.spark}
      at={[
        [-23, -15, 9],
        [-8, -28, 10],
        [8, -30, 9],
        [22, -19, 9],
        [2, -14, 9],
        [-14, -4, 6],
        [16, -6, 6],
      ]}
    />
  </G>
);

const Tower = ({ x, y, w, c, lit, spark }: { x: number; y: number; w: number; c: Color; lit?: boolean; spark: Color }) => {
  const windows: ReactNode[] = [];
  if (lit) {
    for (let row = 0; row < (110 - y) / 6; row++) {
      for (let col = 0; col < Math.floor((w - 3) / 4.5); col++) {
        if ((row * 7 + col * 5 + x) % 3) {
          windows.push(
            <Rect
              key={`${row}-${col}`}
              x={x + 2.5 + col * 4.5}
              y={y + 4 + row * 6}
              width={2}
              height={2.8}
              fill={spark}
              opacity={(row + col + x) % 4 ? 0.85 : 0.4}
            />,
          );
        }
      }
    }
  }
  return (
    <>
      <Rect x={x} y={y} width={w} height={H - y} fill={c} />
      {windows}
    </>
  );
};

const Towers = ({ at, c, lit, spark }: { at: readonly (readonly [number, number, number])[]; c: Color; lit?: boolean; spark: Color }) => (
  <>
    {at.map(([x, y, w]) => (
      <Tower key={x} x={x} y={y} w={w} c={c} lit={lit} spark={spark} />
    ))}
  </>
);

const archPath = (cx: number, y: number, half: number, foot: number) =>
  `M${cx - half} ${foot}V${y + half}A${half} ${half} 0 0 1 ${cx + half} ${y + half}V${foot}Z`;

const House = ({ x, w, top, c, two, spark, ground }: { x: number; w: number; top: number; c: Color; two?: boolean; spark: Color; ground: Color }) => {
  const mid = x + w / 2;
  const panes = (y: number, at: number[]) => at.map((dx) => <Path key={`${y}-${dx}`} d={archPath(mid + dx, y, 2.1, y + 7)} fill={spark} />);
  return (
    <>
      <Rect x={x} y={top} width={w + 0.4} height={H - top} fill={c} />
      <Path d={`M${x - 1.2} ${top}L${x + 3.5} ${top - 6}H${x + w - 3.5}L${x + w + 1.2} ${top}Z`} fill={ground} opacity={0.78} />
      <Rect x={x} y={top} width={w + 0.4} height={1.8} fill={spark} opacity={0.75} />
      {two ? panes(top + 4.5, [-8.5, 0, 8.5]) : null}
      {panes(106, [-8.5, 8.5])}
      <Path d={archPath(mid, 105.6, 2.9, 122)} fill={ground} />
    </>
  );
};

const PLACES: Record<Exclude<Skin, 'papel'>, (ctx: Ctx) => ReactNode> = {
  mata: ({ art, ground, dark }) => (
    <>
      <Sun x={183} y={85} r={26} c={art.sun} />
      <Land c={art.c1} d="M0 86Q23 78 46 87T88 92Q107 89 123 94T157 91Q179 84 206 91L252 70" />
      <Land c={art.c2} d="M0 84Q36 71 73 90T130 100Q151 93 184 97Q220 98 252 69" />
      <Land c={art.c3} d="M0 96Q29 83 72 97Q114 113 161 104T252 78" />
      <Land c={art.c4} d="M0 93C24 93 41 96 69 104C100 114 156 120 194 101Q220 89 252 92" />
      <Birds x={109} y={61} c={art.c5} dark={dark} />
      <Fronds c={art.c5} transform="translate(30 117) rotate(34) scale(1.28)" />
      <Fronds c={art.c5} transform="translate(212 120) rotate(-20) scale(0.79)" />
      <Land
        c={ground}
        d="M0 61Q15 68 16 94Q23 79 44 79Q40 88 27 96Q50 89 65 94Q58 100 43 102Q61 103 76 111Q106 119 145 117Q174 116 202 108Q211 88 227 81Q227 94 216 102Q229 96 236 80Q244 66 252 65"
      />
      <Fronds c={ground} transform="translate(254 111) scale(1.08)" />
      <Fronds c={ground} transform="translate(68 119) rotate(73) scale(0.58)" />
      <Path
        fill={art.c4}
        d="M0 84Q7 87 19 109Q4 102 0 99M0 101Q21 108 34 119Q8 115 0 109M252 88Q249 100 229 113Q238 94 252 88M252 104Q246 115 236 118Q240 109 252 104"
      />
    </>
  ),
  praia: ({ art, ground, dark }) => (
    <>
      <Sun x={178} y={88} r={24} c={art.sun} />
      <Path d="M0 90Q8 72 26 70Q42 70 50 84Q58 80 64 90ZM58 90Q71 57 84 56Q98 57 105 77Q111 80 118 90Z" fill={art.c1} />
      <Rect y={89} width={W} height={47} fill={art.c2} />
      <Path d="M162 92h32M168 96h21M158 100h18M181 101h14" stroke={art.sun} strokeWidth={1.6} strokeLinecap="round" opacity={0.75} />
      <G transform="translate(131 76)">
        <Path d="M0 14V-6L10 12Z" fill={art.spark} />
        <Path d="M-2 0V13H-9Z" fill={art.spark} opacity={0.8} />
        <Path d="M-10 15H12L8 19H-6Z" fill={art.c5} />
      </G>
      <Land c={art.c3} d="M0 104Q20 98 40 104T80 104T120 104T160 104T200 104T240 104T280 104" />
      <Land c={art.c4} d="M-12 112Q10 105 32 112T76 112T120 112T164 112T208 112T252 112" />
      <Path d="M-12 112Q10 105 32 112T76 112T120 112T164 112T208 112T252 112" fill="none" stroke={art.spark} strokeWidth={1.2} opacity={0.5} />
      <Land c={ground} d="M0 121Q28 114 58 120T126 121T190 119T252 114" />
      <Palm x={229} y={84} s={0.86} flip c={ground} />
      <Palm x={13} y={88} s={0.72} c={ground} />
      <Birds x={104} y={58} c={art.c5} dark={dark} />
    </>
  ),
  ipe: ({ art, ground }) => (
    <>
      <Sun x={150} y={88} r={24} c={art.sun} />
      <Land c={art.c1} d="M0 92Q50 74 104 90T200 88T252 82" />
      <Land c={art.c2} d="M0 100Q44 88 96 100T190 100T252 92" />
      <Ipe x={96} y={92} s={0.42} art={art} ground={ground} />
      <Land c={art.c4} d="M0 110Q60 98 122 110T252 104" />
      <Ipe x={217} y={94} s={0.86} art={art} ground={ground} />
      <Ipe x={22} y={97} s={0.72} art={art} ground={ground} />
      <Land c={ground} d="M0 120Q40 111 92 119T182 119T252 114" />
      <Dots
        c={art.spark}
        at={[
          [62, 82, 1.7],
          [74, 98, 1.4],
          [118, 76, 1.5],
          [168, 92, 1.7],
          [176, 70, 1.3],
          [128, 112, 1.6],
          [56, 113, 1.8],
          [152, 116, 1.5],
          [188, 115, 1.8],
          [84, 117, 1.3],
        ]}
      />
    </>
  ),
  sertao: ({ art, ground, dark }) => (
    <>
      <Sun x={172} y={78} r={29} c={art.sun} />
      <Path d="M0 96V80L10 78 14 71H52L58 82 74 85 82 96ZM196 98 206 84 210 72H252V98Z" fill={art.c1} />
      <Land c={art.c2} d="M0 96Q60 84 122 97T252 92" />
      <Land c={art.c3} d="M0 105Q70 92 140 106T252 101" />
      <Land c={art.c4} d="M0 113Q50 104 110 113T252 109" />
      <Cactus x={222} y={88} s={0.95} c={ground} />
      <Cactus x={196} y={104} s={0.5} c={ground} />
      <Cactus x={28} y={92} s={0.8} c={ground} />
      <Land c={ground} d="M0 121Q42 113 98 120T190 119T252 115" />
      <Birds x={102} y={58} c={art.c5} dark={dark} />
    </>
  ),
  serra: ({ art, ground, dark }) => (
    <>
      <Sun x={160} y={78} r={22} c={art.sun} />
      <Land c={art.c1} d="M0 92 24 74 40 84 70 56 92 78 112 68 146 94 176 72 200 86 228 62 252 80" />
      <Land c={art.c2} d="M0 98 30 86 58 74 88 98 118 86 150 104 190 82 222 98 252 86" />
      <Land c={art.c3} d="M0 104 36 96 70 106 112 98 158 112 204 98 252 108" />
      <Araucaria x={92} y={92} s={0.42} c={art.c4} />
      <Araucaria x={110} y={96} s={0.34} c={art.c4} />
      <Araucaria x={176} y={94} s={0.4} c={art.c4} />
      <Land c={art.c4} d="M0 113Q60 102 124 114T252 109" />
      <Araucaria x={222} y={84} s={1} c={ground} />
      <Araucaria x={196} y={100} s={0.55} c={ground} />
      <Araucaria x={25} y={91} s={0.82} c={ground} />
      <Araucaria x={50} y={104} s={0.45} c={ground} />
      <Land c={ground} d="M0 121Q50 113 108 120T252 116" />
      <Birds x={100} y={60} c={art.c5} dark={dark} />
    </>
  ),
  cidade: ({ art, ground }) => (
    <>
      <Sun x={168} y={82} r={24} c={art.sun} />
      <Towers
        c={art.c1}
        spark={art.spark}
        at={[
          [0, 82, 14],
          [18, 74, 12],
          [46, 84, 16],
          [74, 78, 11],
          [100, 88, 15],
          [128, 80, 10],
          [196, 84, 14],
          [226, 76, 13],
        ]}
      />
      <Towers
        c={art.c2}
        spark={art.spark}
        at={[
          [8, 90, 13],
          [34, 82, 11],
          [60, 93, 16],
          [86, 86, 11],
          [112, 95, 15],
          [184, 92, 12],
          [212, 84, 11],
          [240, 90, 13],
        ]}
      />
      <G stroke={art.c3} fill="none">
        <Path d="M143 116 156 66 169 116M148 96H164" strokeWidth={2.6} />
        <Path
          d={[0, 1, 2, 3, 4].map((i) => `M${154 - i * 1.6} ${72 + i * 6} ${112 + i * 7} 112M${158 + i * 1.6} ${72 + i * 6} ${200 - i * 7} 112`).join('')}
          strokeWidth={0.7}
        />
      </G>
      <Rect x={100} y={111} width={112} height={3} fill={art.c3} />
      <Towers
        c={art.c4}
        spark={art.spark}
        lit
        at={[
          [0, 98, 18],
          [22, 88, 15],
          [41, 102, 20],
          [205, 100, 17],
          [225, 86, 16],
        ]}
      />
      <Land
        c={ground}
        d="M0 121Q8 113 18 119Q26 112 38 119Q52 113 64 120Q90 116 124 120T190 119Q198 112 210 118Q222 111 234 118Q244 113 252 118"
      />
    </>
  ),
  olinda: ({ art, ground }) => (
    <>
      <Sun x={176} y={80} r={23} c={art.sun} />
      <Land c={art.c1} d="M0 96Q40 78 92 74T190 90T252 84" />
      <Land c={art.c2} d="M0 104Q60 88 120 92T252 98" />
      <Path fill={art.spark} d="M86 64H93V80H86ZM105 64H112V80H105ZM92 80V69L99 63L106 69V80Z" />
      <G fill={ground} opacity={0.8}>
        <Path d="M85.5 64 89.5 57 93.5 64ZM104.5 64 108.5 57 112.5 64ZM97 80V75A2 2 0 0 1 101 75V80Z" />
        <Circle cx={99} cy={70} r={1.3} />
      </G>
      <Palm x={136} y={72} s={0.44} c={ground} />
      <House x={-6} w={30} top={88} c={art.c4} two spark={art.spark} ground={ground} />
      <House x={24} w={27} top={97} c={art.c3} spark={art.spark} ground={ground} />
      <House x={51} w={29} top={89} c={art.c5} two spark={art.spark} ground={ground} />
      <House x={80} w={27} top={99} c={art.c1} spark={art.spark} ground={ground} />
      <House x={107} w={29} top={95} c={art.c3} spark={art.spark} ground={ground} />
      <House x={136} w={27} top={99} c={art.c4} spark={art.spark} ground={ground} />
      <House x={163} w={29} top={90} c={art.c5} two spark={art.spark} ground={ground} />
      <House x={192} w={28} top={98} c={art.c3} spark={art.spark} ground={ground} />
      <House x={220} w={33} top={87} c={art.c4} two spark={art.spark} ground={ground} />
      <Land c={ground} d="M0 121Q60 114 126 119T252 115" />
    </>
  ),
};

/**
 * The scenic illustration from Tucano v0.9.0 (`src/renderer/src/components/Landscape.tsx`),
 * drawn in the look's day or night palette and melting into `ground`.
 */
export function Landscape({
  skin,
  dark,
  ground,
  width = '100%',
  height = 136,
  style,
}: {
  skin: Skin;
  dark: boolean;
  ground: Color;
  width?: number | string;
  height?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9]/g, '');
  const art = skinArt(skin, dark);
  if (skin === 'papel' || art == null) return null;
  const Place = PLACES[skin];
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={style}
    >
      <Defs>
        <LinearGradient id={`sky-${id}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={art.sky} />
          <Stop offset="0.72" stopColor={art.glow} />
        </LinearGradient>
      </Defs>
      <Rect width={W} height={H} fill={`url(#sky-${id})`} />
      <Stars c={art.spark} dark={dark} />
      <Place art={art} ground={ground} dark={dark} />
    </Svg>
  );
}
