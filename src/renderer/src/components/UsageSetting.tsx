// "Ajudar a melhorar o Tucano" in Settings: the owner's switch for the usage data (src/core/usage-telemetry.ts,
// docs/telemetry.md), beside the surveys. Off and locked when the computer's environment asks for no tracking.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { USAGE_PRIVACY_URL } from '../../../shared/usage-telemetry'
import type { PanelView } from '../../../shared/panels'
import { useSkin } from '../skin'
import { amOwner, openExternal, updateSettings, useStore, type State } from '../store'
import { PanelCard } from './PanelCard'
import { Icon } from './ui'

export function UsageLockNote({ lock }: { lock: 'do_not_track' | 'env' }): ReactNode {
  return <>{lock === 'do_not_track' ? L('ui.usageSetting.offThisComputerAsksNotTo') : L('ui.usageSetting.turnedOffByTucanoTelemetry')}</>
}

// A yes to what the text beside it says goes.
const accept = (): void => updateSettings({ telemetry: true, telemetryInvited: true, telemetryOn: true })

// The switch, as the Settings' rows draw one (Pages.tsx Toggle).
export function UsageToggle(): ReactNode {
  const on = useStore((s) => s.settings.telemetryOn === true)
  const lock = useStore((s) => s.settings.telemetryLock)
  const label = L('ui.usageSetting.helpImproveTucano')
  return <button className={`toggle ${on && !lock ? 'is-on' : ''}`} role="switch" aria-checked={on && !lock} aria-label={label} disabled={!!lock} onClick={() => (on ? updateSettings({ telemetry: false, telemetryInvited: true, telemetryOn: false }) : accept())} />
}

export function UsageAbout(): ReactNode {
  const lock = useStore((s) => s.settings.telemetryLock)
  return (
    <>
      {L('ui.usageSetting.sendsHowTheAppIsUsed')}{' '}
      <button type="button" className="link" onClick={() => openExternal(USAGE_PRIVACY_URL)}>
        {L('ui.usageSetting.seeEverythingThatIsSent')}
      </button>
      {lock && (
        <>
          {' '}
          <UsageLockNote lock={lock} />
        </>
      )}
    </>
  )
}

// The row in Settings › Geral › Conversas, under "Falar com quem faz o Tucano".
export function UsageRow(): ReactNode {
  return (
    <div className="key-row">
      <Icon name="chart" />
      <div className="grow">
        <strong>{L('ui.usageSetting.helpImproveTucano')}</strong>
        <p className="muted small">
          <UsageAbout />
        </p>
      </div>
      <UsageToggle />
    </div>
  )
}

// ---------- the invitation, for whoever has it off ----------

// How long after the app is up the card waits, and how long after another window closed: whoever just closed
// one is on their way to something.
export const INVITE_AFTER_MS = 4_000
export const INVITE_LATER_MS = 25_000
const OVERLAYS = '.modal, .lightbox, .search, .coach__card, [role="dialog"], .panel-card'

// Who is invited: the owner of a Tucano with the data off, whether they said no before or were never asked, once.
// Not where the environment keeps it off, nor whoever just answered (the introduction, the switch in Settings).
export function usageInviteDue(s: Pick<State, 'ready' | 'people' | 'you' | 'settings'>): boolean {
  const st = s.settings
  return s.ready && amOwner(s) && st.onboarding?.done !== false && st.telemetryOn === false && !st.telemetryLock && !st.telemetryInvited
}

const ask = (): PanelView => ({
  id: 'usage',
  scene: 'own',
  face: 'tuca',
  place: 'corner',
  steps: [
    {
      id: 'ask',
      title: L('ui.usageSetting.willYouHelpUsImproveTucano'),
      body: L('ui.usageSetting.neverWhatYouWrite'),
      ask: { kind: 'list', items: [L('ui.usageSetting.goesThePath'), L('ui.usageSetting.goesTheKind'), L('ui.usageSetting.goesTheWork')] },
      buttons: [
        { label: L('ui.usageSetting.notNow'), do: 'close' },
        { label: L('ui.usageSetting.turnOn'), do: 'next' }
      ]
    },
    { id: 'thanks', title: L('ui.usageSetting.thanks'), body: L('ui.usageSetting.changeItAnyTime') }
  ]
})

// A panel (PanelCard.tsx) with what the switch in Settings says, and a yes or a no. Either one, or closing it, is the
// last time it's asked; left alone, it's there the next time the app opens.
export function UsageInvite(): ReactNode {
  const due = useStore(usageInviteDue)
  const skin = useSkin()
  const [open, setOpen] = useState<PanelView | null>(null)
  const [thanked, setThanked] = useState(false)
  useEffect(() => {
    if (thanked) return
    if (!due) return void setOpen(null)
    let timer: ReturnType<typeof setTimeout>
    const tryOpen = (): void => {
      if (document.querySelector(OVERLAYS)) timer = setTimeout(tryOpen, INVITE_LATER_MS)
      else setOpen(ask())
    }
    timer = setTimeout(tryOpen, INVITE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [due, thanked])
  if (!open) return null
  const close = (): void => {
    if (!thanked) updateSettings({ telemetryInvited: true })
    setOpen(null)
    setThanked(false)
  }
  return (
    <PanelCard
      panel={open}
      skin={skin}
      deeds={{ answer: () => {}, open: openExternal, screen: () => {}, close, arrived: () => (setThanked(true), accept()) }}
      more={
        <button type="button" className="link" onClick={() => openExternal(USAGE_PRIVACY_URL)}>
          {L('ui.usageSetting.seeEverythingThatIsSent')}
        </button>
      }
    />
  )
}
