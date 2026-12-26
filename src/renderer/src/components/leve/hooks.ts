import { useEffect, useMemo, useState, type RefObject } from 'react'
import { useVisibleClock } from '../../visible-clock'
import { windowNow } from '../../../../shared/quota-window'
import type { Approval } from '../../../../shared/types'
import { amAdmin, canDecide, loadExecutions, teamMode, useStore } from '../../store'
import { DAY, dayStart, doneOf, firstLine, needsOf, type AiLimit, type Done, type Need, type ServiceTrouble } from './leve-data'
import { isLeveService, serviceName } from './Services'
import { callsOf, decidedForMe, waitingOn } from './team/home-data'

// The clock, a minute at a time: "há 5 min" and the day line move on their own.
export function useNow(every = 60_000): number {
  return useVisibleClock(true, every)
}

// A menu that is open closes on a click outside `box` and on Escape, as the app's other menus do;
// Escape puts the focus back on what opened it.
export function useDismiss(open: boolean, box: RefObject<HTMLElement | null>, close: () => void, opener?: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      close()
      opener?.current?.focus()
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open, box, close, opener])
}

export function useNeeds(): Need[] {
  const approvals = useStore((s) => s.approvals)
  const messages = useStore((s) => s.messages)
  const memories = useStore((s) => s.memories)
  const inbox = useStore((s) => s.inbox)
  const you = useStore((s) => s.you)
  const team = useStore(teamMode)
  const admin = useStore(amAdmin)
  const skills = useStore((s) => s.skills)
  const conversations = useStore((s) => s.conversations)
  const people = useStore((s) => s.people)
  const now = useNow()
  // Google or Microsoft asking to sign in again: an admin's to fix, and only they can. One that isn't answering
  // isn't the person's to fix (the team tries again by itself), so it doesn't come here.
  const servicesKey = useStore((s) =>
    amAdmin(s) ? JSON.stringify(s.connectors.flatMap((c): ServiceTrouble[] => (c.status === 'needs_auth' && isLeveService(c) ? [{ id: c.id, name: serviceName(c), status: 'needs_auth' }] : []))) : '[]'
  )
  // The AI subscription at its limit (the week's or the five hours'): nobody on the team answers until it starts over.
  const aiKey = useStore((s) => {
    const full = (w: { utilization: number; resetsAt: number } | undefined): w is { utilization: number; resetsAt: number } => !!w && windowNow(w).used >= 0.98
    const out: AiLimit[] = []
    const claude = [s.settings.quota?.sevenDay, s.settings.quota?.fiveHour].filter(full).sort((a, b) => b.resetsAt - a.resetsAt)[0]
    if (claude) out.push({ who: 'Claude', resetsAt: claude.resetsAt })
    const codex = (s.settings.codexQuota?.windows ?? []).filter(full).sort((a, b) => b.resetsAt - a.resetsAt)[0]
    if (codex) out.push({ who: 'ChatGPT', resetsAt: codex.resetsAt })
    return JSON.stringify(out)
  })
  // Keeping a skill is an admin's: a member doesn't get the card. With a team, two more kinds of card: someone
  // called me in a group, and a file waits for my yes.
  return useMemo(
    () =>
      needsOf({
        approvals,
        messages,
        memories,
        you,
        team,
        inbox,
        now,
        skills: admin ? skills : [],
        services: JSON.parse(servicesKey) as ServiceTrouble[],
        ai: JSON.parse(aiKey) as AiLimit[],
        ...(team ? { calls: callsOf({ conversations, messages, people, you }), files: inbox.documents ?? [] } : {})
      }),
    [approvals, messages, memories, you, team, inbox, now, skills, admin, servicesKey, aiKey, conversations, people]
  )
}

// With a team: what I asked for that waits on someone else's ok, and what they already decided today.
export function useWaiting(): { pending: Approval[]; decided: Approval[] } {
  const approvals = useStore((s) => s.approvals)
  const people = useStore((s) => s.people)
  const agents = useStore((s) => s.agents)
  const you = useStore((s) => s.you)
  const team = useStore(teamMode)
  const now = useNow()
  const today = dayStart(now)
  return useMemo(
    () => (team ? { pending: waitingOn(approvals, you, (a) => canDecide({ people, agents, you }, a)), decided: decidedForMe(approvals, you, today) } : { pending: [], decided: [] }),
    [approvals, people, agents, you, team, today]
  )
}

// The newest replies of the run list that these screens count.
const RUNS = 600

// The run list's rows for the last `days`, as work done. A core that answers 50 at a time (up to 0.9.0) is asked a page
// after the other, as far as the same ones.
async function readRuns(days: number): Promise<Done[]> {
  const out: Done[] = []
  let left = RUNS
  let before: { beforeAt?: number; beforeId?: string } = {}
  while (left > 0) {
    const got = await loadExecutions({ days, rows: left, ...before }).catch(() => null)
    if (!got) break
    for (const r of got.rows) if ((r.status === 'done' && !r.noWork) || r.status === 'failed') out.push({ id: r.id, agentId: r.agentId, conversationId: r.conversationId, at: r.at, text: firstLine(r.preview), failed: r.status === 'failed', ...(r.routine ? { routine: true } : {}) })
    left -= got.rows.length
    if (!got.next) break
    before = { beforeAt: got.next.at, beforeId: got.next.id }
  }
  return out
}

// What the team finished since `days` ago. The messages the app holds cover the recent work; an
// admin also gets the older rows from the run list (the same the Execuções screen reads), so the
// month is whole. A reply already among the messages is judged from the message alone.
export function useDone(days: number): { done: Done[]; loading: boolean } {
  const messages = useStore((s) => s.messages)
  const agents = useStore((s) => s.agents)
  const admin = useStore(amAdmin)
  const now = useNow(5 * 60_000)
  const since = now - days * DAY
  const [older, setOlder] = useState<Done[] | null>(null)
  useEffect(() => {
    if (!admin) return setOlder([])
    let on = true
    void readRuns(days).then((rows) => {
      if (on) setOlder(rows)
    })
    return () => {
      on = false
    }
  }, [admin, days])
  const done = useMemo(() => {
    const tuca = new Set(agents.filter((a) => a.kind === 'tuca').map((a) => a.id))
    // A colleague's study (src/core/specialty.ts) is no work done for anyone: its replies, in its thread, stay out.
    const studies = new Set(agents.flatMap((a) => (a.specialty?.threadId ? [a.specialty.threadId] : [])))
    const studied = new Set(studies.size ? Object.values(messages).flatMap((list) => list.filter((m) => m.threadId && studies.has(m.threadId)).map((m) => m.id)) : [])
    const recent = doneOf(messages, agents, since).filter((d) => !studied.has(d.id))
    // A reply the app holds was already judged above (one with no news, or one that only asked for an ok, is
    // left out on purpose): the run list doesn't bring it back.
    const have = new Set(Object.values(messages).flatMap((list) => list.map((m) => m.id)))
    const extra = (older ?? []).filter((d) => !have.has(d.id) && !tuca.has(d.agentId) && d.at >= since && d.text)
    return [...recent, ...extra].sort((a, b) => b.at - a.at)
  }, [messages, agents, older, since])
  return { done, loading: older === null }
}
