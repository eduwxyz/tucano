// An ordinary draft: keep old servers compatible and never repeat a live mention.
export function reaction(emoji: string, message: string): string {
  const points = Array.from(message.trim().replace(/\s+/gu, ' ').replace(/@/g, '＠'))
  return emoji + ' «' + points.slice(0, 90).join('') + (points.length > 90 ? '…' : '') + '»'
}
