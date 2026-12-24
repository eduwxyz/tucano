// One workspace, in a window of its own: its picture and its name changed where they stand, and what else
// can be done with it, each in words. Opened from its pencil in the account's menu (AccountMenu.tsx).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { WorkspaceSummary } from '../../../shared/workspaces'
import { iconFromFile, imageFromClipboard } from '../connector-icon'
import { openDialog, toast } from '../store'
import { used } from '../usage'
import { Modal } from './Modal'
import { Icon, type IconName } from './ui'
import { pastedImage, PICTURES, useWorkspacePictureSave } from './WorkspacePicture'
import { useWorkspaceList } from './Workspaces'

export function WorkspacePage({ id, onClose }: { id: string; onClose: () => void }): ReactNode {
  const { list } = useWorkspaceList()
  const found = list?.workspaces.find((w) => w.id === id)
  // Deleted from here: there is nothing left to show.
  const gone = !!list && !found
  useEffect(() => {
    if (gone) onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone])
  return found ? <Page workspace={found} here={list?.selected === id} onClose={onClose} /> : null
}

function Page({ workspace: w, here, onClose }: { workspace: WorkspaceSummary; here: boolean; onClose: () => void }): ReactNode {
  const api = window.tucano.workspaces!
  const pic = useWorkspacePictureSave(w)
  const [name, setName] = useState(w.name)
  const [drawing, setDrawing] = useState(false)
  const [linking, setLinking] = useState(false)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const ready = w.status === 'ready'

  const perform = async (action: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    try { await action() } catch (e) { pic.notice(e) }
    finally { setBusy(false) }
  }
  const rename = (): void => {
    const clean = name.trim()
    if (!clean) return setName(w.name)
    if (clean !== w.name) used('workspace_rename')
    if (clean !== w.name) void api.rename(w.id, clean).catch((e: unknown) => (pic.notice(e), setName(w.name)))
  }
  // A picture that went in closes the ways to pick one; one that didn't leaves them there, with the reason in a toast.
  const draw = (value: Promise<string> | string): void => void pic.save(value).then((ok) => ok && (used('workspace_picture'), setDrawing(false), setLinking(false)))

  const row = (icon: IconName, title: string, about: string, button?: ReactNode): ReactNode => (
    <div className={button ? '' : 'is-off'}>
      <Icon name={icon} size={17} />
      <span>
        <strong>{title}</strong>
        <small>{about}</small>
      </span>
      {button}
    </div>
  )

  return (
    <Modal usage="workspace" title={L('ui.workspacePage.workspace')} onClose={onClose} className="ws-page">
      <div
        onPaste={(e) => {
          const image = pastedImage(e)
          if (image) (e.preventDefault(), draw(iconFromFile(image)))
        }}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const dropped = e.dataTransfer.files[0]
          if (dropped) draw(iconFromFile(dropped))
        }}
      >
        <div className={`ws-page__top ${over ? 'is-over' : ''}`}>
          <button type="button" className="ws-page__pic" aria-expanded={drawing} title={L('ui.workspacePage.changeThePicture')} aria-label={L('ui.workspacePage.changeThePicture')} onClick={() => setDrawing(!drawing)}>
            {pic.picture ? <img src={pic.picture} alt="" /> : <span aria-hidden="true">{w.name.slice(0, 1)}</span>}
            <i aria-hidden="true"><Icon name="edit" size={14} /></i>
          </button>
          <div className="ws-page__who">
            <input
              className="form-title"
              aria-label={L('ui.workspacePage.workspaceName')}
              title={L('ui.workspacePage.clickToRename')}
              maxLength={120}
              spellCheck={false}
              disabled={!ready}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={rename}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <span>{w.status === 'failed' ? L('ui.workspacePage.didntOpen') : here ? L('ui.workspaces.youAreHere') : L('ui.workspacePage.notOpenNow')}</span>
          </div>
          {!here && (
            <button className="btn" disabled={busy} onClick={() => void perform(() => api.switch(w.id))}>
              {L('ui.workspacePage.open')}
            </button>
          )}
        </div>
        {drawing && (
          <div className="ws-page__draw">
            <input
              ref={file}
              type="file"
              accept={PICTURES}
              hidden
              onChange={(e) => {
                const picked = e.target.files?.[0]
                e.target.value = '' // the same file again still counts as a choice
                if (picked) draw(iconFromFile(picked))
              }}
            />
            <button type="button" className="btn btn--primary" disabled={pic.busy} onClick={() => file.current?.click()}>{L('ui.workspacePicture.chooseImage')}</button>
            <button type="button" className="btn" disabled={pic.busy} onClick={() => void imageFromClipboard().then((image) => (image ? draw(iconFromFile(image)) : toast(L('ui.workspacePicture.thereIsNoImageOnTheClipboard'))), pic.notice)}>{L('ui.workspacePage.paste')}</button>
            <button type="button" className="btn" aria-expanded={linking} onClick={() => setLinking(!linking)}>{L('ui.workspacePage.useALink')}</button>
            {pic.picture && <button type="button" className="btn btn--ghost" disabled={pic.busy} onClick={() => draw('')}>{L('ui.workspacePage.remove')}</button>}
            {linking && (
              <form
                className="ws-page__link"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (pic.url.trim() && !pic.busy) draw(pic.url.trim())
                }}
              >
                <input autoFocus spellCheck={false} placeholder="https://…" aria-label={L('ui.workspacePicture.imageAddress')} value={pic.url} onChange={(e) => pic.setUrl(e.target.value)} />
                <button className="btn" disabled={pic.busy || !pic.url.trim()}>{L('ui.workspacePicture.add')}</button>
              </form>
            )}
            <small>{L('ui.workspacePage.orDragOneHere')}</small>
          </div>
        )}
        <div className="ws-page__rows">
          {row(
            w.paused ? 'play' : 'pause',
            w.paused ? L('ui.workspacePage.teamIsPaused') : L('ui.workspacePage.pauseTheTeam'),
            w.paused ? L('ui.workspacePage.nothingRunsUntilYouResume') : L('ui.workspacePage.noAgentStartsUntilYouResume'),
            <button data-use="workspace_pause" className={`btn ${w.paused ? 'btn--primary' : ''}`} disabled={busy || !ready} onClick={() => void perform(() => api.setPaused(!w.paused, w.id))}>{w.paused ? L('ui.workspacePage.resume') : L('ui.workspacePage.pause')}</button>
          )}
          {row(
            'copy',
            L('ui.workspacePage.duplicate'),
            L('ui.workspacePage.anotherWithTheSameAgents'),
            <button className="btn" data-use="workspace_duplicate" disabled={busy || !ready} onClick={() => openDialog({ kind: 'workspaces', copy: w.id })}>{L('ui.workspacePage.duplicateIt')}</button>
          )}
          {row(
            'trash',
            L('ui.workspacePage.delete'),
            w.isDefault ? L('ui.workspacePage.theFirstOneStays') : L('ui.workspacePage.deletesWhatIsInIt'),
            w.isDefault ? undefined : <button className="btn ws-page__del" data-use="workspace_delete" disabled={busy} onClick={() => void perform(() => api.delete(w.id))}>{L('ui.workspacePage.deleteIt')}</button>
          )}
        </div>
      </div>
    </Modal>
  )
}
