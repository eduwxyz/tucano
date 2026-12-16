import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { PhoneState } from '../rpc'
import { toast, useStore, youPerson } from '../store'
import { Card } from './Pages'
import { MyDevices, Qr } from './People'
import { Icon } from './ui'

// Seu iPhone (desktop only): the Tucano app on the phone, over the home Wi-Fi, as you
// (src/main/home-phone.ts). Off until turned on; a QR code with a one-time code pairs a phone.
export function HomePhoneCard(): ReactNode {
  const api = window.tucano.phone
  const [state, setState] = useState<PhoneState>()
  const [code, setCode] = useState<{ link: string; expiresAt: number } | null>(null)
  const [now, setNow] = useState(Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [paired, setPaired] = useState(false)
  // The phones paired with this computer: each one a key of the owner's (people.deviceKey).
  const devices = useStore(youPerson)?.devices ?? 0

  useEffect(() => {
    if (!api) return
    void api.state().then(setState)
    return api.onChanged(setState)
  }, [])
  // A phone came on the line while the code was up: it was used.
  useEffect(() => {
    if (code && (state?.connected ?? 0) > 0) {
      setCode(null)
      setPaired(true)
    }
  }, [state?.connected])
  useEffect(() => {
    if (!code) return
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [code])

  if (!api) return null
  const fail = (e: unknown): void => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e))
  const connect = (): void => {
    setBusy(true)
    setError('')
    setPaired(false)
    api
      .code()
      .then((c) => {
        if (!c) throw new Error(L('ui.homePhone.iCouldntOpenTheConnection'))
        setCode(c)
        setNow(Date.now())
      })
      .catch(fail)
      .finally(() => setBusy(false))
  }
  const turnOff = (): void => {
    setBusy(true)
    setCode(null)
    setPaired(false)
    api
      .set(false)
      .then((s) => s && setState(s))
      .catch(fail)
      .finally(() => setBusy(false))
  }
  const copy = (text: string): void =>
    void navigator.clipboard.writeText(text).then(
      () => toast(L('ui.homePhone.copied')),
      () => toast(L('ui.homePhone.iCouldntCopy'))
    )
  const left = code ? Math.max(0, Math.ceil((code.expiresAt - now) / 1000)) : 0
  const on = !!state?.on
  const firewall =
    navigator.platform.startsWith('Win')
      ? L('ui.homePhone.ifWindowsAsksWhetherTucano')
      : navigator.platform.startsWith('Linux') || navigator.userAgent.includes('Linux')
        ? L('ui.homePhone.ifThisComputerHasAFirewall')
        : L('ui.homePhone.ifTheMacAsksWhetherTucano')

  return (
    <Card
      title={L('ui.homePhone.yourIphone')}
      lead={L('ui.homePhone.useTucanoOnYourIphoneWith')}
      action={
        !code ? (
          <button className="btn btn--primary btn--sm" disabled={busy} onClick={connect}>
            <Icon name="plus" size={14} /> {on ? L('ui.homePhone.connectAnotherIphone') : L('ui.homePhone.connectMyIphone')}
          </button>
        ) : undefined
      }
    >
      {code &&
        (left === 0 ? (
          <div className="row">
            <span className="small grow">{L('ui.homePhone.thisCodeHasExpired')}</span>
            <button className="btn btn--sm btn--primary" onClick={connect}>
              {L('ui.homePhone.makeAnother')}
            </button>
          </div>
        ) : (
          <div className="device-pair">
            <Qr text={code.link} />
            <div className="device-pair__text">
              <ol className="small steps-list">
                <li>{L('ui.homePhone.putTheIphoneOnTheSameWiFi')}</li>
                <li>{L('ui.homePhone.openTheTucanoAppTapTheQr')}</li>
                <li>{L('ui.homePhone.whenTheIphoneAsksForLocal')}</li>
              </ol>
              <p className="muted small">
                {L('ui.homePhone.goodOnceFor')} {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}. {firewall}
              </p>
              <div className="device-pair__actions">
                <button className="btn btn--sm btn--ghost" onClick={() => copy(code.link)}>
                  <Icon name="copy" size={13} /> {L('ui.homePhone.copyLink')}
                </button>
                <button className="btn btn--sm btn--ghost" onClick={() => setCode(null)}>
                  {L('ui.homePhone.cancel')}
                </button>
              </div>
            </div>
          </div>
        ))}
      {paired && <p className="small">{L('ui.homePhone.doneTheIphoneIsConnected')}</p>}
      {on && !code && (
        <div className="row">
          <span className="small grow muted">
            {state!.connected > 0
              ? state!.connected === 1
                ? L('ui.homePhone.n1IphoneConnectedNow')
                : L('ui.homePhone.connectedIphonesConnectedNow', { connected: state!.connected })
              : L('ui.homePhone.onNoIphoneConnectedRight')}{' '}
            · <span className="mono">{state!.address}</span>
            {state!.workspace ? ` · ${state!.workspace}` : ''}
          </span>
          <button className="btn btn--sm btn--ghost" disabled={busy} onClick={turnOff}>
            {L('ui.homePhone.turnOff')}
          </button>
        </div>
      )}
      {!code && devices > 0 && (
        <MyDevices
          count={devices}
          refresh={state?.connected}
          lead={L('ui.homePhone.pairedWithThisComputerDevices', { devices })}
        />
      )}
      {on && (
        <p className="muted small">
          {L('ui.homePhone.awayFromHomeTheIphoneCant')}
        </p>
      )}
      {(error || state?.error) && (
        <p className="field__error" role="alert">
          {error || state?.error}
        </p>
      )}
    </Card>
  )
}
