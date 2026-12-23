// A character in felt (felt.ts): a body of dyed fur and, on top, two patches for eyes. It moves by CSS
// alone: working it reads, waiting on the person it calls, done it hops, and at rest it does something
// small now and then.
import type { AvatarDefinition } from 'open-bot-avatar'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AgentHat } from './AgentHat'
import { eyesOf, felt, FELT_SCALE, feltNow, MOMENTS } from '../felt'

const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// Every few seconds one face on the screen, and only one, has a moment: a team that all moved at once
// would pull the eye from the work.
const MOMENT_EVERY = 6000
const resting = new Map<HTMLElement, () => void>()
let clock: ReturnType<typeof setInterval> | undefined
const onScreen = (el: HTMLElement): boolean => {
  const box = el.getBoundingClientRect()
  return box.width > 0 && box.bottom > 0 && box.top < window.innerHeight
}
function awaitMoment(host: HTMLElement, play: () => void): () => void {
  resting.set(host, play)
  clock ??= setInterval(() => {
    if (document.hidden || reducedMotion()) return
    const seen = [...resting].filter(([el]) => onScreen(el))
    seen[Math.floor(Math.random() * seen.length)]?.[1]()
  }, MOMENT_EVERY)
  return () => {
    resting.delete(host)
    if (resting.size) return
    clearInterval(clock)
    clock = undefined
  }
}

function useBody(id: string, color: string, size: number): string | undefined {
  const [, redraw] = useState(0)
  const ready = feltNow(id, color, size)
  useEffect(() => {
    if (ready) return
    let live = true
    // Without the picture the plain outline stays, in the same color.
    felt(id, color, size).then(() => live && redraw((n) => n + 1), () => {})
    return () => void (live = false)
  }, [id, color, size, ready])
  return ready
}

// The big ones look at the pointer.
function useGaze(host: { current: HTMLElement | null }, on: boolean): void {
  useEffect(() => {
    const el = host.current
    if (!on || !el || reducedMotion()) return
    const look = (e: PointerEvent): void => {
      const box = el.getBoundingClientRect()
      const x = e.clientX - box.left - box.width / 2
      const y = e.clientY - box.top - box.height / 2
      const far = Math.hypot(x, y) || 1
      const reach = Math.min(1, far / 160) * 3.5
      el.style.setProperty('--gaze-x', `${((x / far) * reach).toFixed(2)}%`)
      el.style.setProperty('--gaze-y', `${((y / far) * reach).toFixed(2)}%`)
    }
    window.addEventListener('pointermove', look, { passive: true })
    return () => window.removeEventListener('pointermove', look)
  }, [on])
}

export function FeltAvatar({ definition, color, size, busy, happy, asks, still }: { definition: AvatarDefinition; color: string; size: number; busy?: boolean; happy?: boolean; asks?: boolean; still?: boolean }): ReactNode {
  const host = useRef<HTMLSpanElement>(null)
  const body = useBody(definition.id, color, size)
  const state = busy ? 'working' : happy ? 'cheering' : asks ? 'asking' : 'idle'
  const rests = state === 'idle' && !still
  const [moment, setMoment] = useState<number>()
  const last = useRef(-1)
  useEffect(() => {
    if (!rests) return
    // Never the same one twice in a row: its animation would not start again.
    return awaitMoment(host.current!, () => setMoment((last.current = (last.current + 1 + Math.floor(Math.random() * (MOMENTS.length - 1))) % MOMENTS.length)))
  }, [rests])
  useEffect(() => {
    if (moment === undefined) return
    const t = setTimeout(() => setMoment(undefined), MOMENTS[moment]!.ms)
    return () => clearTimeout(t)
  }, [moment])
  const playing = rests && moment !== undefined ? MOMENTS[moment] : undefined
  useGaze(host, size >= 64 && !still && !busy)
  const eyes = eyesOf(definition.eyes, state === 'cheering' ? 'excited' : state === 'asking' ? 'wide' : (playing?.look ?? 'calm'), size)
  return (
    <span
      ref={host}
      className={`felt is-${state} ${playing ? `is-${playing.move}` : ''} ${still && state === 'idle' ? 'is-still' : ''} ${size < 40 ? 'is-small' : ''}`}
      style={{ fontSize: size }}
      aria-hidden
    >
      <span className="felt__body">
        {body ? (
          <img src={body} alt="" draggable={false} />
        ) : (
          <svg viewBox="0 0 100 100">
            <path d={definition.body.path} fill={color} transform={`translate(50 50) scale(${FELT_SCALE}) translate(-50 -50)`} />
          </svg>
        )}
        <span className="felt__eyes">
          {eyes.map((e, i) => (
            <i key={i} style={{ left: `${e.x}%`, top: `${e.y}%`, width: `${e.w}%`, height: `${e.h}%`, rotate: `${e.tilt}deg` } as CSSProperties} />
          ))}
        </span>
        <AgentHat id={definition.id} scale={FELT_SCALE} />
      </span>
    </span>
  )
}
