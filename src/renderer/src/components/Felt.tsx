// A character in plush (felt.ts): a body of dyed fur and, on top, two eyes. It moves by CSS
// alone: working it reads, waiting on the person it calls, done it hops, and at rest it does something
// small now and then, notices the pointer and jumps at a click.
import type { AvatarDefinition } from 'open-bot-avatar'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AgentHat } from './AgentHat'
import { eyesOf, felt, FELT_SCALE, feltNow, MOMENTS, REACTIONS, type Moment } from '../felt'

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

// Any of them but the last one played, unless it is the only one.
function another(list: readonly Moment[], last: Moment | undefined): Moment {
  const rest = list.length > 1 ? list.filter((m) => m !== last) : list
  return rest[Math.floor(Math.random() * rest.length)]!
}

// Under the pointer and at a click: on the face, or on the button it is in (a row of the sidebar).
function useTouch(host: { current: HTMLElement | null }, on: boolean, react: () => void): boolean {
  const [noticed, setNoticed] = useState(false)
  useEffect(() => {
    const el = on ? (host.current?.closest<HTMLElement>('button, a') ?? host.current) : null
    if (!el) return
    const enter = (e: PointerEvent): void => setNoticed(e.pointerType !== 'touch')
    const leave = (): void => setNoticed(false)
    el.addEventListener('pointerenter', enter)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('click', react)
    return () => {
      el.removeEventListener('pointerenter', enter)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('click', react)
      setNoticed(false)
    }
  }, [on])
  return noticed
}

// A new color or character on the same agent. Dragging over the colors counts once, when it stops.
function useNewLook(name: string, look: string, celebrate: () => void): void {
  const before = useRef({ name, look })
  useEffect(() => {
    const changed = before.current.name === name && before.current.look !== look
    before.current = { name, look }
    if (!changed) return
    const t = setTimeout(celebrate, 200)
    return () => clearTimeout(t)
  }, [name, look])
}

export function FeltAvatar({ name, definition, color, size, busy, happy, asks, still }: { name: string; definition: AvatarDefinition; color: string; size: number; busy?: boolean; happy?: boolean; asks?: boolean; still?: boolean }): ReactNode {
  const host = useRef<HTMLSpanElement>(null)
  const body = useBody(definition.id, color, size)
  const state = busy ? 'working' : happy ? 'cheering' : asks ? 'asking' : 'idle'
  const rests = state === 'idle' && !still
  // A still one keeps to itself; a big one, still or not, answers the person.
  const answers = state === 'idle' && (!still || size >= 40)
  const [moment, setMoment] = useState<Moment>()
  const current = useRef(moment)
  current.current = moment
  const last = useRef<Moment>(undefined)
  const play = (list: readonly Moment[]): void => setMoment({ ...(last.current = another(list, last.current)) })
  useEffect(() => {
    if (!rests) return
    // Never over an answer to the person.
    return awaitMoment(host.current!, () => !current.current && play(MOMENTS))
  }, [rests])
  const noticed = useTouch(host, answers, () => play(REACTIONS))
  useNewLook(name, `${definition.id} ${color}`, () => answers && play([REACTIONS[0]!]))
  useEffect(() => {
    if (!moment) return
    // The same move again starts over (a second click in the middle of a jump).
    for (const a of host.current?.firstElementChild?.getAnimations?.() ?? []) a.currentTime = 0
    const t = setTimeout(() => setMoment(undefined), moment.ms)
    return () => clearTimeout(t)
  }, [moment])
  const playing = answers || rests ? moment : undefined
  useGaze(host, size >= 64 && !still && !busy)
  const eyes = eyesOf(definition.eyes, state === 'cheering' ? 'excited' : state === 'asking' ? 'wide' : (playing?.look ?? (noticed ? 'noticing' : 'calm')), size)
  return (
    <span
      ref={host}
      className={`felt is-${state} ${playing ? `is-${playing.move}` : ''} ${noticed ? 'is-noticing' : ''} ${still && state === 'idle' ? 'is-still' : ''} ${size < 40 ? 'is-small' : ''}`}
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
