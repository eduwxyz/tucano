// The right column of an open document, open unless the viewer closed it: what is behind it in folded sections,
// one open at a time: where it came from, its versions, who sees it. (The summary sits under the title.)
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { describeSchedule } from '../../../../shared/types'
import type { Doc, DocAction, DocEvent, DocFolder, DocsTree, DocVersion } from '../../../../shared/docs'
import { call } from '../../rpc'
import { amAdmin, navigate, toast, useStore } from '../../store'
import { message } from '../Invite'
import { confirmDialog } from '../Dialogs'
import { ago, Icon } from '../ui'
import { DocAccessDialog } from './DocAccess'
import { WhoAvatar } from './doc-ui'
import { newTurn, useActors, useRoutineOf, type AccessWords } from './useDocs'

export interface History {
  versions: DocVersion[]
  events: DocEvent[]
}

// <details name="…"> shuts the others when one opens, in the browsers that know it, and nothing is lost in the ones that don't.
const group = { name: 'dc-about' } as object

// `detail` is the event's own words (the note asked, the folder it was put in); the others ignore it.
const STEP: Record<DocAction, (who: string, detail: string) => string> = {
  created: (w) => L('ui.docs.docAbout.wKeptTheFile', { w }),
  version: (w) => L('ui.docs.docAbout.wKeptANewVersion', { w }),
  moved: (w) => L('ui.docs.docAbout.wMovedItToAnotherFolder', { w }),
  renamed: (w) => L('ui.docs.docAbout.wRenamedIt', { w }),
  trashed: (w) => L('ui.docs.docAbout.wSentItToTheTrash', { w }),
  restored: (w) => L('ui.docs.docAbout.wBroughtItBackFromTheTrash', { w }),
  reverted: (w) => L('ui.docs.docAbout.wWentBackToAnOlderVersion', { w }),
  'saved-from-chat': (w) => L('ui.docs.docAbout.wKeptItFromTheChat', { w }),
  approved: (w) => L('ui.docs.docAbout.wApprovedIt', { w }),
  'changes-asked': (w, d) => L('ui.docs.docAbout.wAskedForChanges', { w, hasD: !!d, d }),
  'made-official': (w) => L('ui.docs.docAbout.wMarkedItAsOfficial', { w }),
  filed: (_w, d) => L('ui.docs.docAbout.tucaKeptItInAFolder', { d, hasD: !!d }),
  unfiled: (w) => L('ui.docs.docAbout.wUndidItBackInOnlyMine', { w }),
  'sent-to-wiki': (w) => L('ui.docs.docAbout.wSentItToTheWiki', { w })
}
// Events whose detail is already in their sentence.
const SAID: ReadonlySet<DocAction> = new Set(['approved', 'changes-asked', 'filed'])

function Fold({ title, meta, children, open }: { title: string; meta?: string; children: ReactNode; open?: boolean }): ReactNode {
  return (
    <details className="dc-fold" {...group} open={open}>
      <summary>
        <span>{title}</span>
        {meta && <em>{meta}</em>}
        <Icon name="chevron" size={13} />
      </summary>
      <div className="dc-fold__body">{children}</div>
    </details>
  )
}

export function DocAbout({ doc, folder, tree, words, may, history, historyError, viewing, onView, onClose }: { doc: Doc; folder: DocFolder; tree: DocsTree; words: AccessWords; may: boolean; history: History | null; historyError: string; viewing: number | null; onView: (n: number | null) => void; onClose: () => void }): ReactNode {
  const admin = useStore(amAdmin)
  const who = useActors()
  const conversation = useStore((s) => (doc.origin.conversationId ? s.conversations.some((c) => c.id === doc.origin.conversationId) : false))
  const [access, setAccess] = useState(false)
  const [busy, setBusy] = useState<number | null>(null)
  const routine = useRoutineOf(doc.routineId)
  const side = useRef<HTMLElement>(null)
  // In narrow windows this column sits below the document, so bring it into view when it opens.
  useEffect(() => {
    if (window.matchMedia('(max-width: 900px)').matches) side.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const events = history?.events.slice().sort((a, b) => a.at - b.at) ?? []
  const versions = history?.versions.slice().sort((a, b) => b.n - a.n) ?? []
  const origin = doc.origin
  const asker = origin.askedBy ? who(`person:${origin.askedBy}`) : null
  const maker = origin.agentId ? who(`agent:${origin.agentId}`) : null
  const sources = origin.sources?.filter(Boolean) ?? []
  // Only worth saying when the official version is not the one on screen.
  const official = doc.officialVersion !== null && doc.officialVersion < doc.version

  const revert = async (v: DocVersion): Promise<void> => {
    newTurn()
    const ok = await confirmDialog({
      title: L('ui.docs.docAbout.goBackToVersionN', { n: v.n }),
      body: L('ui.docs.docAbout.itBecomesVersionVersionThe', { version: doc.version + 1 }),
      confirm: L('ui.docs.docAbout.goBackToThisOne')
    })
    if (!ok) return
    setBusy(v.n)
    call('docRestoreVersion', { id: doc.id, n: v.n }).then(
      () => (toast(L('ui.docs.docAbout.wentBackToVersionN', { n: v.n })), onView(null), setBusy(null)),
      (e: unknown) => (toast(`${L('ui.docs.docAbout.iCouldntGoBackToThatVersion')} ${message(e)}`), setBusy(null))
    )
  }

  // The line for who asked (or made it) counts as a step too, with what the history holds.
  const steps = events.length + (asker || maker ? 1 : 0)

  return (
    <aside ref={side} className="dc-side">
      <div className="dc-side__body">
        <div className="dc-side__head">
          <h5>{L('ui.docs.docAbout.details')}</h5>
          <button className="icon-btn" title={L('ui.docs.docAbout.closeDetails')} aria-label={L('ui.docs.docAbout.closeDetails')} onClick={onClose}>
            <Icon name="x" size={15} />
          </button>
        </div>

        <Fold title={L('ui.docs.docAbout.whereItCameFrom')} meta={steps ? (steps === 1 ? L('ui.docs.docAbout.n1Step') : L('ui.docs.docAbout.stepsSteps', { steps })) : undefined}>
          {historyError && <p className="muted small">{historyError}</p>}
          {!history && !historyError && <p className="muted small">{L('ui.docs.docAbout.openingTheHistory')}</p>}
          {history && (
            <ul className="dc-tl">
              {(asker || maker) && (
                <li>
                  <WhoAvatar who={(asker ?? maker)!} size={22} />
                  <b>{asker ? L('ui.docs.docAbout.nameAsked', { name: asker.name }) : L('ui.docs.docAbout.nameMadeIt', { name: maker!.name })}</b>
                  {asker && maker && <small>{L('ui.docs.docAbout.nameMadeItForThem', { name: maker.name })}</small>}
                  {origin.routineId && <small>{L('ui.docs.docAbout.madeByAnAutomaticRoutine')}</small>}
                </li>
              )}
              {doc.routineId && (
                <li>
                  <span className="dc-tl__ico">
                    <Icon name="clock" size={12} />
                  </span>
                  <b>{routine?.enabled ? L('ui.docs.docAbout.keptUpToDateByTheRoutine', { name: routine.name }) : L('ui.docs.docAbout.routineThatUpdatedThisFile')}</b>
                  {routine?.enabled && !routine.trigger && <small>{describeSchedule(routine.schedule)}</small>}
                </li>
              )}
              {sources.length > 0 && (
                <li>
                  <span className="dc-tl__ico">
                    <Icon name="book" size={12} />
                  </span>
                  <b>{L('ui.docs.docAbout.basedOn')}</b>
                  <small>{sources.join(' · ')}</small>
                </li>
              )}
              {events.map((e, i) => {
                const w = who(e.by)
                return (
                  <li key={`${e.at}-${i}`}>
                    <WhoAvatar who={w} size={22} />
                    <b>{STEP[e.action](w.name, e.detail)}</b>
                    <small>
                      {ago(e.at)}
                      {e.detail && !SAID.has(e.action) ? ` · ${e.detail}` : ''}
                    </small>
                  </li>
                )
              })}
            </ul>
          )}
          {conversation && (
            <button className="btn btn--sm" onClick={() => navigate({ kind: 'conversation', id: origin.conversationId!, ...(origin.messageId ? { message: origin.messageId } : {}) })}>
              <Icon name="thread" size={13} /> {L('ui.docs.docAbout.openTheConversation')}
            </button>
          )}
        </Fold>

        <Fold title={L('ui.docs.docAbout.versions')} meta={String(doc.version)}>
          {!history && <p className="muted small">{historyError || L('ui.docs.docAbout.openingTheVersions')}</p>}
          {versions.map((v) => {
            const now = v.n === doc.version
            const seen = viewing === v.n || (now && viewing === null)
            const w = who(v.by)
            return (
              <div key={v.n} className={`dc-ver ${now ? 'is-now' : ''} ${seen && !now ? 'is-seen' : ''}`}>
                <strong>
                  <span>{now ? L('ui.docs.docAbout.versionNCurrent', { n: v.n }) : L('ui.docs.docAbout.versionN', { n: v.n })}</span>
                  {official && v.n === doc.officialVersion && <em className="dc-ver__off">{L('ui.docs.docAbout.officialOne')}</em>}
                </strong>
                <p>{v.note || L('ui.docs.docAbout.noNote')}</p>
                <small>
                  {w.name} · {ago(v.at)}
                </small>
                {!now && (
                  <div className="dc-ver__actions">
                    <button className="btn btn--sm" disabled={seen} onClick={() => onView(v.n)}>
                      {seen ? L('ui.docs.docAbout.showingNow') : L('ui.docs.docAbout.view')}
                    </button>
                    {may && (
                      <button className="btn btn--sm btn--ghost" disabled={busy === v.n} onClick={() => void revert(v)}>
                        {busy === v.n ? L('ui.docs.docAbout.goingBack') : L('ui.docs.docAbout.goBackToThisOne')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </Fold>

        <Fold title={L('ui.docs.docAbout.whoSeesIt')} meta={words.short(folder.id)}>
          <p className="dc-who-words">{words.long(folder.id)}</p>
          {admin && !folder.privateTo && (
            <button className="btn btn--sm" onClick={() => (newTurn(), setAccess(true))}>
              {L('ui.docs.docAbout.changeAccess')}
            </button>
          )}
        </Fold>
      </div>
      {access && <DocAccessDialog folder={folder} tree={tree} onClose={() => setAccess(false)} />}
    </aside>
  )
}
