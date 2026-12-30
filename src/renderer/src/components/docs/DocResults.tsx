// What the search finds as you type: the files with the matching words, in all folders or in one.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { DocHit, DocsTree } from '../../../../shared/docs'
import { call } from '../../rpc'
import { navigate, useStore } from '../../store'
import { message } from '../Invite'
import { ContextMenu, type MenuState } from '../Dialogs'
import { Icon } from '../ui'
import { useDocActions } from './DocActions'
import { DocRow, DocsError, DocsLoading, menuAt } from './doc-ui'
import { pathText } from './useDocs'

export function DocResults({ tree, query, folderId }: { tree: DocsTree; query: string; folderId?: string }): ReactNode {
  const [hits, setHits] = useState<DocHit[] | null>(null)
  const [error, setError] = useState('')
  const [again, setAgain] = useState(0)
  const seq = useRef(0)
  const rev = useStore((s) => s.docsRev)
  const actions = useDocActions(undefined, query)
  const [menu, setMenu] = useState<MenuState>(null)
  useEffect(() => {
    const mine = ++seq.current
    const t = setTimeout(() => {
      call('docSearch', { q: query, ...(folderId ? { folderId } : {}) }).then(
        (h) => mine === seq.current && (setHits(h.filter((x) => !x.doc.trashedAt)), setError('')),
        (e: unknown) => mine === seq.current && (setError(message(e)), setHits(null))
      )
    }, 250)
    return () => clearTimeout(t)
  }, [query, rev, again, folderId])
  useEffect(() => setHits(null), [query])

  const found = (): ReactNode => {
    if (error) return <DocsError title={L('ui.docs.docResults.iCouldntSearchRightNow')} text={error} onRetry={() => (setError(''), setAgain((n) => n + 1))} />
    if (!hits) return <DocsLoading label={L('ui.docs.docResults.searching')} />
    if (!hits.length)
      return (
        <div className="dc-state">
          <Icon name="search" size={22} />
          <p className="dc-state__title">{L('ui.docs.docResults.iFoundNoFileWithQuery', { query })}</p>
          <p>{L('ui.docs.docResults.tryAnotherWordOrPartOfThe')}</p>
        </div>
      )
    return (
      <>
        <h2 className="dc-eyebrow">{hits.length === 1 ? L('ui.docs.docResults.n1File') : L('ui.docs.docResults.hitscountFiles', { hitsCount: hits.length })}</h2>
        <div className="dc-list">
          {hits.map(({ doc, snippet }) => (
            <DocRow key={doc.id} doc={doc} snippet={snippet} folderPath={pathText(tree, doc.folderId)} onOpen={() => navigate({ kind: 'documents', folder: doc.folderId, doc: doc.id })} onMenu={(e) => setMenu(menuAt(e, actions.items(doc, tree.can[doc.folderId] === 'edit', () => navigate({ kind: 'documents', folder: doc.folderId, doc: doc.id }))))} />
          ))}
        </div>
      </>
    )
  }
  // A change to any file starts the search over. The open menu and its windows stay meanwhile, with what was typed there.
  return (
    <>
      {found()}
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      {actions.dialogs}
    </>
  )
}
