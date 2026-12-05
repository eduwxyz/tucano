// What the window opens with carries each finished reply's steps in brief. What a step got back
// (output), why it failed (error), what the agent said while it worked (note) and the keys it used stay
// behind, and what it sent (input) and its detail are cut short. Those are most of a reply's weight, and
// `runSteps` brings them back when the steps are opened. Everything the closed line reads stays: the
// summary ("14 comandos gh · 5 consultas no Supabase", src/shared/step-view.ts), the count, the time,
// the failures, the approvals. So do the board's counts and the Leve's accounts.
// A reply still working goes whole: its live line reads the step it is on.
import type { Message, Step } from './types'

// Long enough for a command's program and a connector's name, which come first ("gh pr view …",
// "Supabase · list_tables"), and far shorter than a whole SQL query or a page of output.
export const BRIEF_CUT = 240
const cut = (text: string | undefined): string | undefined => (text && text.length > BRIEF_CUT ? text.slice(0, BRIEF_CUT) : text)

const brief = (s: Step): Step => {
  const { output: _output, error: _error, note: _note, keys: _keys, input, detail, ...kept } = s
  const short = { input: cut(input), detail: cut(detail) }
  return { ...kept, ...(short.input !== undefined ? { input: short.input } : {}), ...(short.detail !== undefined ? { detail: short.detail } : {}) }
}

export const briefSteps = (m: Message): Message => {
  const run = m.run
  if (!run || run.status === 'working' || run.brief || !run.steps.length) return m
  return { ...m, run: { ...run, brief: true, steps: run.steps.map(brief) } }
}
