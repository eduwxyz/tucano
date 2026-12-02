// "Quanto falta": the approved preview's chart as a component. A 2px line with ringed points, the dotted
// projection to where this pace lands, a recessive grid, text in the text tokens. The same drawing reads
// both ways: work left going down to zero, and a number climbing (or falling) to its goal line, with a
// numbered mark on the day each epic was done.
import { useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { dayLabel, fmt } from './epics'
import type { ChartModel, Outlook } from './outlook'

const W = 620
const H = 196
const PAD = { l: 26, r: 20, t: 20 }
const DAY = 86_400_000
const MAX_RINGS = 31 // past this the points would only be a smear: the line carries it

interface Tip {
  x: number
  y: number
  what: string
  small: string
}

// The value of the line at a moment, for where a mark's tick starts.
function valueAt(m: ChartModel, at: number): number {
  const p = m.points
  if (at <= p[0]!.at) return p[0]!.value
  for (let i = 1; i < p.length; i++) {
    if (at <= p[i]!.at) {
      const a = p[i - 1]!
      const b = p[i]!
      return a.value + ((b.value - a.value) * (at - a.at)) / (b.at - a.at || 1)
    }
  }
  return p[p.length - 1]!.value
}

export function Burn({ model }: { model: ChartModel }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<Tip | null>(null)
  const climb = model.kind === 'climb'
  const pts = model.points
  const first = pts[0]!
  const last = pts[pts.length - 1]!
  const goalValue = model.target ?? 0 // where the projection ends
  const bottom = H - (model.marks.length ? 50 : 26)

  // The vertical range: from zero to the most left, or around every value and the target.
  const values = [...pts.map((p) => p.value), ...(model.projection ? [goalValue] : []), ...(model.target !== undefined ? [model.target] : [])]
  let lo = 0
  let hi = Math.max(...values) + 1
  if (climb) {
    const a = Math.min(...values)
    const b = Math.max(...values)
    const pad = (b - a) * 0.14 || 1
    lo = a - pad
    hi = b + pad
  }
  const t0 = first.at
  const t1 = Math.max(last.at, model.projection?.at ?? 0, t0 + DAY)
  const x = (at: number): number => PAD.l + (Math.max(t0, Math.min(t1, at)) - t0) / (t1 - t0) * (W - PAD.l - PAD.r)
  const y = (v: number): number => PAD.t + (1 - (v - lo) / (hi - lo)) * (bottom - PAD.t)
  const line = pts.map((p) => `${x(p.at).toFixed(1)},${y(p.value).toFixed(1)}`)
  const nowX = x(last.at)
  const nowY = y(last.value)
  const endX = model.projection ? x(model.projection.at) : undefined
  const mid = climb ? (lo + hi) / 2 : Math.round(hi / 2)
  const nearTarget = (v: number): boolean => model.target !== undefined && Math.abs(y(v) - y(model.target)) < 14
  const labelLeft = nowX > W - PAD.r - 90 // no room to the right of the last point: say it to its left
  const falling = last.value < first.value
  // Axis numbers at most one decimal, so a midpoint like 3.2857 reads as 3.3.
  const axis = (v: number): string => fmt(Math.round(v * 10) / 10)

  const show = (e: ReactMouseEvent, what: string, small: string): void => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect()
    const o = box.current?.getBoundingClientRect()
    if (!o) return
    setTip({ x: r.left + r.width / 2 - o.left, y: r.top + r.height / 2 - o.top, what, small })
  }
  const hit = (key: string, cx: number, cy: number, r: number, what: string, small: string): ReactNode => (
    <circle key={key} className="hit" cx={cx} cy={cy} r={r} onMouseEnter={(e) => show(e, what, small)} onMouseLeave={() => setTip(null)} />
  )

  // Marks that land on nearly the same day stack upward, so each stays readable.
  const marks = model.marks.map((m, i) => ({ ...m, row: Math.min(1, model.marks.slice(0, i).filter((o) => Math.abs(x(o.at) - x(m.at)) < 18).length) }))
  const markY = (row: number): number => bottom + 17 + row * 20

  return (
    <div className="burn" ref={box}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={model.summary}>
        {(climb ? [mid] : [hi, mid]).filter((v, i, all) => all.indexOf(v) === i && v > lo && !nearTarget(v)).map((v) => (
          <g key={`g${v}`}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text x={PAD.l - 8} y={y(v) + 4} textAnchor="end">{axis(v)}</text>
          </g>
        ))}
        <line className="base" x1={PAD.l} x2={W - PAD.r} y1={y(lo)} y2={y(lo)} />
        <text x={PAD.l - 8} y={y(lo) + 4} textAnchor="end">{axis(lo)}</text>
        {model.target !== undefined && (
          <g>
            <line className="goal-line" x1={PAD.l} x2={W - PAD.r} y1={y(model.target)} y2={y(model.target)} />
            <text x={PAD.l - 8} y={y(model.target) + 4} textAnchor="end">{axis(model.target)}</text>
            <text className="mid" x={PAD.l + 4} y={y(model.target) - 7}>{L('meta', 'target')}</text>
          </g>
        )}
        <path className="area" d={`M${line.join(' L')} L${nowX},${y(lo)} L${x(first.at)},${y(lo)} Z`} />
        {marks.map((m) => <line key={`k${m.n}`} className="mk-tick" x1={x(m.at)} x2={x(m.at)} y1={y(valueAt(model, m.at)) + 7} y2={markY(m.row) - 9} />)}
        <line className="tick" x1={nowX} x2={nowX} y1={nowY + 8} y2={y(lo)} />
        {model.projection && <path className="proj" d={`M${nowX},${nowY} L${endX},${y(goalValue)}`} />}
        <path className="left" d={`M${line.join(' L')}`} />
        {pts.length <= MAX_RINGS && pts.slice(0, -1).map((p, i) => <circle key={i} className="pt" cx={x(p.at)} cy={y(p.value)} r={4} />)}
        {model.projection && !model.projection.far && <circle className="end" cx={endX} cy={y(goalValue)} r={4.5} />}
        <circle className="now" cx={nowX} cy={nowY} r={5.5} />
        {/* Above a falling line, below a climbing one: the label stays off the dotted projection. */}
        <text className="ink" x={labelLeft ? nowX - 11 : nowX + 11} y={falling ? nowY - 8 : nowY + 16} textAnchor={labelLeft ? 'end' : 'start'}>{model.nowLabel}</text>
        {marks.map((m) => (
          <g key={`m${m.n}`}>
            <circle className="mk" cx={x(m.at)} cy={markY(m.row)} r={8.5} />
            <text className="mkn" x={x(m.at)} y={markY(m.row) + 3.5} textAnchor="middle">{m.n}</text>
          </g>
        ))}
        {nowX - x(first.at) > 90 && <text x={x(first.at)} y={H - 6} textAnchor="start">{dayLabel(first.at)}</text>}
        {(endX === undefined || endX - nowX > 60) && <text className="mid" x={nowX} y={H - 6} textAnchor={endX === undefined ? 'end' : 'middle'}>{L('hoje', 'today')}</text>}
        {model.projection && !model.projection.far && <text className="mid" x={endX} y={H - 6} textAnchor="end">{dayLabel(model.projection.at)}</text>}
        {pts.map((p, i) => hit(`h${i}`, x(p.at), y(p.value), pts.length > MAX_RINGS ? 8 : 16, p.what, p.more ?? ''))}
        {model.projection && !model.projection.far && hit('hp', endX!, y(goalValue), 16, model.projection.what, `${dayLabel(model.projection.at)} · ${model.projection.more}`)}
        {marks.map((m) => hit(`hm${m.n}`, x(m.at), markY(m.row), 13, L(`Épico ${m.n} concluído`, `Epic ${m.n} done`), `${dayLabel(m.at)} · ${m.title}`))}
      </svg>
      {tip && (
        <div className="burn-tip" style={{ left: tip.x, top: tip.y }} role="status">
          {tip.what}
          {tip.small && <small>{tip.small}</small>}
        </div>
      )}
    </div>
  )
}

// The card under the goal: the sentence first, then what it rests on, then the drawing.
export function BurnCard({ outlook, foot }: { outlook: Outlook; foot?: string }): ReactNode {
  return (
    <section className="ep-card w2" aria-label={L('Quanto falta', 'How much is left')}>
      <div className="ep-eyebrow">{L('Quanto falta', 'How much is left')}</div>
      <h2>{outlook.headline}</h2>
      <div className="ep-sub">{[outlook.sub, foot].filter(Boolean).join(' ')}</div>
      {outlook.chart ? (
        <Burn model={outlook.chart} />
      ) : (
        <div className="ep-nochart">
          <svg width="120" height="34" viewBox="0 0 120 34" aria-hidden="true"><path d="M4 28 L116 8" fill="none" stroke="var(--bd-line2)" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" /><circle cx="4" cy="28" r="4" fill="var(--panel)" stroke="var(--bd-line2)" strokeWidth="2" /></svg>
          <span>{L('O desenho aparece aqui quando houver o que mostrar.', 'The drawing shows up here once there is something to show.')}</span>
        </div>
      )}
    </section>
  )
}
