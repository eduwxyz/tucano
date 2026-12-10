// "Seus aparelhos": where I am signed in to this Tucano (this computer, a phone, a browser), and "Tirar"
// for each one that isn't the one I am on: it signs out right then.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { Device } from '../../../../../shared/types'
import { myDevices, removeDevice, toast } from '../../../store'
import { message as errorText } from '../../Invite'
import { Icon } from '../../ui'
import { useNow } from '../hooks'
import { ago } from '../leve-data'
import { Sheet } from './bits'

// A device by the name it was given; the one an invite's link made has none of its own.
export const deviceName = (d: Pick<Device, 'label'>): string => (d.label === 'convite' ? L('ui.leve.team.sharedDevices.browserFromTheInvite') : d.label)

// My devices, read once and again after one is taken out. Null until the first answer.
export function useDevices(): { devices: Device[] | null; reload: () => void } {
  const [devices, setDevices] = useState<Device[] | null>(null)
  const reload = (): void => void myDevices().then(setDevices, () => setDevices((cur) => cur ?? []))
  useEffect(reload, [])
  return { devices, reload }
}

export function SharedDevicesSheet({ devices, reload, onClose }: { devices: Device[]; reload: () => void; onClose: () => void }): ReactNode {
  const now = useNow()
  const [busy, setBusy] = useState<string | null>(null)
  const take = (d: Device): void => {
    setBusy(d.id)
    void removeDevice(d.id).then(
      () => {
        toast(L('ui.leve.team.sharedDevices.devicenameIsSignedOutOfYour', { deviceName: deviceName(d) }))
        setBusy(null)
        reload()
      },
      (e: unknown) => {
        toast(errorText(e))
        setBusy(null)
      }
    )
  }
  return (
    <Sheet id="lvt-devices" title={L('ui.leve.team.sharedDevices.yourDevices')} lead={L('ui.leve.team.sharedDevices.whereYouAreSignedInADevice')} onClose={onClose}>
      {devices.length === 0 ? (
        <p className="lvt-sheet__hint">{L('ui.leve.team.sharedDevices.youAreOnlyOnThisDevice')}</p>
      ) : (
        <div className="lvt-acc__list">
          {devices.map((d) => (
            <div key={d.id} className="lvt-acc__row">
              <span className="lvt-dev__icon" aria-hidden>
                <Icon name="laptop" size={16} />
              </span>
              <span className="lvt-acc__who">
                <strong>
                  {deviceName(d)}
                  {d.current && <span className="lvt-dev__this">{L('ui.leve.team.sharedDevices.thisOne')}</span>}
                </strong>
                <span>{d.seenAt ? L('ui.leve.team.sharedDevices.lastUsedAgo', { ago: ago(d.seenAt, now) }) : L('ui.leve.team.sharedDevices.neverUsed')}</span>
              </span>
              {!d.current && (
                <button type="button" className="lv-btn lv-btn--small" disabled={busy !== null} onClick={() => take(d)}>
                  {busy === d.id ? L('ui.leve.team.sharedDevices.takingOut') : L('ui.leve.team.sharedDevices.takeOut')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onClose}>
          {L('ui.leve.team.sharedDevices.done')}
        </button>
      </div>
    </Sheet>
  )
}
