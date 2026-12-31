// The introduction's screens for the usage data (src/core/usage-telemetry.ts). Consent is asked only on
// its last screen, so what happens before stays here, in memory, and goes only if the person leaves
// "Ajudar a melhorar o Tucano" ticked; otherwise it's thrown away. Only screen ids and which way the
// person went, and the controls used on them by their names in the code (usage.ts): never anything typed on them.
import type { ONBOARDING_ACTIONS, ONBOARDING_STEPS } from '../../shared/usage-telemetry'
import { call } from './rpc'

type Step = (typeof ONBOARDING_STEPS)[number]
type Action = (typeof ONBOARDING_ACTIONS)[number]

const MAX = 100
const MAX_CONTROLS = 300
const PER_CALL = 100 // the core reads this many of each call
let kept: { step: Step; action: Action; at: number }[] = []
let pressed: { props: Record<string, string>; at: number }[] = []
let here: Step | undefined
// No two at the same time, so they are told in the order they happened.
let last = 0
const tick = (): number => (last = Math.max(Date.now(), last + 1))

export function onboardingStep(step: Step, action: Action): void {
  kept.push({ step, action, at: tick() })
  if (kept.length > MAX) kept = kept.slice(-MAX)
  if (action === 'viewed') here = step
}
export function onboardingControl(props: Record<string, string>): void {
  pressed.push({ props: { ...props, ...(here ? { step: here } : {}) }, at: tick() })
  if (pressed.length > MAX_CONTROLS) pressed = pressed.slice(-MAX_CONTROLS)
}

// What was kept, for a test.
export const keptSteps = (): readonly { step: Step; action: Action }[] => kept.map(({ step, action }) => ({ step, action }))
export const keptControls = (): readonly Record<string, string>[] => pressed.map((p) => p.props)

// The end of the introduction: with a yes, what was kept goes, with the way the person chose to see the
// app and the harness their first agent runs on; with a no, it's dropped. Either way nothing stays here.
export function finishOnboarding(share: boolean, flow: 'leve' | 'completo', engine: string | undefined): void {
  const steps = kept
  const controls = pressed
  kept = []
  pressed = []
  here = undefined
  if (!share) return
  const end = tick()
  const ago = (at: number): number => Math.max(0, end - at)
  const events = [
    ...steps.map(({ at, ...s }) => ({ name: 'onboarding_step', props: { ...s, flow }, ago: ago(at) })),
    ...controls.map((c) => ({ name: 'control_used', props: c.props, ago: ago(c.at) })),
    { name: 'onboarding_completed', props: { flow, engine: engine ?? 'none' }, ago: 0 }
  ].sort((a, b) => b.ago - a.ago)
  for (let i = 0; i < events.length; i += PER_CALL) void call('trackUsage', { events: events.slice(i, i + PER_CALL) }).catch(() => {})
}
