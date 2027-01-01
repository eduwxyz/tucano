// Meus arquivos: all that is kept, in two tabs. "Arquivos" is Documentos made plain (a search that
// also answers questions, the folders, what arrived last and who kept it). "O que o time sabe" is
// the memory and the wiki together: what the team knows about the person, then the pages it wrote.
// A folder, a file or a search opens as Leve's page (Folder.tsx); a wiki page too (WikiPage.tsx).
// With a team the page is "Arquivos": what waits for my yes comes first, each folder says who sees it,
// and whoever looks after the Tucano makes folders and picks who gets into each one.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { L, locale } from '../../../../shared/lang'
import type { DocFolder } from '../../../../shared/docs'
import { personScope, type WikiPageInfo } from '../../../../shared/types'
import { ownClick } from '../../repeat-click'
import { call } from '../../rpc'
import { addMemory, amAdmin, decideMemory, forgetMemory, navigate, personName, teamMode, useStore } from '../../store'
import { FileBadge } from '../docs/doc-ui'
import { childFolders, countIn, folderColor, liveDocs, pathText, useActors, useDocs } from '../docs/useDocs'
import { useInboxUpload, ACCEPT } from '../docs/upload'
import { WikiView } from '../Wiki'
import { Icon } from '../ui'
import { Face } from './Home'
import { ago } from './leve-data'
import { useNow } from './hooks'
import { LeveWikiPage } from './WikiPage'
import { LeveDocs, LeveSearch } from './Folder'
import { PageHead, Tabs } from './Leve'
import { firstName } from './team/bits'
import { FolderAccessSheet, FolderNewSheet } from './team/FolderAccess'
import { FolderCard, useFolderWho, useMayShare } from './team/FolderCard'
import { SharedWaiting } from './team/SharedWaiting'

export function Files({ tab, page }: { tab: 'arquivos' | 'sabe'; page?: string }): ReactNode {
  const view = useStore((s) => s.view)
  const team = useStore(teamMode)
  const inside = view?.kind === 'wiki'
  // A page of the wiki reads as Leve's page; a new one (no title yet) opens the wiki's editor.
  if (view?.kind === 'wiki' && view.title) return <LeveWikiPage key={view.title} title={view.title} />
  if (view?.kind === 'documents' && (view.folder || view.doc)) return <LeveDocs folderId={view.folder} docId={view.doc} />
  const q = view?.kind === 'documents' ? view.q?.trim() : undefined
  return (
    <div className={`lv-page ${tab === 'sabe' && !inside ? 'lv-knows' : 'lv-files'}`}>
      {team ? (
        <PageHead title={L('ui.leve.files.files')} lead={L('ui.leve.files.allThatIsKeptInTheCompany')} />
      ) : (
        <PageHead title={L('ui.leve.files.myFiles')} lead={L('ui.leve.files.allThatIsKeptYourFilesAnd')} />
      )}
      <Tabs
        tabs={[
          { id: 'arquivos', label: L('ui.leve.files.files') },
          { id: 'sabe', label: L('ui.leve.files.whatTheTeamKnows') }
        ]}
        on={tab}
        pick={(t) => navigate({ kind: 'arquivos', tab: t })}
      />
      {inside ? (
        <div className="lv-inside">
          <WikiView />
        </div>
      ) : tab === 'arquivos' ? (
        <FilesHome key={q ?? ''} q={q} />
      ) : (
        <Knows page={page} />
      )}
    </div>
  )
}

// ---------- the files ----------

// `asked`: what the search box was sent with; then the page shows what it found instead of the folders.
function FilesHome({ q: asked }: { q?: string }): ReactNode {
  const { tree, loading } = useDocs()
  const who = useActors()
  const now = useNow()
  const [q, setQ] = useState(asked ?? '')
  const { send, sending } = useInboxUpload()
  const pick = useRef<HTMLInputElement>(null)
  const folders = tree ? childFolders(tree, null) : []
  const [over, setOver] = useState(false)
  // With a team: who sees each folder, and, for whoever looks after the Tucano, a new folder and who gets in.
  const team = useStore(teamMode)
  const admin = useStore(amAdmin)
  const you = useStore((s) => s.you)
  const names = useStore((s) => ({ you: s.you, me: s.me, people: s.people, former: s.former }))
  const seenBy = useFolderWho(tree)
  const mayShare = useMayShare(tree)
  const [naming, setNaming] = useState(false)
  const [sharing, setSharing] = useState<DocFolder | null>(null)
  const recent = tree
    ? liveDocs(tree)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 6)
    : []
  // A file dropped anywhere on the page goes as "Enviar arquivo" sends it.
  return (
    <div
      className={`lv-drop ${over ? 'is-over' : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const files = [...e.dataTransfer.files]
        if (files.length) void send(files)
      }}
    >
      <div className="lv-search">
        <form
          className="lv-ask__box grow"
          onSubmit={(e) => {
            e.preventDefault()
            navigate(q.trim() ? { kind: 'documents', q: q.trim() } : { kind: 'arquivos' })
          }}
        >
          <Icon name="search" size={16} />
          <label className="sr-only" htmlFor="lv-q">
            {L('ui.leve.files.search')}
          </label>
          <input id="lv-q" value={q} placeholder={L('ui.leve.files.findAFileOrAskHowMuchWas')} onChange={(e) => setQ(e.target.value)} />
        </form>
        <button className={`lv-btn lv-btn--tall ${team ? 'lv-btn--go' : ''}`} onClick={() => pick.current?.click()} disabled={sending.length > 0}>
          {sending.length ? L('ui.leve.files.sending') : L('ui.leve.files.sendAFile')}
        </button>
        {team && admin && (
          <button className="lv-btn lv-btn--tall" onClick={() => setNaming(true)}>
            {L('ui.leve.files.newFolder')}
          </button>
        )}
        <input
          ref={pick}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) void send(files)
          }}
        />
      </div>
      {asked && tree ? (
        <>
          <button className="lv-link lv-files__clear" onClick={() => navigate({ kind: 'arquivos' })}>
            {L('ui.leve.files.clearTheSearch')}
          </button>
          <LeveSearch tree={tree} q={asked} />
        </>
      ) : (
        <>
          <p className="lv-hint">{L('ui.leve.files.dragAnyFileHereTucaReads')}</p>
          {team && <SharedWaiting />}
          <section className="lv-sec">
            <h2 className="lv-h2">{L('ui.leve.files.folders')}</h2>
            {loading && !tree ? (
              <p className="lv-calm">{L('ui.leve.files.opening')}</p>
            ) : folders.length === 0 ? (
              <p className="lv-calm">{L('ui.leve.files.noFoldersYetWhatTheTeamKeeps')}</p>
            ) : team ? (
              <>
                <div className="lvt-folders">
                  {folders.map((f) => (
                    <FolderCard key={f.id} tree={tree!} folder={f} who={seenBy(f.id)} onAccess={mayShare(f.id) ? () => setSharing(f) : undefined} />
                  ))}
                </div>
                {folders.some((f) => mayShare(f.id)) && <p className="lvt-folders__hint">{L('ui.leve.files.clickAFoldersLockToPickWho')}</p>}
              </>
            ) : (
              <div className="lv-folders">
                {folders.map((f) => (
                  <button key={f.id} className="lv-card lv-folder" onClick={() => navigate({ kind: 'documents', folder: f.id })}>
                    <span className="lv-folder__icon" style={{ '--fc': folderColor(tree!, f.id) } as CSSProperties}>
                      <Icon name="folder" size={18} />
                    </span>
                    <span className="lv-folder__text">
                      <strong>{f.name}</strong>
                      <span>{L('ui.leve.files.countinFiles', { countIn: countIn(tree!, f.id) })}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
          {recent.length > 0 && (
            <section className="lv-sec">
              <h2 className="lv-h2">{L('ui.leve.files.arrivedLast')}</h2>
              <div className="lv-list">
                {recent.map((d) => (
                  <button key={d.id} className="lv-file" onClick={() => navigate({ kind: 'documents', folder: d.folderId, doc: d.id })}>
                    <FileBadge kind={d.kind} size={32} />
                    <span className="lv-file__text">
                      <strong>{d.name}</strong>
                      <span className="lv-muted">
                        {pathText(tree!, d.folderId)} · {L('ui.leve.files.keptByName', { name: who(d.createdBy).name })}
                        {team && d.origin.askedBy && (d.origin.askedBy === you ? L('ui.leve.files.atYourRequest') : L('ui.leve.files.askedByFirstname', { firstName: firstName(personName(names, d.origin.askedBy)) }))}
                      </span>
                    </span>
                    {team && d.status === 'review' && <span className="lvt-file-tag">{L('ui.leve.files.waitingForApproval')}</span>}
                    {team && d.status === 'draft' && <span className="lvt-file-tag lvt-file-tag--quiet">{L('ui.leve.files.draft')}</span>}
                    <span className="lv-file__when">{ago(d.updatedAt, now)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
      {naming && (
        <FolderNewSheet
          onClose={() => setNaming(false)}
          onMade={(f) => {
            setNaming(false)
            setSharing(f)
          }}
        />
      )}
      {sharing && tree && <FolderAccessSheet folder={sharing} folders={tree.folders.some((f) => f.id === sharing.id) ? tree.folders : [...tree.folders, sharing]} onClose={() => setSharing(null)} />}
    </div>
  )
}

// ---------- what the team knows ----------

function Knows({ page }: { page?: string }): ReactNode {
  const you = useStore((s) => s.you)
  const memories = useStore((s) => s.memories)
  const agents = useStore((s) => s.agents)
  const wikiRev = useStore((s) => s.wikiRev)
  const now = useNow()
  const [text, setText] = useState('')
  const [pages, setPages] = useState<WikiPageInfo[] | null>(null)
  useEffect(() => {
    let on = true
    void call('wiki')
      .then((w) => on && setPages([...w.pages].sort((a, b) => b.updatedAt - a.updatedAt)))
      .catch(() => on && setPages([]))
    return () => {
      on = false
    }
  }, [wikiRev])
  useEffect(() => {
    if (page) navigate({ kind: 'wiki', title: page })
  }, [page])
  const mine = personScope(you)
  const about = memories.filter((m) => (m.scope === mine || m.scope === 'me') && m.state === 'active').sort((a, b) => b.confirmedAt - a.confirmedAt)
  const noticed = memories.filter((m) => m.state === 'pending' && (m.scope === mine || m.scope === 'me'))
  const from = (m: (typeof memories)[number]): string => {
    if (m.origin === 'me') return L('ui.leve.files.youTaught')
    const a = agents.find((x) => x.id === m.agentId)
    const when = new Date(m.confirmedAt || m.createdAt).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' })
    return a ? L('ui.leve.files.nameLearnedWhen', { name: a.name, when }) : L('ui.leve.files.learnedInConversationsWhen', { when })
  }
  return (
    <>
      <section className="lv-sec">
        <h2 className="lv-h2">{L('ui.leve.files.aboutYou')}</h2>
        <form
          className="lv-teach"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim()) return
            addMemory('me', text.trim())
            setText('')
          }}
        >
          <Icon name="plus" size={15} />
          <label className="sr-only" htmlFor="lv-teach">
            {L('ui.leve.files.teachSomethingAboutYou')}
          </label>
          <input id="lv-teach" value={text} placeholder={L('ui.leve.files.teachSomethingAboutYouEG')} onChange={(e) => setText(e.target.value)} />
        </form>
        {noticed.map((m) => (
          <div key={m.id} className="lv-card lv-noticed">
            <Face agentId={m.agentId} size={26} />
            <span className="grow">
              <span className="lv-muted lv-small">{m.agentId ? L('ui.leve.files.teamNoticed', { name: agents.find((a) => a.id === m.agentId)?.name, hasName: agents.find((a) => a.id === m.agentId)?.name != null }) : L('ui.leve.files.learnedInConversations')}</span>
              <span className="lv-block-text">{m.text}</span>
            </span>
            <button className="lv-btn lv-btn--go lv-btn--small" onClick={ownClick(() => decideMemory(m.id, true))}>
              {L('ui.leve.files.keep')}
            </button>
            <button className="lv-btn lv-btn--small lv-noticed__no" onClick={ownClick(() => decideMemory(m.id, false))}>
              {L('ui.leve.files.no')}
            </button>
          </div>
        ))}
        <div className="lv-list">
          {about.length === 0 && <p className="lv-calm">{L('ui.leve.files.nothingYetWhatYouTeachAnd')}</p>}
          {about.map((m) => (
            <div key={m.id} className="lv-fact">
              <span className="grow">{m.text}</span>
              <span className="lv-muted lv-small">{from(m)}</span>
              <button className="lv-link lv-small" onClick={ownClick(() => forgetMemory(m.id))}>
                {L('ui.leve.files.forget')}
              </button>
            </div>
          ))}
        </div>
      </section>
      <section className="lv-sec lv-pages">
        <div className="lv-sec__head">
          <h2 className="lv-h2">{L('ui.leve.files.pages')}</h2>
          <button className="lv-link" onClick={() => navigate({ kind: 'wiki' })}>
            {L('ui.leve.files.newPage')}
          </button>
        </div>
        <p className="lv-pages__lead">{L('ui.leve.files.teamWritesHereWhatItFinds')}</p>
        {pages === null ? (
          <p className="lv-calm">{L('ui.leve.files.opening')}</p>
        ) : pages.length === 0 ? (
          <p className="lv-calm">{L('ui.leve.files.noPagesYet')}</p>
        ) : (
          <div className="lv-list">
            {pages.map((p) => (
              <button key={p.title} className="lv-file" onClick={() => navigate({ kind: 'wiki', title: p.title })}>
                <span className="lv-page-icon">
                  <Icon name="book" size={16} />
                </span>
                <span className="lv-file__text">
                  <strong>{p.title}</strong>
                  <span className="lv-muted">{p.summary}</span>
                </span>
                <span className="lv-file__when">{ago(p.updatedAt, now)}</span>
                <Icon name="chevron" size={13} />
              </button>
            ))}
          </div>
        )}
      </section>
    </>
  )
}
