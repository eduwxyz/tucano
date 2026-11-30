// What the window opens with carries each finished reply's steps in brief: what each one did, how it
// went and how long it took, which is all the conversation and the board count, label and draw until
// someone opens the steps. What a step sent and got back (its input, output, detail, note, error) is most
// of a reply's weight, so it stays behind and `runSteps` brings it when the steps are opened.
// A reply still working goes whole: its live line reads the step it is on.
import type { Message, Step } from './types'

// A step in brief has no id either: nothing draws a row of it before its details arrive. A tool call
// keeps its service's name, the head of its detail ("Gmail · search_messages"): whose account it was says it.
const brief = (s: Step): Step =>
  ({
    label: s.label,
    status: s.status,
    ...(s.ms !== undefined ? { ms: s.ms } : {}),
    ...(s.kind ? { kind: s.kind } : {}),
    ...(s.tool ? { tool: s.tool } : {}),
    ...(s.tool && s.detail ? { detail: s.detail.split(' · ')[0] } : {}),
    ...(s.account ? { account: s.account } : {})
  }) as Step

export const briefSteps = (m: Message): Message => {
  const run = m.run
  if (!run || run.status === 'working' || run.brief || !run.steps.length) return m
  return { ...m, run: { ...run, brief: true, steps: run.steps.map(brief) } }
}

