// The workspace's own picture: a thumbnail in Manage workspaces, the window that sets it, and what saves
// it, which the workspace's own window (WorkspacePage.tsx) uses too. A
// picked or pasted bitmap goes through the connector's own shrink-and-check path, so a workspace tile
// and a connector tile hold the same small, safe picture. A remote address is kept as an address.
import { useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { WorkspaceSummary } from '../../../shared/workspaces'
import { iconFromFile, imageFromClipboard } from '../connector-icon'
import { toast } from '../store'
import { Icon } from './ui'
import { Modal } from './Modal'

type Subject = Pick<WorkspaceSummary, 'id' | 'name' | 'picture'>

// The edit glyph rides on the thumbnail itself: one 40 px button for a mouse or a keyboard, with no
// new gray rectangle on the row's existing buttons.
export function WorkspaceThumbnail({ workspace, onEdit }: { workspace: Subject; onEdit: () => void }): ReactNode {
  const label = L('ui.workspacePicture.changePictureForName', { name: workspace.name })
  return (
    <button type="button" className="workspace-manager__pic" title={label} aria-label={label} onClick={onEdit}>
      {workspace.picture
        ? <img src={workspace.picture} alt="" />
        : <span className="workspace-manager__pic-empty" aria-hidden><Icon name="image" size={18} /></span>}
      <span className="workspace-manager__pic-edit" aria-hidden><Icon name="edit" size={15} /></span>
    </button>
  )
}

// Saving a workspace's picture, however it comes: picked, pasted, dropped or by its address.
export function useWorkspacePictureSave(workspace: Subject): {
  picture: string
  url: string
  setUrl: (url: string) => void
  busy: boolean
  save: (value: Promise<string> | string) => Promise<boolean>
  pasted: (file: File | null) => void
  notice: (e: unknown) => void
} {
  const api = window.tucano.workspaces
  const [picture, setPicture] = useState(workspace.picture ?? '')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  // The connector picker says why a picture failed in a toast: the window stays open with the old
  // picture and whatever address was typed, so nothing is lost while the person reads the reason.
  // A main-process error arrives with Electron's `Error invoking remote method …` wrapper; the person
  // needs the reason, not the transport it came on.
  const notice = (e: unknown): void => {
    const raw = e instanceof Error && e.message ? e.message : ''
    const reason = raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/, '')
    toast(reason || L('ui.workspacePicture.iCouldntUseThatImage'))
  }
  const save = async (value: Promise<string> | string): Promise<boolean> => {
    if (!api) return false
    setBusy(true)
    try {
      const next = await value
      await api.setPicture(workspace.id, next)
      setPicture(next)
      if (!next.startsWith('data:')) setUrl('')
      return true
    } catch (e) {
      notice(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  const pasted = (file: File | null): void => {
    if (!file) return notice(L('ui.workspacePicture.thereIsNoImageOnTheClipboard'))
    void save(iconFromFile(file))
  }
  return { picture, url, setUrl, busy, save, pasted, notice }
}

// The picture in a paste, when there is one.
export const pastedImage = (e: React.ClipboardEvent): File | null => [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile?.() ?? null

export const PICTURES = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'

export function WorkspacePictureModal({ workspace, onClose }: { workspace: Subject; onClose: () => void }): ReactNode {
  const { picture, url, setUrl, busy, save, pasted, notice } = useWorkspacePictureSave(workspace)
  const file = useRef<HTMLInputElement>(null)
  return (
    <Modal usage="workspace_picture" title={L('ui.workspacePicture.workspacePicture')} onClose={onClose} className="workspace-picture">
      <div
        className="workspace-picture__body"
        onPaste={(e) => {
          const dropped = pastedImage(e)
          if (dropped) {
            e.preventDefault()
            pasted(dropped)
          }
        }}
      >
        <div className="workspace-picture__placeholder">
          {picture
            ? <img src={picture} alt={L('ui.workspacePicture.nameSPicture', { name: workspace.name })} />
            : <>
              <Icon name="image" size={28} />
              <span className="muted small">{L('ui.workspacePicture.noPictureYet')}</span>
            </>}
        </div>
        <label className="field">
          <span className="field__label">{L('ui.workspacePicture.imageAddress')}</span>
          <div className="workspace-picture__url-row">
            <input className="workspace-picture__url" type="text" value={url} spellCheck={false} placeholder="https://…" aria-label={L('ui.workspacePicture.imageAddress')} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && url.trim() && !busy) { e.preventDefault(); void save(url.trim()) } }} />
            <button type="button" className="btn btn--sm" disabled={busy || !url.trim()} onClick={() => void save(url.trim())}>{L('ui.workspacePicture.add')}</button>
          </div>
        </label>
        <div className="workspace-picture__actions">
          <input
            ref={file}
            className="workspace-picture__file"
            type="file"
            accept={PICTURES}
            hidden
            onChange={(e) => {
              const picked = e.target.files?.[0]
              e.target.value = '' // the same file again still counts as a choice
              if (picked) void save(iconFromFile(picked))
            }}
          />
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => file.current?.click()}>{L('ui.workspacePicture.chooseImage')}</button>
          <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void imageFromClipboard().then(pasted, notice)}>{L('ui.workspacePicture.pasteImage')}</button>
          {picture && <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void save('')}>{L('ui.workspacePicture.useTheDefault')}</button>}
        </div>
        <p className="small muted">{L('ui.workspacePicture.pngJpegWebpGifOrSvgPicked')}</p>
      </div>
    </Modal>
  )
}
