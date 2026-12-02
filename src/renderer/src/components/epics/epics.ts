// What the board's goals and epics screens read off the store: which goal is in focus, an epic's tasks,
// who is blocked, where a task stands among the agents' cards. Renderer-only; the arithmetic is in
// shared/goals.ts. Nothing here draws.
import { L, locale } from '../../../../shared/lang'
import { progressOf, type Epic, type Goal, type GoalsState, type Reading } from '../../../../shared/goals'
import type { Task } from '../../../../shared/types'
import type { BoardCard } from '../../board'
import { loadGoals, loadTasks, toast } from '../../store'

// "3 mar", "12 nov": the day, short, in the language of the app.
export const dayLabel = (at: number): string => new Date(at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }).replace(/\./g, '')

export const fmt = (n: number): string => n.toLocaleString(locale(), { maximumFractionDigits: 1 })
export const withUnit = (n: number, unit?: string): string => (unit ? `${fmt(n)} ${unit}` : fmt(n))

const byOrder = <T extends { position: number; createdAt: number }>(a: T, b: T): number => a.position - b.position || a.createdAt - b.createdAt

// The goals on screen, the one in focus first (archived ones are out of the way).
export const goalsShown = (s: GoalsState): Goal[] => s.goals.filter((g) => g.state !== 'archived').sort(byOrder)
export const epicsOf = (s: GoalsState, goalId: string): Epic[] => s.epics.filter((e) => e.goalId === goalId).sort(byOrder)
export const readingsOf = (s: GoalsState, goalId: string): Reading[] => s.readings.filter((r) => r.goalId === goalId).sort((a, b) => a.at - b.at)
export const notesOf = (s: GoalsState, epicId: string): GoalsState['notes'] => s.notes.filter((n) => n.epicId === epicId).sort((a, b) => b.at - a.at)

// The task that has to be accepted before this one can start, when it still isn't.
export function blockerOf(t: Task, tasks: Task[]): Task | undefined {
  if (!t.blockedBy) return undefined
  const b = tasks.find((x) => x.id === t.blockedBy)
  return b && b.state !== 'done' ? b : undefined
}

// A delivery waits for the person's ok.
export const waitsForMe = (t: Task): boolean => t.state === 'review' && t.reviewStage === 'person'
export const waitingTasks = (tasks: Task[]): Task[] => tasks.filter(waitsForMe).sort((a, b) => (a.delivery?.at ?? 0) - (b.delivery?.at ?? 0))
export const doneTime = (t: Task): number => t.acceptedAt ?? t.doneAt ?? 0

// Where the tasks of an epic that an agent works on stand among the agents' own cards. While the task is
// being worked on and its card is up (Fazendo, Precisa de você, or stuck), only the card shows, so the work
// isn't drawn twice. Any other time the task stands for it (in review, accepted, or the card came to rest
// without a delivery) and the card is left out; a card that waits on the person is never hidden.
export interface EpicBoard {
  live: Set<string> // tasks whose agent card is on the board
  hidden: Set<string> // agent cards the task stands for
}
export function epicBoard(tasks: Task[], cards: ReadonlyMap<string, BoardCard>): EpicBoard {
  const live = new Set<string>()
  const hidden = new Set<string>()
  for (const t of tasks) {
    if (!t.workMessageId) continue
    const id = `m:${t.workMessageId}`
    const card = cards.get(id)
    if (!card) continue
    // Once the task is in review or accepted, its agent's card is only a duplicate, unless that card asks the
    // person for an approval or a question: then it stays, so nothing waiting on them is hidden.
    const settled = t.state === 'review' || t.state === 'done'
    const waitsOnMe = card.column === 'you' && (card.state === 'approval' || card.state === 'question')
    if (t.state === 'doing' && card.column !== 'done') live.add(t.id)
    else if (card.column !== 'you' || (settled && !waitsOnMe)) hidden.add(id)
  }
  return { live, hidden }
}

// The work was handed to the agent a moment ago and its card isn't there yet, or its message isn't in this
// window yet (then a missing card says nothing about the task, so it waits longer before saying "unfinished").
export const justStarted = (t: Task, now: number, loaded: boolean): boolean => t.startedAt !== undefined && now - t.startedAt < (loaded ? 120_000 : 600_000)

// How far a goal is, for the chip and the ring: a fraction and a few words.
export function standing(goal: Goal, tasks: Task[], readings: Reading[]): { fraction: number; words: string } {
  if (goal.measure.how === 'work') {
    const p = progressOf(tasks)
    return { fraction: p.total ? p.accepted / p.total : 0, words: p.total ? L(`${p.accepted} de ${p.total}`, `${p.accepted} of ${p.total}`) : L('sem tarefas', 'no tasks') }
  }
  const last = readings.at(-1)
  if (goal.measure.how === 'check') {
    const holds = last?.value === 1
    return { fraction: holds ? 1 : 0, words: !last ? L('sem conferência', 'not checked') : holds ? L('vale', 'holds') : L('ainda não', 'not yet') }
  }
  const { target, start } = goal.measure
  if (!last || target === undefined) return { fraction: 0, words: L('sem medição', 'no reading') }
  const from = start ?? readings[0]!.value
  const fraction = target === from ? 1 : Math.max(0, Math.min(1, (last.value - from) / (target - from)))
  return { fraction, words: L(`${fmt(last.value)} de ${fmt(target)}`, `${fmt(last.value)} of ${fmt(target)}`) }
}

// A call that changes goals or deliveries: says why in plain words when it fails, and reads everything again when it works.
export async function act<T>(job: () => Promise<T>, failed: string): Promise<{ value: T } | undefined> {
  try {
    const value = await job()
    void loadGoals()
    void loadTasks()
    return { value }
  } catch (e) {
    // Same rule as the board's calls: the message reaches the person, without the IPC wrapper around it.
    toast(e instanceof Error && e.message ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : failed)
    return undefined
  }
}
