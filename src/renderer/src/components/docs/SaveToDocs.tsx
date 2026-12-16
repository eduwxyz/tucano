// In the chat's side panel: show is the conversation's, keep is the team's. A file an agent showed can
// be kept in Documentos from here; once kept, the panel says so and opens it there.
import { useState, type ReactNode } from 'react'
import { acceptsDoc } from '../../../../shared/docs'
import { L } from '../../../../shared/lang'
import { call } from '../../rpc'
import { navigate, toast, useStore, type Artifact } from '../../store'
import { Icon } from '../ui'
import { FolderPicker, suggestFolder } from './doc-ui'
import { pathText, useDocs, useSavedArtifacts } from './useDocs'

export function SaveToDocs({ artifact }: { artifact: Artifact }): ReactNode {
  const saved = useSavedArtifacts()[artifact.id]
  const { tree } = useDocs()
  const agents = useStore((s) => s.agents)
  const you = useStore((s) => s.you)
  const [picking, setPicking] = useState(false)
  if (!acceptsDoc(artifact.name)) return null // a video or a file Documentos doesn't take stays in the chat

  if (saved)
    return (
      <>
        <span className="chip chip--ok dc-saved">
          <Icon name="check" size={12} /> {L('ui.docs.saveToDocs.kept')}
        </span>
        <button className="btn btn--sm" onClick={() => navigate({ kind: 'documents', folder: saved.folderId, doc: saved.docId })}>
          {L('ui.docs.saveToDocs.openInDocuments')}
        </button>
      </>
    )
  return (
    <>
      <button className="btn btn--sm btn--primary" title={L('ui.docs.saveToDocs.keepInDocuments')} aria-label={L('ui.docs.saveToDocs.keepInDocuments')} onClick={() => setPicking(true)}>
        <Icon name="folder" size={13} /> {L('ui.docs.saveToDocs.keepInDocuments')}
      </button>
      {picking && (
        <FolderPicker
          title={L('ui.docs.saveToDocs.keepInWhichFolder')}
          confirm={L('ui.docs.saveToDocs.keepHere')}
          suggest={tree ? suggestFolder(tree, { agents, you }, artifact.agentId) : null}
          onPick={async (folderId) => {
            const doc = await call('docSaveArtifact', { artifactId: artifact.id, folderId })
            const where = tree ? pathText(tree, folderId) : ''
            toast(where ? L('ui.docs.saveToDocs.keptInWhere', { where }) : L('ui.docs.saveToDocs.keptInDocuments'), { label: L('ui.docs.saveToDocs.open'), run: () => navigate({ kind: 'documents', folder: doc.folderId, doc: doc.id }) })
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  )
}
