import { useCallback, useSyncExternalStore } from 'react'

// One timer per cadence, no matter how many running agents are on screen.
function makeClock(ms: number) {
  let now = Date.now()
  let timer: ReturnType<typeof setInterval> | undefined
  const listeners = new Set<() => void>()
  const tick = (): void => {
    now = Date.now()
    listeners.forEach((l) => l())
  }
  const sync = (): void => {
    clearInterval(timer)
    if (!document.hidden && listeners.size) {
      tick()
      timer = setInterval(tick, ms)
    }
  }
  return {
    read: () => now,
    subscribe(l: () => void) {
      listeners.add(l)
      if (listeners.size === 1) {
        document.addEventListener('visibilitychange', sync)
        sync()
      }
      return () => {
        listeners.delete(l)
        if (!listeners.size) {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', sync)
        }
      }
    },
  }
}

const clocks = new Map<number, ReturnType<typeof makeClock>>()
export function useVisibleClock(on: boolean, ms = 1000): number {
  let clock = clocks.get(ms)
  if (!clock) clocks.set(ms, (clock = makeClock(ms)))
  const subscribe = useCallback((l: () => void) => (on ? clock.subscribe(l) : () => {}), [on, clock])
  return useSyncExternalStore(subscribe, clock.read, clock.read)
}
