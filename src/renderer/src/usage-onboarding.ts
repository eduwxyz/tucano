// The introduction's screens for the usage data (src/core/usage-telemetry.ts). Consent is asked only on
// its last screen, so what happens before stays here, in memory, and goes only if the person leaves
// "Ajudar a melhorar o Tucano" ticked; otherwise it's thrown away. Only screen ids and which way the
// person went: never anything typed on them.
import type { ONBOARDING_ACTIONS, ONBOARDING_STEPS } from '../../shared/usage-telemetry'
import { call } from './rpc'

type Step = (typeof ONBOARDING_STEPS)[number]
type Action = (typeof ONBOARDING_ACTIONS)[number]

const MAX = 100
let kept: { step: Step; action: Action }[] = []

export function onboardingStep(step: Step, action: Action): void {
  kept.push({ step, action })
  if (kept.length > MAX) kept = kept.slice(-MAX)
}

// What was kept, for a test.
export const keptSteps = (): readonly { step: Step; action: Action }[] => kept

// The end of the introduction: with a yes, what was kept goes, with the way the person chose to see the
// app and the harness their first agent runs on; with a no, it's dropped. Either way nothing stays here.
export function finishOnboarding(share: boolean, flow: 'leve' | 'completo', engine: string | undefined): void {
  const steps = kept
  kept = []
  if (!share) return
  const events = [...steps.map((s) => ({ name: 'onboarding_step', props: { ...s, flow } })), { name: 'onboarding_completed', props: { flow, engine: engine ?? 'none' } }]
  void call('trackUsage', { events }).catch(() => {})
}
