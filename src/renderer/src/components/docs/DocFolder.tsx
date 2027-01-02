// One folder: where it is, who sees it, what it is for (its rule), the folders in it and the files.
// Drop files anywhere on it to keep them here.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { approvalNeeded, effectiveAccess } from '../../../../shared/doc-access'
import type { DocFolder, DocsTree } from '../../../../shared/docs'
import { call } from '../../rpc'
import { amAdmin, getState, navigate, toast, useStore } from '../../store'
import { message } from '../Invite'
import { confirmDialog, ContextMenu, type MenuItem, type MenuState } from '../Dialogs'
import { Modal } from '../Modal'
import { Icon } from '../ui'
import { DocAccessDialog } from './DocAccess'
import { AskAnswer, SearchBox, useAsk } from './DocAsk'
import { useDocActions } from './DocActions'
import { DocResults } from './DocResults'
import { DocTrash } from './DocTrash'
import { DocRow, NameDialog, Sending, menuAt } from './doc-ui'
import { ACCEPT, type useDocUpload } from './upload'
import { childFolders, countIn, docsIn, folderColor, folderOf, mayEdit, newTurn, trail, treeNow, type AccessWords } from './useDocs'

const isHere = (folderId: string): boolean => {
  const { view } = getState()
  return view?.kind === 'documents' && view.folder === folderId
}

export function DocFolderView({ tree, folder, words, upload }: { tree: DocsTree; folder: DocFolder; words: AccessWords; upload: ReturnType<typeof useDocUpload> }): ReactNode {
  const admin = useStore(amAdmin)
  const may = mayEdit(tree, folder.id)
  const [menu, setMenu] = useState<MenuState>(null)
  const [naming, setNaming] = useState(false)
  const [access, setAccess] = useState(false)
  // The name it has as the window to change it opens.
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dropping, setDropping] = useState(0)
  const [query, setQuery] = useState('')
  const asking = useAsk({ folderId: folder.id })
  const input = useRef<HTMLInputElement>(null)
  const subs = childFolders(tree, folder.id)
  const files = docsIn(tree, folder.id)
  const color = folderColor(tree, folder.id)
  const asks = approvalNeeded(tree.folders, folder.id)
  const search = query.trim()
  const actions = useDocActions(undefined, search)
  const path = trail(tree, folder.id)
  // What waits for this folder doesn't come up on another page.
  useLayoutEffect(() => () => void newTurn(), [])

  const keep = (list: File[]): void => {
    if (!may) return toast(L('ui.docs.docFolder.youCanOnlyReadThisFolder'))
    if (list.length) void upload.send(folder.id, folder.name, list, tree.forAll.includes(folder.id))
  }
  // The page never opens a dropped file itself, even when the person can only read here.
  const drop = {
    onDragEnter: (e: React.DragEvent) => may && e.dataTransfer.types.includes('Files') && setDropping((n) => n + 1),
    onDragLeave: () => may && setDropping((n) => Math.max(0, n - 1)),
    onDragOver: (e: React.DragEvent) => e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setDropping(0)
      if (!may) return toast(L('ui.docs.docFolder.youCanSeeThisFolderButNot'))
      keep([...e.dataTransfer.files])
    }
  }
  // Only a folder the person can change and that isn't a personal root gets the menu.
  const canMenu = may && !(folder.privateTo && !folder.parentId)
  // The open menu keeps its items from when it opened, and someone else may have renamed, filled, emptied, moved or
  // deleted the folder since: what is picked there goes by the last answer, or by the one on its way.
  // Undefined: there is nothing to do anymore. The folder is gone, which its own page says by itself, or the person can
  // only read it.
  const folderNow = async (isTurn = (): boolean => true): Promise<{ now: DocFolder; latest: DocsTree } | undefined> => {
    const latest = await treeNow()
    const now = folderOf(latest, folder.id)
    if (now && !mayEdit(latest, now.id)) {
      if (isTurn()) toast(L('ui.docs.docFolder.youCanOnlyReadThisFolder'))
      return undefined
    }
    if (!now && isTurn() && !isHere(folder.id)) toast(L('ui.docs.documents.thatFileOrFolderIsntHere'))
    return now && { now, latest }
  }
  // The same for what opens a window, in its turn.
  const folderToOpen = async (): ReturnType<typeof folderNow> => {
    const isTurn = newTurn()
    const there = await folderNow(isTurn)
    return isTurn() ? there : undefined
  }
  const renameFolder = async (): Promise<void> => {
    try {
      const there = await folderToOpen()
      if (there) setRenaming(there.now.name)
    } catch (e) {
      toast(`${L('ui.docs.docUi.iCouldntOpenYourDocuments')} ${message(e)}`.trim())
    }
  }
  const removeFolder = async (): Promise<void> => {
    try {
      const there = await folderToOpen()
      if (!there) return
      const { now, latest } = there
      if (docsIn(latest, now.id).length || childFolders(latest, now.id).length) {
        toast(L('ui.docs.docFolder.emptyTheFolderBeforeDeleting'))
        return
      }
      if (!(await confirmDialog({ title: L('ui.docs.docFolder.deleteTheFolderName', { name: now.name }), confirm: L('ui.docs.docFolder.deleteFolder'), danger: true }))) {
        return
      }
      await call('docFolderRemove', { id: now.id })
      toast(L('ui.docs.docFolder.folderDeleted'))
      navigate(now.parentId ? { kind: 'documents', folder: now.parentId } : { kind: 'documents' })
    } catch (e) {
      toast(`${L('ui.docs.docFolder.iCouldntDeleteTheFolder')} ${message(e)}`.trim())
    }
  }
  // Owner and admins: a folder asks for approval of what the agents keep in it. When a folder above already asks,
  // this one follows it (even if it is set here too), so there is nothing to switch here.
  const fromAbove = (now: DocsTree): boolean => {
    const seen = new Set<string>()
    for (let id = folderOf(now, folder.id)?.parentId ?? null; id && !seen.has(id); ) {
      seen.add(id)
      const f = now.folders.find((x) => x.id === id)
      if (!f || f.privateTo) return false
      if (f.needsApproval) return true
      id = f.parentId
    }
    return false
  }
  const switchApproval = async (on: boolean): Promise<void> => {
    try {
      const there = await folderNow()
      if (!there) return
      const { now, latest } = there
      const above = fromAbove(latest)
      await call('docFolderSave', { id: now.id, parentId: now.parentId, name: now.name, rule: now.rule, needsApproval: on })
      // A folder above began to ask while the menu was open: it is still asked here, and the page says where from.
      if (!on && above) {
        return
      }
      toast(on ? L('ui.docs.docFolder.doneWhatAgentsSaveHereNow') : L('ui.docs.docFolder.doneWhatAgentsSaveHereNo'))
    } catch (e) {
      toast(`${L('ui.docs.docFolder.iCouldntChangeThat')} ${message(e)}`.trim())
    }
  }
  const approvalItem = (): MenuItem[] => {
    if (!admin || folder.privateTo || fromAbove(tree)) return []
    const on = folder.needsApproval
    return [
      {
        label: on ? L('ui.docs.docFolder.stopAskingForApproval') : L('ui.docs.docFolder.askForApprovalInThisFolder'),
        icon: 'check' as const,
        onClick: () => { void switchApproval(!on) }
      }
    ]
  }
  const open = (id: string): void => navigate({ kind: 'documents', folder: folder.id, doc: id })
  const newFolder = async (name: string): Promise<void> => {
    const f = await call('docFolderSave', { parentId: folder.id, name, rule: '' })
    toast(L('ui.docs.docFolder.folderCreated'))
    navigate({ kind: 'documents', folder: f.id })
  }

  return (
    <div className="dc-page dc-dropzone" {...drop}>
      <div className="dc-page__inner">
        <nav className="dc-crumbs" aria-label={L('ui.docs.docFolder.whereYouAre')}>
          <button onClick={() => navigate({ kind: 'documents' })}>{L('ui.docs.docFolder.documents')}</button>
          {path.map((f, i) => (
            <span key={f.id} className="dc-crumbs__step">
              <Icon name="chevron" size={12} />
              {i === path.length - 1 ? <b>{f.name}</b> : <button onClick={() => navigate({ kind: 'documents', folder: f.id })}>{f.name}</button>}
            </span>
          ))}
        </nav>

        <div className="dc-fhead">
          <span className="dc-folder__ico dc-folder__ico--lg" style={{ ['--c' as string]: color }}>
            <Icon name={folder.privateTo ? 'lock' : 'folder'} size={18} />
          </span>
          <h3>{folder.name}</h3>
          <button className="btn btn--sm btn--ghost" onClick={() => (newTurn(), setAccess(true))} title={L('ui.docs.docFolder.whoSeesThisFolder')}>
            <Icon name="lock" size={13} /> {words.short(folder.id)}
          </button>
          {may ? (
            <button className="btn btn--sm btn--primary" onClick={(e) => setMenu(menuAt(e, [{ label: L('ui.docs.docFolder.newFolderInHere'), icon: 'folder' as const, onClick: () => (newTurn(), setNaming(true)) }, { label: L('ui.docs.docFolder.sendAFile'), icon: 'clip' as const, onClick: () => input.current?.click() }]))}>
              <Icon name="plus" size={13} /> {L('ui.docs.docFolder.new')}
            </button>
          ) : (
            <span className="chip dc-chip">{L('ui.docs.docFolder.readOnly')}</span>
          )}
          {canMenu && (
            <button className="icon-btn" title={L('ui.docs.docFolder.moreFolderOptions')} aria-label={L('ui.docs.docFolder.moreFolderOptions')} onClick={(e) => setMenu(menuAt(e, [{ label: L('ui.docs.docFolder.renameFolder'), icon: 'edit' as const, onClick: () => { void renameFolder() } }, ...approvalItem(), { label: L('ui.docs.docFolder.deleteFolder'), icon: 'trash' as const, danger: true, onClick: () => { void removeFolder() } }]))}>
              <Icon name="more" size={16} />
            </button>
          )}
        </div>

        <RuleLine folder={folder} may={may} />
        {asks && (
          <p className="dc-approval-line">
            <Icon name="check" size={13} /> {L('ui.docs.docFolder.whatAgentsSaveHereWaitsFor')}
            {!folder.needsApproval && <em> {L('ui.docs.docFolder.comesFromTheFolderAbove')}</em>}
          </p>
        )}
        <div className="dc-folder-ask">
          <SearchBox
            value={query}
            onChange={(v) => (setQuery(v), asking.clear())}
            onAsk={() => asking.ask(query)}
            busy={asking.state.status === 'busy'}
            placeholder={L('ui.docs.docFolder.findOrAskSomethingInName', { name: folder.name })}
            label={L('ui.docs.docFolder.findOrAskInThisFolder')}
          />
        </div>
        <Sending upload={upload} folderId={folder.id} />
        {search && (
          <>
            <AskAnswer asking={asking} tree={tree} />
            {!asking.answering && <DocResults tree={tree} query={search} folderId={folder.id} />}
          </>
        )}

        {!search && subs.length > 0 && (
          <div className="dc-subs">
            {subs.map((f) => {
              const n = countIn(tree, f.id)
              return (
                <button key={f.id} className="dc-sub" style={{ ['--c' as string]: folderColor(tree, f.id) }} onClick={() => navigate({ kind: 'documents', folder: f.id })}>
                  <Icon name="folder" size={15} />
                  <span>{f.name}</span>
                  <em>{n}</em>
                </button>
              )
            })}
          </div>
        )}

        {search ? null : files.length > 0 ? (
          <>
            <h2 className="dc-eyebrow">{files.length === 1 ? L('ui.docs.docFolder.n1File') : L('ui.docs.docFolder.filescountFiles', { filesCount: files.length })}</h2>
            <div className="dc-list">
              {files.map((d) => (
                <DocRow key={d.id} doc={d} onOpen={() => open(d.id)} onMenu={(e) => setMenu(menuAt(e, actions.items(d, may, () => open(d.id))))} />
              ))}
            </div>
          </>
        ) : (
          subs.length === 0 &&
          !upload.sending.some((s) => s.folderId === folder.id) && (
            <div className="dc-empty dc-empty--folder">
              <span className="dc-empty__ico">
                <Icon name="clip" size={22} />
              </span>
              <h2>{may ? L('ui.docs.docFolder.thisFolderIsEmpty') : L('ui.docs.docFolder.noFilesHereYet')}</h2>
              {may && <p>{L('ui.docs.docFolder.dragFilesInHereOrPickThem')}</p>}
              {may && (
                <div className="dc-empty__actions">
                  <button className="btn btn--primary" onClick={() => input.current?.click()}>
                    <Icon name="clip" size={14} /> {L('ui.docs.docFolder.sendAFile')}
                  </button>
                </div>
              )}
            </div>
          )
        )}

        {!search && <DocTrash docs={docsIn(tree, folder.id, true)} may={may} forGood={admin || !!effectiveAccess(tree.folders, folder.id).privateTo} />}
      </div>

      {dropping > 0 && (
        <div className="dc-drop">
          <Icon name="down" size={22} />
          <strong>{L('ui.docs.docFolder.dropToKeepInName', { name: folder.name })}</strong>
        </div>
      )}
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      <input ref={input} type="file" multiple hidden accept={ACCEPT} onClick={() => void newTurn()} onChange={(e) => (keep([...(e.target.files ?? [])]), (e.target.value = ''))} />
      {actions.dialogs}
      {naming && <NameDialog title={L('ui.docs.docFolder.newFolderInName', { name: folder.name })} label={L('ui.docs.docFolder.folderName')} confirm={L('ui.docs.docFolder.createFolder')} onSubmit={newFolder} onClose={() => setNaming(false)} />}
      {renaming !== null && (
        <NameDialog
          title={L('ui.docs.docFolder.renameFolder')}
          label={L('ui.docs.docFolder.folderName')}
          initial={renaming}
          confirm={L('ui.docs.docFolder.rename')}
          onSubmit={async (name) => {
            // Where it is and its rule go with the name, as they are now: older ones would undo what someone else just changed.
            const now = folderOf(await treeNow(), folder.id)
            if (!now) throw new Error(L('ui.docs.documents.thatFileOrFolderIsntHere'))
            // No access in the save: the folder keeps who sees it.
            await call('docFolderSave', { id: now.id, parentId: now.parentId, name, rule: now.rule })
            toast(L('ui.docs.docFolder.renamed'))
          }}
          onClose={() => setRenaming(null)}
        />
      )}
      {access && (admin ? <DocAccessDialog folder={folder} tree={tree} onClose={() => setAccess(false)} /> : <AccessInfo folder={folder} words={words} onClose={() => setAccess(false)} />)}
    </div>
  )
}

// For everyone who isn't an admin: who sees the folder, no buttons to change it.
function AccessInfo({ folder, words, onClose }: { folder: DocFolder; words: AccessWords; onClose: () => void }): ReactNode {
  return (
    <Modal usage="document" title={L('ui.docs.docFolder.whoSeesName', { name: folder.name })} onClose={onClose}>
      <p className="modal__lead">{words.long(folder.id)}</p>
      {!folder.privateTo && <p className="small muted">{L('ui.docs.docFolder.whoeverRunsTucanoCanChange')}</p>}
      <footer className="modal__foot">
        <span className="grow" />
        <button className="btn btn--primary btn--sm" onClick={onClose}>
          {L('ui.docs.docFolder.gotIt')}
        </button>
      </footer>
    </Modal>
  )
}

// ---------- the rule ----------

// The folder's rule is one line; "ver tudo" opens it. Whoever may write here may change it: the agents read it
// before they keep a file in this folder.
function RuleLine({ folder, may }: { folder: DocFolder; may: boolean }): ReactNode {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(folder.rule)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const rule = folder.rule.trim()
  const save = (): void => {
    setBusy(true)
    call('docFolderSave', { id: folder.id, parentId: folder.parentId, name: folder.name, rule: text.trim() }).then(
      () => (toast(L('ui.docs.docFolder.ruleSaved')), setEditing(false), setBusy(false)),
      (e: unknown) => (setError(message(e)), setBusy(false))
    )
  }
  if (editing)
    return (
      <div className="dc-rule is-editing">
        <label>
          <span className="dc-rule__title">{L('ui.docs.docFolder.folderRule')}</span>
          <textarea
            autoFocus
            rows={4}
            maxLength={5000}
            value={text}
            placeholder={L('ui.docs.docFolder.eGSignedContractsNameWith')}
            onChange={(e) => (setText(e.target.value), setError(''))}
            onKeyDown={(e) => {
              if (e.key === 'Escape') (setEditing(false), setText(folder.rule), setError(''))
              else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !busy && text.trim() !== rule) save()
            }}
          />
        </label>
        <p className="small muted">{L('ui.docs.docFolder.agentsReadThisRuleBefore')}</p>
        {error && <p className="note note--error">{error}</p>}
        <div className="dc-rule__actions">
          <button className="btn btn--sm" onClick={() => (setEditing(false), setText(folder.rule), setError(''))}>
            {L('ui.docs.docFolder.cancel')}
          </button>
          <button className="btn btn--sm btn--primary" disabled={busy || text.trim() === rule} onClick={save}>
            {busy ? L('ui.docs.docFolder.saving') : L('ui.docs.docFolder.save')}
          </button>
        </div>
      </div>
    )
  if (!rule)
    return may ? (
      <button className="dc-rule dc-rule--empty" onClick={() => (setText(''), setEditing(true))}>
        <Icon name="spark" size={15} /> {L('ui.docs.docFolder.writeThisFoldersRule')}
      </button>
    ) : null
  const long = rule.includes('\n') || rule.length > 110
  return (
    <details className="dc-rule">
      <summary>
        <Icon name="spark" size={15} />
        <span>
          <b>{L('ui.docs.docFolder.folderRule2')}</b> {rule.split('\n')[0]}
        </span>
        {long && <em>{L('ui.docs.docFolder.seeAll')}</em>}
      </summary>
      <div className="dc-rule__full">
        <p>{rule}</p>
        {may && (
          <button className="text-btn" onClick={() => (setText(folder.rule), setEditing(true))}>
            <Icon name="edit" size={12} /> {L('ui.docs.docFolder.changeTheRule')}
          </button>
        )}
      </div>
    </details>
  )
}
