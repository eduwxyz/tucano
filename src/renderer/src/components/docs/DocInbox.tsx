// The documents' part of "Pra você": files waiting for my yes, and dates found in files that are coming up.
// Same card look as the approvals beside them; one clear answer per card.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { InboxDoc, InboxDocDate } from '../../../../shared/docs'
import { ownClick } from '../../repeat-click'
import { call } from '../../rpc'
import { navigate, toast } from '../../store'
import { message } from '../Invite'
import { ago, Icon } from '../ui'
import { FileBadge } from './doc-ui'
import { DecideRow } from './DocStatus'
import { useActors } from './useDocs'

const where = (path: string[]): string => path.join(' › ')

function WaitingDoc({ item }: { item: InboxDoc }): ReactNode {
  const { doc, folderPath } = item
  const who = useActors()(doc.updatedBy)
  const open = (): void => navigate({ kind: 'documents', folder: doc.folderId, doc: doc.id })
  return (
    <div className="approval dc-ib">
      <div className="approval__head">
        <span className="approval__badge">
          <Icon name="clock" size={12} /> {L('ui.docs.docInbox.waitsForYou')}
        </span>
        <span className="small muted">
          {L('ui.docs.docInbox.nameSavedIt', { name: who.name })} · {ago(doc.updatedAt)}
        </span>
      </div>
      <div className="dc-ib__file">
        <FileBadge kind={doc.kind} size={32} />
        <div>
          <div className="approval__title">{doc.name}</div>
          {folderPath.length > 0 && <div className="small muted">{L('ui.docs.docInbox.inWhere', { where: where(folderPath) })}</div>}
        </div>
      </div>
      {doc.summary && <p className="approval__why">{doc.summary}</p>}
      <DecideRow
        doc={doc}
        bare
        extra={
          <button className="btn btn--sm" onClick={open}>
            {L('ui.docs.docInbox.open')}
          </button>
        }
      />
    </div>
  )
}

// "12/03/2027" (pt) or "03/12/2027" (en), from the YYYY-MM-DD the file carries.
function dateText(iso: string): string {
  const [y, m, d] = iso.split('-')
  return L('ui.docs.docInbox.mDY', { d, m, y })
}

const leftText = (days: number): string =>
  days === 0 ? L('ui.docs.docInbox.today') : days === 1 ? L('ui.docs.docInbox.tomorrow') : days > 1 ? L('ui.docs.docInbox.inDaysDays', { days }) : days === -1 ? L('ui.docs.docInbox.wasDueYesterday') : L('ui.docs.docInbox.wasDueDaysDaysAgo', { days: -days })

function DateCard({ item }: { item: InboxDocDate }): ReactNode {
  const { date, doc, folderPath, daysLeft } = item
  const [busy, setBusy] = useState<'remind' | 'dismiss' | null>(null)
  const open = (): void => navigate({ kind: 'documents', folder: doc.folderId, doc: doc.id })
  const remind = (): void => {
    setBusy('remind')
    call('docRemind', { id: date.id }).then(
      () => (toast(L('ui.docs.docInbox.reminderCreatedYouGetThe')), setBusy(null)),
      (e: unknown) => (toast(`${L('ui.docs.docInbox.iCouldntCreateTheReminder')} ${message(e)}`.trim()), setBusy(null))
    )
  }
  const dismiss = (): void => {
    setBusy('dismiss')
    call('docDateDismiss', { id: date.id }).then(
      () => (toast(L('ui.docs.docInbox.ignoredThisDateWillNotShow')), setBusy(null)),
      (e: unknown) => (toast(`${L('ui.docs.docInbox.iCouldntIgnoreIt')} ${message(e)}`.trim()), setBusy(null))
    )
  }
  return (
    <div className="approval dc-ib">
      <div className="approval__head">
        <span className="approval__badge">
          <Icon name="clock" size={12} /> {leftText(daysLeft)}
        </span>
      </div>
      <div className="approval__title">
        {date.what}: {dateText(date.date)}
      </div>
      <div className="dc-ib__file">
        <FileBadge kind={doc.kind} size={26} />
        <div className="small muted">
          {doc.name}
          {folderPath.length > 0 && ` · ${where(folderPath)}`}
        </div>
      </div>
      <div className="dc-decide__acts dc-ib__acts">
        <button className="btn btn--sm btn--primary" disabled={busy !== null} onClick={ownClick(remind)}>
          {busy === 'remind' ? L('ui.docs.docInbox.creating') : L('ui.docs.docInbox.createReminder')}
        </button>
        <button className="btn btn--sm" onClick={open}>
          {L('ui.docs.docInbox.open')}
        </button>
        <button className="btn btn--sm btn--ghost" disabled={busy !== null} onClick={ownClick(dismiss)}>
          {L('ui.docs.docInbox.ignore')}
        </button>
      </div>
    </div>
  )
}

export function DocInboxSections({ docs, dates }: { docs: InboxDoc[]; dates: InboxDocDate[] }): ReactNode {
  return (
    <>
      {docs.length > 0 && (
        <>
          <div className="caps-title">{L('ui.docs.docInbox.documentsWaitingForYouDocscount', { docsCount: docs.length })}</div>
          <div className="stack-list">
            {docs.map((x) => (
              <WaitingDoc key={x.doc.id} item={x} />
            ))}
          </div>
        </>
      )}
      {dates.length > 0 && (
        <>
          <div className="caps-title">{L('ui.docs.docInbox.datesInDocumentsDatescount', { datesCount: dates.length })}</div>
          <div className="stack-list">
            {dates.map((x) => (
              <DateCard key={x.date.id} item={x} />
            ))}
          </div>
        </>
      )}
    </>
  )
}
