// The trash of one folder: what was sent there, each with a way back. Kept small and out of the way.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { Doc } from '../../../../shared/docs'
import { call } from '../../rpc'
import { toast } from '../../store'
import { confirmDialog } from '../Dialogs'
import { message } from '../Invite'
import { DocRow } from './doc-ui'
import { newTurn } from './useDocs'

// `forGood`: this person may delete what is here for good (the owner or an admin; in a personal folder, its person).
export function DocTrash({ docs, may, forGood }: { docs: Doc[]; may: boolean; forGood: boolean }): ReactNode {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  if (!docs.length) return null
  const purge = async (d: Doc): Promise<void> => {
    newTurn()
    const ok = await confirmDialog({
      title: L('ui.docs.docTrash.deleteNameForGood', { name: d.name }),
      body: L('ui.docs.docTrash.fileAndItsOlderVersionsLeave'),
      confirm: L('ui.docs.docTrash.deleteForGood'),
      danger: true
    })
    if (!ok) return
    setBusy(d.id)
    call('docPurge', { id: d.id }).then(
      () => (toast(L('ui.docs.docTrash.nameWasDeletedForGood', { name: d.name })), setBusy(null)),
      (e: unknown) => (toast(`${L('ui.docs.docTrash.iCouldntDeleteIt')} ${message(e)}`.trim()), setBusy(null))
    )
  }
  const restore = (d: Doc): void => {
    setBusy(d.id)
    call('docRestore', { id: d.id }).then(
      () => (toast(L('ui.docs.docTrash.nameIsBackInTheFolder', { name: d.name })), setBusy(null)),
      (e: unknown) => (toast(`${L('ui.docs.docTrash.iCouldntBringItBack')} ${message(e)}`), setBusy(null))
    )
  }
  return (
    <section className="dc-trash">
      <button className="text-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? L('ui.docs.docTrash.hideTheTrash') : L('ui.docs.docTrash.trashDocscount', { docsCount: docs.length })}
      </button>
      {open && (
        <div className="dc-trash__list">
          {docs.map((d) => (
            <DocRow
              key={d.id}
              doc={d}
              trailing={
                may && (
                  <>
                    {forGood && (
                      <button className="btn btn--ghost btn--sm dc-trash__purge" disabled={busy === d.id} onClick={() => void purge(d)}>
                        {L('ui.docs.docTrash.deleteForGood')}
                      </button>
                    )}
                    <button className="btn btn--sm" disabled={busy === d.id} onClick={() => restore(d)}>
                      {L('ui.docs.docTrash.restore')}
                    </button>
                  </>
                )
              }
            />
          ))}
        </div>
      )}
    </section>
  )
}
