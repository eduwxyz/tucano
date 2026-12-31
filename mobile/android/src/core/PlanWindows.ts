function object(x: unknown): Record<string, unknown> {
  return x && typeof x === 'object' ? x as Record<string, unknown> : {}
}

export function planWindows(settings: Record<string, unknown>, now: number) {
  const rows: { provider: string; minutes: number; left: number; reset: number }[] = []
  for (const [key, name] of [['quota', 'Claude'], ['codexQuota', 'Codex'], ['opencodeQuota', 'OpenCode']]) {
    const q = object(settings[key])
    const provider = typeof q.plan === 'string' && q.plan ? name + ' · ' + q.plan : name
    function add(minutes: unknown, value: unknown) {
      const { utilization, resetsAt } = object(value)
      if (minutes !== 300 && minutes !== 10080) return
      if (typeof utilization !== 'number' || !Number.isFinite(utilization) ||
          typeof resetsAt !== 'number' || !(resetsAt > now && resetsAt <= 8640000000000000)) return
      rows.push({ provider, minutes, left: Math.round(100 * (1 - Math.min(1, Math.max(0, utilization)))), reset: resetsAt })
    }
    if (key === 'quota') {
      add(300, q.fiveHour)
      add(10080, q.sevenDay)
    } else if (Array.isArray(q.windows)) {
      for (const window of q.windows) add(object(window).minutes, window)
    }
  }
  return rows
}
