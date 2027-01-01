// What a cut reply has to go on with, and when it has nothing. The core acts on this and the window
// draws the button from it: one reading, so the button the person sees is the one the core will take.
import type { Run, RunStatus, Step } from './types'

// A call the person approved, which the app makes after the reply that asked for it is over (Runner.finishApproval).
export const carriesOut = (run: Pick<Run, 'steps'> | undefined): boolean => !!run?.steps?.some((s) => !!s.approvalId && s.status === 'running')

// It ended, but left something running that it waits for (src/core/background.ts), or what it asked for was approved
// and is running now: its work isn't done.
export const stillWaits = (run: Pick<Run, 'background' | 'steps'> | undefined): boolean => !!run?.background?.some((b) => b.state === 'running') || carriesOut(run)

// A step that only says the model is working is not work the reply got done: it is the same step
// every reply has before anything came back. Legacy labels cover runs saved before `work` existed.
export const WORKLESS_LABELS = ['Pensou', 'Pensando', 'Pausou', 'Thought', 'Thinking', 'Paused']

export const isWorkless = (s: Pick<Step, 'label' | 'work'>): boolean =>
  s.work === 'think' || WORKLESS_LABELS.includes(s.label)

// A reply the app cut, rather than one that ran to its own end.
export const CUT: RunStatus[] = ['stopped', 'interrupted', 'failed']

// At least one step came back: something was read, written, edited or run, or a call failed.
export const workedOn = (run: Run): boolean =>
  (run.steps ?? []).some((s) => s.status !== 'running' && !isWorkless(s))

// A reply paused at its budget always goes on; a cut one only when there is something to go on with.
export const canContinue = (run: Run): boolean =>
  run.status === 'paused' || (CUT.includes(run.status) && workedOn(run))
