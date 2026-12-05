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
export const deviceName = (d: Pick<Device, 'label'>): string => (d.label === 'convite' ? L('Navegador do convite', 'Browser from the invite') : d.label)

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
        toast(L(`${deviceName(d)} saiu da sua conta.`, `${deviceName(d)} is signed out of your account.`))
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
    <Sheet id="lvt-devices" title={L('Seus aparelhos', 'Your devices')} lead={L('Onde você está com a sua conta. Um aparelho tirado sai na hora.', 'Where you are signed in. A device taken out signs out right then.')} onClose={onClose}>
      {devices.length === 0 ? (
        <p className="lvt-sheet__hint">{L('Você está só neste aparelho.', 'You are only on this device.')}</p>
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
                  {d.current && <span className="lvt-dev__this">{L('este', 'this one')}</span>}
                </strong>
                <span>{d.seenAt ? L(`Último uso: ${ago(d.seenAt, now)}`, `Last used: ${ago(d.seenAt, now)}`) : L('Nunca usado', 'Never used')}</span>
              </span>
              {!d.current && (
                <button type="button" className="lv-btn lv-btn--small" disabled={busy !== null} onClick={() => take(d)}>
                  {busy === d.id ? L('Tirando…', 'Taking out…') : L('Tirar', 'Take out')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="lv-sheet__actions">
        <button type="button" className="lv-btn lv-btn--go lv-btn--tall" onClick={onClose}>
          {L('Pronto', 'Done')}
        </button>
      </div>
    </Sheet>
  )
}
