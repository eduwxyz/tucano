// A folder as Leve shows it with a team: its name, how much is in it, and who sees it in a few words
// with a small lock (or people, when the whole company does). Whoever may change that gets the words as
// a button, which opens "Quem entra".
import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import { effectiveAccess } from '../../../../../shared/doc-access'
import type { DocFolder, DocsTree } from '../../../../../shared/docs'
import { amAdmin, navigate, useStore } from '../../../store'
import { countIn, folderColor } from '../../docs/useDocs'
import { Icon } from '../../ui'
import { areasOf, folderWho, type FolderWho } from './shared-data'

// Who sees each folder of the tree, in Leve's words.
export function useFolderWho(tree: DocsTree | null): (folderId: string) => FolderWho {
  const people = useStore((s) => s.people)
  const agents = useStore((s) => s.agents)
  const me = useStore((s) => s.you)
  return useMemo(() => {
    const areas = areasOf(agents)
    return (folderId) => folderWho(tree?.folders ?? [], folderId, { me, people, areas })
  }, [tree, people, agents, me])
}

// Whether I may change who gets into a folder: whoever looks after the Tucano, and never a personal folder.
export function useMayShare(tree: DocsTree | null): (folderId: string) => boolean {
  const admin = useStore(amAdmin)
  return (folderId) => admin && !!tree && tree.folders.some((f) => f.id === folderId) && !effectiveAccess(tree.folders, folderId).privateTo
}

// The words with their icon: a button when `onAccess` is given.
export function FolderWhoChip({ who, name, onAccess }: { who: FolderWho; name: string; onAccess?: () => void }): ReactNode {
  const body = (
    <>
      <Icon name={who.open ? 'users' : 'lock'} size={13} /> {who.text}
    </>
  )
  return onAccess ? (
    <button type="button" className="lvt-who lvt-who--go" aria-label={L(`Quem entra em ${name}: ${who.text}`, `Who gets into ${name}: ${who.text}`)} onClick={onAccess}>
      {body}
    </button>
  ) : (
    <span className="lvt-who">{body}</span>
  )
}

const files = (n: number): string => (n === 1 ? L('1 arquivo', '1 file') : L(`${n} arquivos`, `${n} files`))

export function FolderCard({ tree, folder, who, onAccess }: { tree: DocsTree; folder: DocFolder; who: FolderWho; onAccess?: () => void }): ReactNode {
  return (
    <div className="lv-card lvt-fcard">
      <button type="button" className="lvt-fcard__open" onClick={() => navigate({ kind: 'documents', folder: folder.id })}>
        <span className="lv-folder__icon" style={{ '--fc': folderColor(tree, folder.id) } as CSSProperties}>
          <Icon name="folder" size={18} />
        </span>
        <span className="lv-folder__text">
          <strong>{folder.name}</strong>
          <span>{files(countIn(tree, folder.id))}</span>
        </span>
      </button>
      <FolderWhoChip who={who} name={folder.name} onAccess={onAccess} />
      {who.own && <span className="lvt-fcard__note">{L('Nem quem cuida do Tucano vê.', 'Not even who looks after Tucano sees it.')}</span>}
      {who.approval && <span className="lvt-fcard__note">{L('Pede aprovação: o que um colega guarda aqui espera um sim.', 'Asks for approval: what a colleague keeps here waits for a yes.')}</span>}
    </div>
  )
}
