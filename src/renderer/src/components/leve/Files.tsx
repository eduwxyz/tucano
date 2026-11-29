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
    <div className={`lv-page lv-mid ${tab === 'sabe' && !inside ? 'lv-knows' : 'lv-files'}`}>
      {team ? (
        <PageHead title={L('Arquivos', 'Files')} lead={L('Tudo que está guardado na empresa. Cada pasta diz quem vê.', 'All that is kept in the company. Each folder says who sees it.')} />
      ) : (
        <PageHead title={L('Meus arquivos', 'My files')} lead={L('Tudo que está guardado: seus arquivos e o que o time sabe.', 'All that is kept: your files and what the team knows.')} />
      )}
      <Tabs
        tabs={[
          { id: 'arquivos', label: L('Arquivos', 'Files') },
          { id: 'sabe', label: L('O que o time sabe', 'What the team knows') }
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
            {L('Procurar', 'Search')}
          </label>
          <input id="lv-q" value={q} placeholder={L('Procure um arquivo, ou pergunte: “quanto paguei de IPTU?”', 'Find a file, or ask: “how much was the property tax?”')} onChange={(e) => setQ(e.target.value)} />
        </form>
        <button className={`lv-btn lv-btn--tall ${team ? 'lv-btn--go' : ''}`} onClick={() => pick.current?.click()} disabled={sending.length > 0}>
          {sending.length ? L('Enviando…', 'Sending…') : L('Enviar arquivo', 'Send a file')}
        </button>
        {team && admin && (
          <button className="lv-btn lv-btn--tall" onClick={() => setNaming(true)}>
            {L('Nova pasta', 'New folder')}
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
            {L('Limpar a busca', 'Clear the search')}
          </button>
          <LeveSearch tree={tree} q={asked} />
        </>
      ) : (
        <>
          <p className="lv-hint">{L('Arraste qualquer arquivo pra cá. O Tuca lê e guarda na pasta certa.', 'Drag any file here. Tuca reads it and keeps it in the right folder.')}</p>
          {team && <SharedWaiting />}
          <section className="lv-sec">
            <h2 className="lv-h2">{L('Pastas', 'Folders')}</h2>
            {loading && !tree ? (
              <p className="lv-calm">{L('Abrindo…', 'Opening…')}</p>
            ) : folders.length === 0 ? (
              <p className="lv-calm">{L('Nenhuma pasta ainda. O que o time guardar aparece aqui.', 'No folders yet. What the team keeps shows up here.')}</p>
            ) : team ? (
              <>
                <div className="lvt-folders">
                  {folders.map((f) => (
                    <FolderCard key={f.id} tree={tree!} folder={f} who={seenBy(f.id)} onAccess={mayShare(f.id) ? () => setSharing(f) : undefined} />
                  ))}
                </div>
                {folders.some((f) => mayShare(f.id)) && <p className="lvt-folders__hint">{L('Clique no cadeado de uma pasta pra escolher quem entra nela.', 'Click a folder’s lock to pick who gets into it.')}</p>}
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
                      <span>{L(`${countIn(tree!, f.id)} arquivos`, `${countIn(tree!, f.id)} files`)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
          {recent.length > 0 && (
            <section className="lv-sec">
              <h2 className="lv-h2">{L('Chegaram por último', 'Arrived last')}</h2>
              <div className="lv-list">
                {recent.map((d) => (
                  <button key={d.id} className="lv-file" onClick={() => navigate({ kind: 'documents', folder: d.folderId, doc: d.id })}>
                    <FileBadge kind={d.kind} size={32} />
                    <span className="lv-file__text">
                      <strong>{d.name}</strong>
                      <span className="lv-muted">
                        {pathText(tree!, d.folderId)} · {L(`${who(d.createdBy).name} guardou`, `kept by ${who(d.createdBy).name}`)}
                        {team && d.origin.askedBy && (d.origin.askedBy === you ? L(', a seu pedido', ', at your request') : L(`, a pedido de ${firstName(personName(names, d.origin.askedBy))}`, `, asked by ${firstName(personName(names, d.origin.askedBy))}`))}
                      </span>
                    </span>
                    {team && d.status === 'review' && <span className="lvt-file-tag">{L('Esperando aprovação', 'Waiting for approval')}</span>}
                    {team && d.status === 'draft' && <span className="lvt-file-tag lvt-file-tag--quiet">{L('Rascunho', 'Draft')}</span>}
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
    if (m.origin === 'me') return L('você ensinou', 'you taught')
    const a = agents.find((x) => x.id === m.agentId)
    const when = new Date(m.confirmedAt || m.createdAt).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' })
    return a ? L(`${a.name} aprendeu · ${when}`, `${a.name} learned · ${when}`) : L(`aprendido nas conversas · ${when}`, `learned in conversations · ${when}`)
  }
  return (
    <>
      <section className="lv-sec">
        <h2 className="lv-h2">{L('Sobre você', 'About you')}</h2>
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
            {L('Ensinar algo sobre você', 'Teach something about you')}
          </label>
          <input id="lv-teach" value={text} placeholder={L('Ensinar algo sobre você. Ex.: Prefiro que me liguem só depois das 9h.', 'Teach something about you. E.g. I’d rather be called only after 9am.')} onChange={(e) => setText(e.target.value)} />
        </form>
        {noticed.map((m) => (
          <div key={m.id} className="lv-card lv-noticed">
            <Face agentId={m.agentId} size={26} />
            <span className="grow">
              <span className="lv-muted lv-small">{m.agentId ? L(`${agents.find((a) => a.id === m.agentId)?.name ?? 'O time'} percebeu`, `${agents.find((a) => a.id === m.agentId)?.name ?? 'The team'} noticed`) : L('Aprendi nas conversas', 'Learned in conversations')}</span>
              <span className="lv-block-text">{m.text}</span>
            </span>
            <button className="lv-btn lv-btn--go lv-btn--small" onClick={() => decideMemory(m.id, true)}>
              {L('Guardar', 'Keep')}
            </button>
            <button className="lv-btn lv-btn--small lv-noticed__no" onClick={() => decideMemory(m.id, false)}>
              {L('Não', 'No')}
            </button>
          </div>
        ))}
        <div className="lv-list">
          {about.length === 0 && <p className="lv-calm">{L('Ainda nada. O que você ensinar, e o que o time aprender nas conversas, aparece aqui.', 'Nothing yet. What you teach, and what the team learns in conversations, shows up here.')}</p>}
          {about.map((m) => (
            <div key={m.id} className="lv-fact">
              <span className="grow">{m.text}</span>
              <span className="lv-muted lv-small">{from(m)}</span>
              <button className="lv-link lv-small" onClick={() => forgetMemory(m.id)}>
                {L('Esquecer', 'Forget')}
              </button>
            </div>
          ))}
        </div>
      </section>
      <section className="lv-sec lv-pages">
        <div className="lv-sec__head">
          <h2 className="lv-h2">{L('Páginas', 'Pages')}</h2>
          <button className="lv-link" onClick={() => navigate({ kind: 'wiki' })}>
            {L('Nova página', 'New page')}
          </button>
        </div>
        <p className="lv-pages__lead">{L('O time escreve aqui o que descobre nas conversas. Você pode mexer em tudo.', 'The team writes here what it finds out in conversations. You can change anything.')}</p>
        {pages === null ? (
          <p className="lv-calm">{L('Abrindo…', 'Opening…')}</p>
        ) : pages.length === 0 ? (
          <p className="lv-calm">{L('Nenhuma página ainda.', 'No pages yet.')}</p>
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
