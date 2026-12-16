import type { Rectangle } from 'electron'

// Electron reports both bounds and work areas in device-independent pixels.
export function placement(saved: Partial<Rectangle>, areas: Rectangle[]): Rectangle | undefined {
  if (!areas.length || !saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isSafeInteger)) return
  const { x, y, width, height } = saved as Rectangle
  if (width < 900 || height < 600) return
  const overlap = (r: Rectangle): number =>
    Math.max(0, Math.min(x + width, r.x + r.width) - Math.max(x, r.x)) *
    Math.max(0, Math.min(y + height, r.y + r.height) - Math.max(y, r.y))
  const area = areas.reduce((a, b) => overlap(b) > overlap(a) ? b : a)
  const w = Math.min(width, area.width)
  const h = Math.min(height, area.height)
  return {
    width: w, height: h,
    x: Math.max(area.x, Math.min(x, area.x + area.width - w)),
    y: Math.max(area.y, Math.min(y, area.y + area.height - h))
  }
}
