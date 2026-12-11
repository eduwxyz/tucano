// "Ajudar a melhorar o Tucano" in Settings: the owner's switch for the usage data (src/core/usage-telemetry.ts,
// docs/telemetry.md), beside the surveys. Off and locked when the computer's environment asks for no tracking.
import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { USAGE_PRIVACY_URL } from '../../../shared/usage-telemetry'
import { openExternal, updateSettings, useStore } from '../store'
import { Icon } from './ui'

export function UsageLockNote({ lock }: { lock: 'do_not_track' | 'env' }): ReactNode {
  return <>{lock === 'do_not_track' ? L('ui.usageSetting.offThisComputerAsksNotTo') : L('ui.usageSetting.turnedOffByTucanoTelemetry')}</>
}

// The switch, as the Settings' rows draw one (Pages.tsx Toggle).
export function UsageToggle(): ReactNode {
  const on = useStore((s) => s.settings.telemetryOn === true)
  const lock = useStore((s) => s.settings.telemetryLock)
  const label = L('ui.usageSetting.helpImproveTucano')
  return <button className={`toggle ${on && !lock ? 'is-on' : ''}`} role="switch" aria-checked={on && !lock} aria-label={label} disabled={!!lock} onClick={() => updateSettings({ telemetry: !on, telemetryOn: !on })} />
}

export function UsageAbout(): ReactNode {
  const lock = useStore((s) => s.settings.telemetryLock)
  return (
    <>
      {L('ui.usageSetting.sendsUsageNumbersHowMany')}{' '}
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
