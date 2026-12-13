// A bounded delay from the first event. Further completions cannot postpone the alert forever.
export class NotificationBatch {
  private groups = new Map<string, { count: number; deliver: (count: number) => void }>()

  add(key: string, deliver: (count: number) => void): void {
    const group = this.groups.get(key)
    if (group) {
      group.count++
      group.deliver = deliver
      return
    }
    const next = { count: 1, deliver }
    this.groups.set(key, next)
    setTimeout(() => {
      this.groups.delete(key)
      next.deliver(next.count)
    }, 1500)
  }
}
