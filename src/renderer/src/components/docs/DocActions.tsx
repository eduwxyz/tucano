// What a person does with one file: open, download, rename, move, send to the trash. The same menu in
// a folder's row and at the top of an open document; the windows it opens live here too.
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { docUrl, type Doc, type DocsTree } from '../../../../shared/docs'
import { call } from '../../rpc'
import { navigate, toast } from '../../store'
import { message } from '../Invite'
import type { MenuItem } from '../Dialogs'
import { FolderPicker, NameDialog } from './doc-ui'
import { liveDocs, mayEdit, newTurn, pathText, treeNow, useDocs } from './useDocs'

// Down to the computer. (The file itself is served at docUrl; the browser or the app saves it.)
export function downloadDoc(doc: Pick<Doc, 'id' | 'name'>): void {
  const a = document.createElement('a')
  a.href = docUrl(doc)
  a.download = doc.name
  a.click()
  toast(L('ui.docs.docActions.downloadingName', { name: doc.name }))
}

// A document sent on to the wiki, from where it already is: the curator reads it and writes it into the
// pages, as with a file dropped there. Only from a folder everyone sees (the server checks; `forAll` is
// the same answer, known here, so the reason is said without a round trip).
export function sendToWiki(doc: Pick<Doc, 'id' | 'name' | 'status'>, forAll: boolean): void {
  if (!forAll) return toast(L('ui.docs.docActions.onlyADocumentTheWholeTeam'))
  if (doc.status === 'review' || doc.status === 'draft') return toast(L('ui.docs.docActions.thisDocumentIsStillWaiting'))
  call('docToWiki', { id: doc.id }).then(
    () => toast(L('ui.docs.docActions.curatorIsReadingNameAndWill', { name: doc.name }), { label: L('ui.docs.docActions.openTheWiki'), run: () => navigate({ kind: 'wiki' }) }),
    (e: unknown) => toast(`${L('ui.docs.docActions.iCouldntSendItToTheWiki')} ${message(e)}`.trim())
  )
}

const extOf = (name: string): string => (name.lastIndexOf('.') > 0 ? name.slice(name.lastIndexOf('.')) : '')

const fileToWiki = (doc: Doc, tree: DocsTree): void => {
  sendToWiki(doc, tree.forAll.includes(doc.folderId))
}

// How many times what waits for a file was given up: the person left where the file was, searched for something else
// or sent one to the trash. What waits for a folder goes on.
let givenUp = 0

// `search`: the words in the search of its page, which is the same page while they change.
export function useDocActions(onGone?: (doc: Doc) => void, search?: string): { items: (doc: Doc, may: boolean, open?: () => void) => MenuItem[]; dialogs: ReactNode } {
  const { tree } = useDocs()
  const [renaming, setRenaming] = useState<Doc | null>(null)
  const [moving, setMoving] = useState<Doc | null>(null)

  // Another search, or another page: no window of the one before.
  useLayoutEffect(() => () => void givenUp++, [search])

  const trash = (doc: Doc): void => {
    givenUp++
    call('docTrash', { id: doc.id }).then(
      () => {
        toast(L('ui.docs.docActions.nameWentToTheTrash', { name: doc.name }), {
          label: L('ui.docs.docActions.undo'),
          run: () =>
            void call('docRestore', { id: doc.id }).then(
              () => toast(L('ui.docs.docActions.fileBack')),
              (e: unknown) => toast(`${L('ui.docs.docActions.iCouldntBringItBack')} ${message(e)}`.trim())
            )
        })
        onGone?.(doc)
      },
      (e: unknown) => toast(`${L('ui.docs.docActions.iCouldntSendItToTheTrash')} ${message(e)}`.trim())
    )
  }

  // The open menu keeps the file from when it opened, and someone else may have renamed it, moved it, deleted it or
  // sent another version since: what opens a window or goes to the wiki goes by the last answer, or by the one on its
  // way. Downloading it and sending it to the trash only need which file it is.
  const withFileNow = async (doc: Doc, act: (now: Doc, latest: DocsTree) => void, needs: 'view' | 'edit' = 'edit'): Promise<void> => {
    // What opens no window is done all the same, whatever the person does next.
    const isLast = needs === 'edit' ? newTurn() : undefined
    const before = givenUp
    let latest: DocsTree
    try {
      latest = await treeNow()
    } catch (e) {
      return toast(`${L('ui.docs.docUi.iCouldntOpenYourDocuments')} ${message(e)}`.trim())
    }
    if (isLast && (!isLast() || givenUp !== before)) {
      return
    }
    const now = liveDocs(latest).find((d) => d.id === doc.id)
    if (!now) {
      toast(L('ui.docs.documents.thatFileOrFolderIsntHere'))
    } else if (needs === 'view' || mayEdit(latest, now.folderId)) {
      act(now, latest)
    } else {
      toast(L('ui.docs.docFolder.youCanOnlyReadThisFolder'))
    }
  }

  const items = (doc: Doc, may: boolean, open?: () => void): MenuItem[] => [
    ...(open ? ([{ label: L('ui.docs.docActions.open'), icon: 'eye', onClick: open }] as MenuItem[]) : []),
    { label: L('ui.docs.docActions.download'), icon: 'down', onClick: () => downloadDoc(doc) },
    ...(doc.trashedAt ? [] : ([{ label: L('ui.docs.docActions.sendToTheWiki'), icon: 'book', onClick: () => void withFileNow(doc, fileToWiki, 'view') }] as MenuItem[])),
    ...(may
      ? ([
          { label: L('ui.docs.docActions.rename'), icon: 'edit', onClick: () => void withFileNow(doc, setRenaming) },
          { label: L('ui.docs.docActions.moveToAnotherFolder'), icon: 'folder', onClick: () => void withFileNow(doc, setMoving) },
          'separator',
          { label: L('ui.docs.docActions.sendToTheTrash'), icon: 'trash', danger: true, onClick: () => trash(doc) }
        ] as MenuItem[])
      : [])
  ]

  const dialogs = (
    <>
      {renaming && (
        <NameDialog
          title={L('ui.docs.docActions.renameFile')}
          label={L('ui.docs.docActions.newName')}
          initial={renaming.name.slice(0, renaming.name.length - extOf(renaming.name).length)}
          confirm={L('ui.docs.docActions.rename')}
          onSubmit={async (name) => {
            const ext = extOf(renaming.name)
            await call('docRename', { id: renaming.id, name: ext && name.toLowerCase().endsWith(ext.toLowerCase()) ? name : name + ext })
            toast(L('ui.docs.docActions.renamed'))
          }}
          onClose={() => setRenaming(null)}
        />
      )}
      {moving && (
        <FolderPicker
          title={L('ui.docs.docActions.moveName', { name: moving.name })}
          confirm={L('ui.docs.docActions.moveHere')}
          current={moving.folderId}
          onPick={async (folderId) => {
            await call('docMove', { id: moving.id, folderId })
            toast(L('ui.docs.docActions.movedToTheFolder', { pathText: tree ? pathText(tree, folderId) : L('ui.docs.docActions.folder'), hasTree: !!tree, pathText2: tree ? pathText(tree, folderId) : undefined }))
          }}
          onClose={() => setMoving(null)}
        />
      )}
    </>
  )
  return { items, dialogs }
}
