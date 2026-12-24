// "Ajudar a melhorar o Tucano" in Settings: the owner's switch for the usage data (src/core/usage-telemetry.ts,
// docs/telemetry.md), beside the surveys. Off and locked when the computer's environment asks for no tracking.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { USAGE_PRIVACY_URL } from '../../../shared/usage-telemetry'
import { amOwner, openExternal, updateSettings, useStore, type State } from '../store'
import { Modal } from './Modal'
import { Icon, TucaMark } from './ui'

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

// ---------- the one-time ask, for installs that updated ----------

// How long after the app is up the ask waits, and how often it looks again while something else is open.
export const ASK_AFTER_MS = 4_000
const ASK_RETRY_MS = 2_000
// Anything already over the app: the ask never opens on top of it, and waits until it closes.
const OVERLAYS = '.modal, .lightbox, .search, .coach__card, [role="dialog"]'

// Who is asked: the owner of a Tucano that updated, where the data is off only because nobody ever said
// (no setting, the introduction behind them, nothing in the environment keeping it off), once.
// Tucano Pro is on by default, so `telemetryOn` is true there and it never asks.
export function shouldAskUsage(s: Pick<State, 'ready' | 'people' | 'you' | 'settings'>): boolean {
  const st = s.settings
  return s.ready && amOwner(s) && st.onboarding?.done !== false && st.telemetry === undefined && !st.telemetryAsked && !st.telemetryLock && st.telemetryOn === false
}

// "Ajuda a gente a melhorar o Tucano?": what goes and what never goes, side by side. "Ligar" turns it on;
// "Agora não", Esc or a click outside only marks it asked, so it stays off and never asks again.
export function UsageAsk(): ReactNode {
  const ask = useStore(shouldAskUsage)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!ask) return void setOpen(false)
    let timer: ReturnType<typeof setTimeout>
    const tryOpen = (): void => {
      if (document.querySelector(OVERLAYS)) timer = setTimeout(tryOpen, ASK_RETRY_MS)
      else setOpen(true)
    }
    timer = setTimeout(tryOpen, ASK_AFTER_MS)
    return () => clearTimeout(timer)
  }, [ask])
  if (!ask || !open) return null
  const later = (): void => {
    setOpen(false)
    updateSettings({ telemetryAsked: true })
  }
  const on = (): void => {
    setOpen(false)
    updateSettings({ telemetry: true, telemetryAsked: true, telemetryOn: true })
  }
  const goes = [L('ui.usageSetting.howManyAgentsChannelsAnd'), L('ui.usageSetting.howManyTasksTheAgentsDoThe'), L('ui.usageSetting.whichEngineAndModel'), L('ui.usageSetting.whichScreensAndButtons'), L('ui.usageSetting.whatKindOfErrorShowedUp'), L('ui.usageSetting.countryAndCityTheIpIsntKept')]
  const never = [L('ui.usageSetting.whatYouOrTheAgentsWrite'), L('ui.usageSetting.namesOfAgentsChannelsAnd'), L('ui.usageSetting.emailPhoneOrWhoYouAre'), L('ui.usageSetting.passwordsKeysAndLogins')]
  const title = L('ui.usageSetting.willYouHelpUsImproveTucano')
  return (
    <Modal usage="usage_ask" title={title} onClose={later} variant="form" className="usage-ask">
      <div className="usage-ask__head">
        <TucaMark size={64} />
        <h2>{title}</h2>
      </div>
      <p className="usage-ask__lead">{L('ui.usageSetting.todayWeBarelyKnowHowTucano')}</p>
      <div className="usage-ask__cols">
        <section className="usage-ask__col usage-ask__col--yes">
          <h3>{L('ui.usageSetting.whatGoes')}</h3>
          <ul>
            {goes.map((t) => (
              <li key={t}>
                <b aria-hidden>✓</b>
                {t}
              </li>
            ))}
          </ul>
        </section>
        <section className="usage-ask__col usage-ask__col--no">
          <h3>{L('ui.usageSetting.whatNeverGoes')}</h3>
          <ul>
            {never.map((t) => (
              <li key={t}>
                <b aria-hidden>✕</b>
                {t}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="usage-ask__actions">
        <button type="button" className="btn usage-ask__later" onClick={later}>
          {L('ui.usageSetting.notNow')}
        </button>
        <button type="button" className="btn btn--primary usage-ask__on" onClick={on}>
          {L('ui.usageSetting.turnOn')}
        </button>
      </div>
    </Modal>
  )
}
