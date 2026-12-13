// A newer Tucano in Leve: a card at the foot of the sidebar once it's downloaded, and a row in Ajustes
// with the version. The same state and actions as Completo's (../Update.tsx).
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { RELEASES, notes, status, useUpdate, useWorking, workingNote } from '../Update'
import { Icon } from '../ui'

const restart = (): void => window.tucano.installUpdate()

export function NewVersionCard(): ReactNode {
  const update = useUpdate()
  const working = useWorking()
  if (update?.status !== 'ready') return null
  return (
    <div className="lv-card lv-update" role="status">
      <div className="lv-update__head">
        <span className="lv-update__icon" aria-hidden>
          <Icon name="spark" size={15} />
        </span>
        <span className="lv-update__text">
          <b>{L('ui.leve.newVersion.tucanoNextIsReady', { next: update.next })}</b>
          <small>
            {working > 0 ? (
              workingNote(working)
            ) : (
              <a href={notes(update.next)} target="_blank" rel="noreferrer">
                {L('ui.leve.newVersion.whatChanged')}
              </a>
            )}
          </small>
        </span>
      </div>
      <button className={`lv-btn lv-btn--small ${working > 0 ? '' : 'lv-btn--go'}`} onClick={restart}>
        {working > 0 ? L('ui.leve.newVersion.restartAnyway') : L('ui.leve.newVersion.restart')}
      </button>
    </div>
  )
}

export function VersionRow(): ReactNode {
  const update = useUpdate()
  const working = useWorking()
  if (!update) return null
  const ready = update.status === 'ready'
  const busy = update.status === 'checking' || update.status === 'downloading'
  return (
    <div className="lv-set__row">
      <span className="lv-set__icon" style={{ background: 'var(--lv-mark)' }}>
        <Icon name="spark" size={16} />
      </span>
      <span className="lv-set__text">
        <span>Tucano {update.version}</span>
        <span className="lv-muted lv-small">
          {status(update)}
          {ready && working > 0 && ` ${workingNote(working)}`}
        </span>
      </span>
      {ready ? (
        <button className={`lv-btn lv-btn--small ${working > 0 ? '' : 'lv-btn--go'}`} onClick={restart}>
          {working > 0 ? L('ui.leve.newVersion.restartAnyway') : L('ui.leve.newVersion.restart')}
        </button>
      ) : update.status === 'error' && update.errorKind === 'other' ? (
        // It can't update by itself: the way out is downloading it again, as the status says.
        <a className="lv-btn lv-btn--small lv-btn--go" href={`${RELEASES}/latest`} target="_blank" rel="noreferrer">
          {L('ui.leve.newVersion.download')}
        </a>
      ) : (
        <button className="lv-btn lv-btn--small" disabled={update.status === 'off' || busy} onClick={() => window.tucano.checkUpdates()}>
          {L('ui.leve.newVersion.check')}
        </button>
      )}
    </div>
  )
}
