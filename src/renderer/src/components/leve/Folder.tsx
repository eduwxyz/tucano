// Meus arquivos, inside: one folder, one file and a search, as Leve shows them. The same files and
// folders as Documentos, without its access levels, rules editor, versions or menus: what is in a
// folder and who kept it, the file itself with Baixar, and a search that answers when asked a question.
// With a team, a folder says who sees it, and whoever looks after the Tucano gets "Quem entra" on it.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { docUrl, type Doc, type DocFolder, type DocHit, type DocsTree } from '../../../../shared/docs'
import { call } from '../../rpc'
import { navigate, teamMode, useStore } from '../../store'
import { FileViewer } from '../FileViewer'
import { message } from '../Invite'
import { askable, useAsk } from '../docs/DocAsk'
import { downloadDoc } from '../docs/DocActions'
import { DocStatusBanner } from '../docs/DocStatus'
import { FileBadge } from '../docs/doc-ui'
import { ACCEPT, useDocUpload } from '../docs/upload'
import { childFolders, countIn, docsIn, folderColor, folderOf, kindWords, mayEdit, pathText, useActors, useDocs } from '../docs/useDocs'
import { Icon } from '../ui'
import { useNow } from './hooks'
import { ago } from './leve-data'
import { Back } from './Leve'
import { FolderAccessSheet } from './team/FolderAccess'
import { FolderCard, FolderWhoChip, useFolderWho, useMayShare } from './team/FolderCard'

const files = (n: number): string => (n === 1 ? L('ui.leve.folder.n1File') : L('ui.leve.folder.nFiles', { n }))

// The way back to the files page, by the name it has: "Meus arquivos" alone, "Arquivos" with a team.
const useFilesName = (): string => (useStore(teamMode) ? L('ui.leve.folder.files') : L('ui.leve.folder.myFiles'))

// A folder or a file, from the view; gone or not seen any more: back to Meus arquivos, with a word.
export function LeveDocs({ folderId, docId }: { folderId?: string; docId?: string }): ReactNode {
  const { tree, loading, error, retry } = useDocs()
  const home = useFilesName()
  if (!tree)
    return (
      <div className="lv-page">
        <Back to={{ kind: 'arquivos' }} label={home} />
        {loading ? (
          <p className="lv-calm">{L('ui.leve.folder.opening')}</p>
        ) : (
          <p className="lv-calm">
            {L('ui.leve.folder.iCouldntOpenYourFiles')} {error}{' '}
            <button className="lv-link" onClick={retry}>
              {L('ui.leve.folder.tryAgain')}
            </button>
          </p>
        )}
      </div>
    )
  const doc = docId ? tree.docs.find((d) => d.id === docId && !d.trashedAt) : undefined
  // An open file brings its own folder: after a move, the page follows the file.
  const folder = folderOf(tree, doc?.folderId ?? folderId)
  if (doc && folder) return <LeveDoc key={doc.id} tree={tree} doc={doc} folder={folder} />
  if (folder && !docId) return <LeveFolder key={folder.id} tree={tree} folder={folder} />
  return (
    <div className="lv-page">
      <Back to={{ kind: 'arquivos' }} label={home} />
      <p className="lv-calm">{L('ui.leve.folder.thatFileOrFolderIsntHere')}</p>
    </div>
  )
}

// ---------- one folder ----------

function LeveFolder({ tree, folder }: { tree: DocsTree; folder: DocFolder }): ReactNode {
  const now = useNow()
  const who = useActors()
  const upload = useDocUpload()
  const pick = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const parent = folderOf(tree, folder.parentId ?? undefined)
  const inside = childFolders(tree, folder.id)
  const docs = docsIn(tree, folder.id)
  const may = mayEdit(tree, folder.id)
  const home = useFilesName()
  const team = useStore(teamMode)
  const seenBy = useFolderWho(tree)
  const mayShare = useMayShare(tree)
  const [sharing, setSharing] = useState<DocFolder | null>(null)
  // Sent here, they stay here: the folder was chosen, so the Tuca doesn't sort them.
  const send = (list: File[]): void => {
    if (list.length) void upload.send(folder.id, folder.name, list)
  }
  return (
    <div
      className={`lv-page lv-drop lv-fold ${over ? 'is-over' : ''}`}
      onDragOver={(e) => {
        if (!may || ![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (may) send([...e.dataTransfer.files])
      }}
    >
      <Back to={parent ? { kind: 'documents', folder: parent.id } : { kind: 'arquivos' }} label={parent?.name ?? home} />
      <header className="lv-fold__head">
        <span className="lv-folder__icon lv-fold__icon" style={{ '--fc': folderColor(tree, folder.id) } as CSSProperties}>
          <Icon name="folder" size={22} />
        </span>
        <div className="grow">
          <h1 className="lv-title">{folder.name}</h1>
          <p className="lv-lead">{folder.rule.trim() || files(countIn(tree, folder.id))}</p>
          {team && (
            <p className="lvt-fold__who">
              <FolderWhoChip who={seenBy(folder.id)} name={folder.name} />
              {seenBy(folder.id).approval && <span>{L('ui.leve.folder.asksForApprovalWhatAColleague')}</span>}
            </p>
          )}
        </div>
        {team && mayShare(folder.id) && (
          <button className="lv-btn lv-btn--tall" onClick={() => setSharing(folder)}>
            <Icon name="lock" size={14} /> {L('ui.leve.folder.whoGetsIn')}
          </button>
        )}
        {may && (
          <button className="lv-btn lv-btn--tall" disabled={upload.sending.length > 0} onClick={() => pick.current?.click()}>
            {upload.sending.length ? L('ui.leve.folder.sending') : L('ui.leve.folder.sendAFile')}
          </button>
        )}
        <input
          ref={pick}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            const list = [...(e.target.files ?? [])]
            e.target.value = ''
            send(list)
          }}
        />
      </header>
      {upload.refused.map((r) => (
        <p key={r.key} className="lv-draft__error lv-fold__refused">
          {r.text}{' '}
          <button className="lv-link" onClick={() => upload.dismiss(r.key)}>
            {L('ui.leve.folder.ok')}
          </button>
        </p>
      ))}
      {inside.length > 0 && (
        <section className="lv-sec">
          <h2 className="lv-h2">{L('ui.leve.folder.folders')}</h2>
          {team ? (
            <div className="lvt-folders">
              {inside.map((f) => (
                <FolderCard key={f.id} tree={tree} folder={f} who={seenBy(f.id)} onAccess={mayShare(f.id) ? () => setSharing(f) : undefined} />
              ))}
            </div>
          ) : (
            <div className="lv-folders">
              {inside.map((f) => (
                <button key={f.id} className="lv-card lv-folder" onClick={() => navigate({ kind: 'documents', folder: f.id })}>
                  <span className="lv-folder__icon" style={{ '--fc': folderColor(tree, f.id) } as CSSProperties}>
                    <Icon name="folder" size={18} />
                  </span>
                  <span className="lv-folder__text">
                    <strong>{f.name}</strong>
                    <span>{files(countIn(tree, f.id))}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      <section className="lv-sec">
        {inside.length > 0 && <h2 className="lv-h2">{L('ui.leve.folder.files')}</h2>}
        {docs.length === 0 && upload.sending.length === 0 ? (
          <div className="lv-card lv-fold__empty">
            <p>{inside.length ? L('ui.leve.folder.noLooseFilesHereOnlyInThe') : L('ui.leve.folder.thisFolderIsEmpty')}</p>
            {may && <p className="lv-calm">{L('ui.leve.folder.dragAFileHereOrUseSendAFile')}</p>}
          </div>
        ) : (
          <div className="lv-list">
            {upload.sending.map((s) => (
              <div key={s.key} className="lv-file is-sending">
                <span className="dc-spinner" />
                <span className="lv-file__text">
                  <strong>{s.name}</strong>
                  <span className="lv-muted">{L('ui.leve.folder.sending')}</span>
                </span>
              </div>
            ))}
            {docs.map((d) => (
              <button key={d.id} className="lv-file" onClick={() => navigate({ kind: 'documents', folder: d.folderId, doc: d.id })}>
                <FileBadge kind={d.kind} size={32} />
                <span className="lv-file__text">
                  <strong>{d.name}</strong>
                  <span className="lv-muted">{d.summary.trim() ? firstSentence(d.summary) : L('ui.leve.folder.keptByName', { name: who(d.createdBy).name })}</span>
                </span>
                <span className="lv-file__when">{ago(d.updatedAt, now)}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      {sharing && <FolderAccessSheet folder={sharing} folders={tree.folders} onClose={() => setSharing(null)} />}
    </div>
  )
}

// A search snippet as plain words: no highlight marks, no markdown headings.
const plain = (snippet: string): string =>
  snippet
    .replace(/\*\*/g, '')
    .replace(/(^|\s)#+\s/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)

const firstSentence = (text: string): string => {
  const t = text.trim().split('\n')[0]!
  const end = t.search(/[.!?](\s|$)/)
  return (end > 0 ? t.slice(0, end + 1) : t).slice(0, 140)
}

// ---------- one file ----------

function LeveDoc({ tree, doc, folder }: { tree: DocsTree; doc: Doc; folder: DocFolder }): ReactNode {
  const now = useNow()
  const who = useActors()(doc.createdBy)
  const title = doc.name.replace(/\.[^.]+$/, '')
  const word = doc.kind === 'docx' || doc.kind === 'xlsx'
  return (
    <div className="lv-page lv-mid lv-doc">
      <Back to={{ kind: 'documents', folder: folder.id }} label={folder.name} />
      <header className="lv-doc__head">
        <FileBadge kind={doc.kind} size={44} />
        <div className="grow">
          <h1 className="lv-title lv-doc__title">{title}</h1>
          <p className="lv-lead">
            {kindWords(doc.kind)} · {L('ui.leve.folder.keptByName', { name: who.name })} · {ago(doc.updatedAt, now)}
          </p>
        </div>
        <button className="lv-btn lv-btn--tall" onClick={() => downloadDoc(doc)}>
          {L('ui.leve.folder.download')}
        </button>
      </header>
      {doc.status && <DocStatusBanner doc={doc} tree={tree} />}
      <div className="lv-card lv-doc__paper">
        <FileViewer
          key={`${doc.id}-${doc.version}-${doc.name}`}
          url={docUrl(doc)}
          kind={doc.kind}
          name={doc.name}
          title={title}
          size={doc.size}
          loadText={() => call('docText', { id: doc.id }).then((r) => r.text)}
          missing={L('ui.leve.folder.iCouldntReadThisFileRight')}
          note={word && <span>{L('ui.leve.folder.thisIsAReadingOfTheFiles')}</span>}
        />
      </div>
    </div>
  )
}

// ---------- the search ----------

// What the search box on Meus arquivos found: an answer when it reads like a question (with the files
// it came from), then the files with those words.
export function LeveSearch({ tree, q }: { tree: DocsTree; q: string }): ReactNode {
  const now = useNow()
  const who = useActors()
  const asking = useAsk()
  const rev = useStore((s) => s.docsRev)
  const [hits, setHits] = useState<DocHit[] | null>(null)
  const [error, setError] = useState('')
  const question = askable(q)
  useEffect(() => {
    let alive = true
    setHits(null)
    setError('')
    call('docSearch', { q }).then(
      (h) => alive && setHits(h.filter((x) => !x.doc.trashedAt)),
      (e: unknown) => alive && setError(message(e))
    )
    return () => {
      alive = false
    }
  }, [q, rev])
  useEffect(() => {
    if (question) asking.ask(q)
    else asking.clear()
  }, [q])
  const row = (d: Doc, note?: string): ReactNode => (
    <button key={d.id} className="lv-file" onClick={() => navigate({ kind: 'documents', folder: d.folderId, doc: d.id })}>
      <FileBadge kind={d.kind} size={32} />
      <span className="lv-file__text">
        <strong>{d.name}</strong>
        <span className="lv-muted">{note || `${pathText(tree, d.folderId)} · ${L('ui.leve.folder.keptByName', { name: who(d.createdBy).name })}`}</span>
      </span>
      <span className="lv-file__when">{ago(d.updatedAt, now)}</span>
    </button>
  )
  const s = asking.state
  const sources = s.status === 'done' && s.answer.found ? [...new Map(s.answer.sources.map((x) => [x.doc.id, x.doc])).values()] : []
  // While the answer is being read, the files wait: they show with it, without the ones it came from.
  const others = question && (s.status === 'busy' || s.status === 'idle') ? null : (hits?.filter((h) => !sources.some((d) => d.id === h.doc.id)) ?? null)
  return (
    <>
      {question && (
        <section className="lv-sec">
          <div className="lv-card lv-answer" role="status">
            {s.status === 'busy' || s.status === 'idle' ? (
              <p className="lv-calm">{L('ui.leve.folder.readingTheFiles')}</p>
            ) : s.status === 'error' ? (
              <p className="lv-calm">
                {s.text}{' '}
                <button className="lv-link" onClick={asking.retry}>
                  {L('ui.leve.folder.tryAgain')}
                </button>
              </p>
            ) : (
              s.answer.answer
                .replace(/\s*\[\d+\]/g, '')
                .split(/\n{2,}/)
                .filter((p) => p.trim())
                .map((p, i) => <p key={i}>{p}</p>)
            )}
          </div>
          {sources.length > 0 && (
            <>
              <h2 className="lv-h3 lv-answer__from">
                {sources.length === 1 ? L('ui.leve.folder.iTookTheAnswerFromThisFile') : L('ui.leve.folder.iTookTheAnswerFromTheseSourcescount', { sourcesCount: sources.length })}
              </h2>
              <div className="lv-list">{sources.map((d) => row(d))}</div>
            </>
          )}
        </section>
      )}
      {/* A question shows the other files only, and only when there are some; a search, all it found. */}
      {!(question && (!others || others.length === 0)) && (
        <section className="lv-sec">
          <h2 className="lv-h2">{question ? L('ui.leve.folder.otherFilesWithTheseWords') : L('ui.leve.folder.filesWithQ', { q })}</h2>
          {error ? (
            <p className="lv-calm">{error}</p>
          ) : !others ? (
            <p className="lv-calm">{L('ui.leve.folder.searching')}</p>
          ) : others.length === 0 ? (
            <p className="lv-calm">{L('ui.leve.folder.noFileWithThoseWordsTryAnother')}</p>
          ) : (
            <div className="lv-list">{others.map((h) => row(h.doc, h.snippet ? `${pathText(tree, h.doc.folderId)} · ${plain(h.snippet)}` : undefined))}</div>
          )}
        </section>
      )}
    </>
  )
}
