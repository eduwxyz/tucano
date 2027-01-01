// The stage of the work each step is in, said with the step itself (`_stage`, on every tool that does work). Told apart,
// in a call of its own, an agent forgot it once it was busy, and the person followed a card that had stopped. Here it
// can't be left behind: no step goes without its stage, and when each one began and ended is read off the steps
// (src/shared/work-view.ts). Only the words are the agent's.
import { AsyncLocalStorage } from 'node:async_hooks'
import { L } from '../shared/lang'
import type { Step } from '../shared/types'
import type { ToolDef } from './gateway'
import { maskSecrets } from './step-text'

export const STAGE_PARAM = '_stage'
const STAGE_MAX = 60

// A model that leaves it out is told so and nothing runs, but not on a short reply, which shows no stages, nor more than
// twice: past that the work goes on without it, under the stage it was in.
export const STAGE_GRACE = { calls: 4, ms: 30_000, refusals: 2 }

export const withStage = (t: ToolDef): ToolDef => ({
  ...t,
  inputSchema: { ...t.inputSchema, properties: { [STAGE_PARAM]: { type: 'string', description: L('core.stepStage.param') }, ...(t.inputSchema.properties ?? {}) }, required: [STAGE_PARAM, ...(t.inputSchema.required ?? [])] }
})

export function takeStage(args: Record<string, unknown>): { stage?: string; args: Record<string, unknown> } {
  if (!(STAGE_PARAM in args)) return { args }
  const { [STAGE_PARAM]: raw, ...rest } = args
  const one = typeof raw === 'string' ? maskSecrets(raw.replace(/\s+/g, ' ').trim()).replace(/[.:;,]+$/, '') : ''
  const stage = one.length > STAGE_MAX ? `${one.slice(0, STAGE_MAX - 1).trimEnd()}…` : one
  return { args: rest, ...(/[\p{L}\p{N}]/u.test(stage) ? { stage } : {}) }
}

// Calls run side by side, each in a stage of its own: a step takes the one of the call that made it.
const inStage = new AsyncLocalStorage<string | undefined>()
export const runInStage = <T>(stage: string | undefined, run: () => T): T => inStage.run(stage, run)
export const staged = (steps: Step[]): Step[] => {
  const stage = inStage.getStore()
  return stage ? steps.map((s) => (s.stage ? s : { ...s, stage })) : steps
}
