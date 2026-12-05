// Christmas (shared/holiday.ts): the lights over the conversation and the snow over the whole
// window. The hat and the red are CSS, under :root[data-holiday] (App.tsx sets it).
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { dayKey, holidayOn, isChristmasDay, shouldSnowForCleared, shouldSnowForDay } from '../../../shared/holiday'
import { docsWaitingCount, inboxCount, pendingApprovals, teamMode, useStore } from '../store'
import { SNOW_EVENT } from './ui'

// The date, looked at again every 15 minutes: the season starts and ends, and the first open of
// a new day snows, without restarting the app.
function useToday(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15 * 60 * 1000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function useHoliday(): boolean {
  const decor = useStore((s) => s.settings.holidayDecor)
  return holidayOn(decor, useToday())
}

function useReducedMotion(): boolean {
  const [still, setStill] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const q = matchMedia('(prefers-reduced-motion: reduce)')
    const on = (): void => setStill(q.matches)
    q.addEventListener('change', on)
    return () => q.removeEventListener('change', on)
  }, [])
  return still
}

// This computer only: when it last snowed for a new day, and for having nothing left waiting.
const DAY_KEY = 'tucano:snow-day'
const CLEARED_KEY = 'tucano:snow-cleared'
const read = (k: string): string | null => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const write = (k: string, v: string): void => {
  try {
    localStorage.setItem(k, v)
  } catch {
    // private window or blocked storage: it just snows again next time
  }
}

interface Flake {
  left: number // % of the window's width
  size: number // px
  opacity: number
  seconds: number // to cross the window
  delay: number // s; negative: already on its way
  drift: number // px sideways halfway down
}
// A short snow: falls once, the last flake gone in about 17 seconds.
const BURST: Flake[] = Array.from({ length: 48 }, (_, i) => ({ left: (i * 37.7) % 100, size: 5 + ((i * 7) % 5), opacity: 0.35 + (i % 4) * 0.1, seconds: 7 + ((i * 5) % 5), delay: (i * 0.41) % 5.5, drift: ((i % 5) - 2) * 6 }))
const BURST_MS = 17_500
// Christmas Eve and Day: fewer, fainter, slower, never stopping.
const STEADY: Flake[] = Array.from({ length: 26 }, (_, i) => ({ left: (i * 53.3 + 11) % 100, size: 4 + ((i * 3) % 4), opacity: 0.25 + (i % 3) * 0.1, seconds: 14 + ((i * 7) % 10), delay: -((i * 3.7) % 24), drift: ((i % 5) - 2) * 8 }))

function Flakes({ list, steady }: { list: Flake[]; steady?: boolean }): ReactNode {
  return list.map((f, i) => (
    <span
      key={i}
      className={`snow__flake ${steady ? 'is-steady' : ''}`}
      style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: f.opacity, animationDuration: `${f.seconds}s`, animationDelay: `${f.delay}s`, '--drift': `${f.drift}px` } as CSSProperties}
    >
      <svg viewBox="0 0 24 24">
        <path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7" />
      </svg>
    </span>
  ))
}

// Over the whole window, under nothing a click needs: it never takes the pointer.
export function Snowfall(): ReactNode {
  const today = useToday()
  const on = useHoliday()
  const still = useReducedMotion()
  const ready = useStore((s) => s.ready)
  const waiting = useStore((s) => (teamMode(s) ? inboxCount(s) : pendingApprovals(s).length + docsWaitingCount(s)))
  const [falling, setFalling] = useState(0) // the short snow on screen now (0: none); each one a new count
  const before = useRef<number | null>(null)
  const quiet = !on || still
  const fall = (): void => setFalling((n) => n + 1)

  // The first time the app opens on a day.
  const day = dayKey(today)
  useEffect(() => {
    if (quiet || !ready || !shouldSnowForDay(read(DAY_KEY), today)) return
    write(DAY_KEY, day)
    fall()
  }, [quiet, ready, day])

  // What waits on me just went down to nothing: at most once an hour.
  useEffect(() => {
    const was = before.current
    before.current = ready ? waiting : null
    if (quiet || was === null) return
    const last = Number(read(CLEARED_KEY)) || null
    if (!shouldSnowForCleared(was, waiting, last, Date.now())) return
    write(CLEARED_KEY, String(Date.now()))
    fall()
  }, [waiting, ready, quiet])

  // A click on the toucan's hat (TucaMark).
  useEffect(() => {
    if (quiet) return
    window.addEventListener(SNOW_EVENT, fall)
    return () => window.removeEventListener(SNOW_EVENT, fall)
  }, [quiet])

  // The short snow leaves once its last flake is down.
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (!falling) return
    setShown(falling)
    const t = setTimeout(() => setShown(0), BURST_MS)
    return () => clearTimeout(t)
  }, [falling])

  const steady = isChristmasDay(today)
  if (quiet || (!shown && !steady)) return null
  return (
    <div className="snow" aria-hidden>
      {steady && <Flakes list={STEADY} steady />}
      {shown > 0 && <Flakes key={shown} list={BURST} />}
    </div>
  )
}

// The lights across the top of the page: three bulbs to each dip of the wire, wide enough for a
// big screen, cut on the right where the page ends.
const DIP = 192
const DIPS = 14
const COLORS = ['#e5484d', '#f2b632', '#2f9e5b', '#3b82f6']
const WIRE = `M0 1 ${Array.from({ length: DIPS }, (_, i) => `Q${i * DIP + DIP / 2} 13 ${(i + 1) * DIP} 1`).join(' ')}`
const BULBS = Array.from({ length: DIPS * 3 }, (_, i) => {
  const k = i % 3
  return { x: Math.floor(i / 3) * DIP + (DIP / 4) * (k + 1), y: k === 1 ? 7 : 5.5, color: COLORS[i % COLORS.length]!, beat: i % 3 }
})

export function HolidayLights(): ReactNode {
  if (!useHoliday()) return null
  return (
    <div className="holiday-lights" aria-hidden>
      <svg height="18" viewBox={`0 0 ${DIP * DIPS} 18`} preserveAspectRatio="xMinYMin slice">
        <path className="holiday-lights__wire" d={WIRE} />
        {BULBS.map((b, i) => (
          <g key={i} className={`holiday-lights__bulb is-beat-${b.beat}`}>
            <rect className="holiday-lights__cap" x={b.x - 1.6} y={b.y} width="3.2" height="2.4" />
            <ellipse cx={b.x} cy={b.y + 5.5} rx="2.6" ry="3.6" fill={b.color} />
          </g>
        ))}
      </svg>
    </div>
  )
}
