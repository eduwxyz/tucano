import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

// Keep the inexpensive progressive opening. Once the user has read several pages, replace
// distant rows with their measured space. Keys survive prepends and reordering of finished runs.
const SIZE = 48
const BUFFER = 12
const ESTIMATE = 112

export function rowRange(count: number, start: number, center: number) {
  if (count - start <= 64) return { from: start, to: count }
  const from = Math.max(start, Math.min(count - SIZE, center < 0 ? count : center - SIZE / 2))
  return { from, to: from + SIZE }
}

export function useVirtualRows(
  ref: RefObject<HTMLDivElement | null>,
  keys: string[],
  start: number,
  focus: string | undefined,
  token: number | undefined,
  saved: string | undefined,
  follow: RefObject<boolean>,
) {
  const heights = useRef(new Map<string, number>())
  const pin = useRef<{ id: string; top: number } | null>(null)
  const [place, move] = useState({ focus, token, id: focus ?? saved })
  const jump = focus && (focus !== place.focus || token !== place.token)
  const id = jump ? focus : place.id
  const center = id ? keys.indexOf(id) : -1
  const { from, to } = rowRange(keys.length, start, center)
  const first = keys[from]
  const last = keys[to - 1]
  const space = (a: number, b: number): number => {
    let n = 0
    for (let i = a; i < b; i++) n += heights.current.get(keys[i]!) ?? ESTIMATE
    return n
  }
  const top = space(start, from)
  const bottom = space(to, keys.length)
  useLayoutEffect(() => {
    if (jump || focus !== place.focus) move({ focus, token, id })
  }, [jump, id, focus, token, place.focus])
  useLayoutEffect(() => {
    const el = ref.current
    const was = pin.current
    pin.current = null
    if (!el || !was || follow.current) return
    const row = el.querySelector<HTMLElement>(`:scope > [data-id="${CSS.escape(was.id)}"]`)
    if (row) el.scrollTop += row.getBoundingClientRect().top - was.top
  }, [first, last, ref, follow])

  const track = (el: HTMLDivElement): void => {
    if (keys.length - start < 32) return
    if (follow.current) {
      if (place.id) move({ focus, token, id: undefined })
      return
    }
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight
    if (el.scrollTop > top + 1100 && (remaining > bottom + 1100 || !bottom)) return
    const rows = Array.from(el.querySelectorAll<HTMLElement>(':scope > [data-id]'))
    const boundary = el.getBoundingClientRect().top
    const boxes = rows.map((r) => r.getBoundingClientRect())
    const index = boxes.findIndex((box) => box.bottom >= boundary)
    // Dragging the scrollbar thumb can cross the entire overscan region in a single frame.
    if (index < 0 || (index === 0 && boxes[0]!.top > boundary + el.clientHeight)) {
      const next =
        index < 0
          ? Math.min(keys.length - 1, to + Math.floor((bottom - remaining) / ESTIMATE))
          : Math.max(start, from - Math.ceil((top - el.scrollTop) / ESTIMATE))
      if (keys[next] !== place.id) move({ focus, token, id: keys[next] })
      return
    }
    const row = rows[index]!
    const key = row.dataset.id!
    const at = keys.indexOf(key)
    if (at < 0 || (at - from >= BUFFER && to - at >= BUFFER) || (from === start && at - from < BUFFER && place.id && center - start < BUFFER)) return
    const target = rowRange(keys.length, start, at)
    if (target.from === from && target.to === to && key === place.id) return
    // Include sibling thread previews and margins in the row they belong to.
    rows.forEach((r, i) => {
      const box = boxes[i]!
      const height = (boxes[i + 1]?.top ?? box.bottom) - box.top
      if (height > 0) heights.current.set(r.dataset.id!, height)
    })
    if (target.from !== from) pin.current = { id: key, top: boxes[index]!.top }
    move({ focus, token, id: key })
  }
  return { from, to, top, bottom, track }
}
