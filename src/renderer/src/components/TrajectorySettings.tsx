// Settings › Workspace › Trajectory: the opt-in switch. Off by default, nothing is recorded and the
// conversation button and the hub tab stay hidden; existing data is kept. Turned on, it shows how
// many days payloads are kept, the size of trajectory.db, and the ways to export it as JSON or
// delete it (all three are admin-only in the core, as this section is for admins).
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import {
  TRAJECTORY_RETENTION_DEFAULT_DAYS,
  TRAJECTORY_RETENTION_MAX_DAYS,
  TRAJECTORY_RETENTION_MIN_DAYS,
  trajectoryRetentionDays
} from '../../../shared/trajectory'
import { updateSettings, useStore } from '../store'
import { deleteTrajectory, exportTrajectory, trajectoryStats } from '../trajectory'
import { confirmDialog } from './Dialogs'
import { Card, Field, Toggle } from './Pages'
import { Icon } from './ui'

const sizeOf = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export function TrajectorySettings(): ReactNode {
  const settings = useStore((s) => s.settings)
  const enabled = settings.trajectoryEnabled === true
  const savedDays = trajectoryRetentionDays(settings.trajectoryRetentionDays)
  const [days, setDays] = useState(String(savedDays))
  const [size, setSize] = useState<{ state: 'loading' | 'ok' | 'error'; bytes: number }>({ state: 'loading', bytes: 0 })
  const [busy, setBusy] = useState<'' | 'export' | 'delete'>('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => setDays(String(savedDays)), [savedDays])

  const readSize = useCallback((): void => {
    setSize({ state: 'loading', bytes: 0 })
    trajectoryStats()
      .then((r) => setSize({ state: 'ok', bytes: r.sizeBytes }))
      .catch(() => setSize({ state: 'error', bytes: 0 }))
  }, [])

  useEffect(() => {
    if (enabled) readSize()
  }, [enabled, readSize])

  const commitDays = (value: string): void => {
    const normalized = trajectoryRetentionDays(value)
    setDays(String(normalized))
    if (normalized !== savedDays) {
      updateSettings({ trajectoryRetentionDays: normalized })
      if (enabled) readSize()
    }
  }

  const flip = (on: boolean): void => {
    setNote('')
    setError('')
    updateSettings({ trajectoryEnabled: on })
  }

  const remove = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.trajectory.deleteAllConfirm'),
      body: L('ui.trajectory.deleteAllWarning'),
      confirm: L('ui.trajectory.delete'),
      danger: true
    })
    if (!ok) return
    setBusy('delete')
    setNote('')
    setError('')
    try {
      const r = await deleteTrajectory()
      setSize({ state: 'ok', bytes: r.sizeBytes })
      setNote(L('ui.trajectory.deletedAll'))
    } catch {
      setError(L('ui.trajectory.couldntDelete'))
    } finally {
      setBusy('')
    }
  }

  const save = async (): Promise<void> => {
    setBusy('export')
    setNote('')
    setError('')
    try {
      const file = await exportTrajectory()
      const url = URL.createObjectURL(new Blob([file.content], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = file.filename
      a.click()
      URL.revokeObjectURL(url)
      setNote(L('ui.trajectory.exportedFile', { file: file.filename }))
    } catch {
      setError(L('ui.trajectory.couldntExport'))
    } finally {
      setBusy('')
    }
  }

  return (
    <Card title={L('ui.trajectory.title')} section="trajectory-settings" lead={L('ui.trajectory.settingsLead')}>
      <div className="key-row">
        <Icon name="route" />
        <div className="grow">
          <strong>{L('ui.trajectory.settingsEnable')}</strong>
          <p className="muted small">{L('ui.trajectory.settingsEnableHint')}</p>
        </div>
        <Toggle on={enabled} onChange={flip} label={L('ui.trajectory.settingsEnable')} />
      </div>
      {enabled && (
        <>
          <Field
            label={L('ui.trajectory.retentionDays')}
            hint={L('ui.trajectory.retentionDaysHint', { min: TRAJECTORY_RETENTION_MIN_DAYS, max: TRAJECTORY_RETENTION_MAX_DAYS, defaultDays: TRAJECTORY_RETENTION_DEFAULT_DAYS })}
          >
            <input
              type="number"
              min={TRAJECTORY_RETENTION_MIN_DAYS}
              max={TRAJECTORY_RETENTION_MAX_DAYS}
              step={1}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              onBlur={(e) => commitDays(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && commitDays((e.target as HTMLInputElement).value)}
            />
          </Field>
          <div className="key-row">
            <Icon name="archive" />
            <div className="grow">
              <strong>{L('ui.trajectory.databaseSize')}</strong>
              <p className="muted small" data-trajectory-size={size.state === 'ok' ? size.bytes : undefined}>
                {size.state === 'loading'
                  ? L('ui.trajectory.checkingSize')
                  : size.state === 'error'
                    ? L('ui.trajectory.couldntReadTheSize')
                    : sizeOf(size.bytes)}
              </p>
            </div>
            {size.state === 'error' && (
              <button className="btn btn--sm btn--ghost" onClick={readSize}>
                {L('ui.conversation.tryAgain')}
              </button>
            )}
          </div>
          <div className="row">
            <button className="btn btn--sm" disabled={busy !== ''} onClick={() => void save()}>
              {busy === 'export' ? L('ui.pages.pleaseWait') : L('ui.trajectory.exportData')}
            </button>
            <button className="btn btn--sm btn--danger" disabled={busy !== ''} onClick={() => void remove()}>
              {busy === 'delete' ? L('ui.pages.pleaseWait') : L('ui.trajectory.deleteData')}
            </button>
          </div>
          <p className="muted small">{L('ui.trajectory.deleteAllWarning')}</p>
          {note && <p className="small muted" role="status">{note}</p>}
          {error && <p className="field__error" role="alert">{error}</p>}
        </>
      )}
    </Card>
  )
}
