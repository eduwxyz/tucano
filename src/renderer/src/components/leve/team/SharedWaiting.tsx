// "Esperando o seu sim": the files a colleague kept in a folder that asks for approval, waiting for me.
// The same two answers as Completo's cards (components/docs/DocStatus.tsx): "Aprovar" makes it the official
// version, "Pedir ajuste" says what must change and tells the colleague who made it.
import { useState, type ReactNode } from 'react'
import { L } from '../../../../../shared/lang'
import type { InboxDoc } from '../../../../../shared/docs'
import { call } from '../../../rpc'
import { navigate, personName, toast, useStore } from '../../../store'
import { message as errorText } from '../../Invite'
import { FileBadge } from '../../docs/doc-ui'
import { useActors } from '../../docs/useDocs'
import { useNow } from '../hooks'
import { ago, firstLine } from '../leve-data'
import { firstName } from './bits'

function WaitingDoc({ item }: { item: InboxDoc }): ReactNode {
  const { doc, folderPath } = item
  const actor = useActors()(doc.updatedBy)
  const you = useStore((s) => s.you)
  const asker = useStore((s) => (doc.origin.askedBy ? personName(s, doc.origin.askedBy) : ''))
  const now = useNow()
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const who = actor.outside ? '' : actor.agent || actor.person ? actor.name : L('Um colega', 'A colleague')
  const where = folderPath.join(' › ')
  const decide = (ok: boolean): void => {
    if (busy || (!ok && !note.trim())) return
    setBusy(true)
    call('docDecide', { id: doc.id, ok, ...(ok ? {} : { note: note.trim() }), version: doc.version }).then(
      () => {
        toast(ok ? L('Aprovado. Agora é a versão oficial.', 'Approved. This is now the official version.') : doc.origin.conversationId ? L('Pedido de ajuste enviado ao colega.', 'Request for changes sent to the colleague.') : L('Ajuste anotado.', 'Change noted.'))
        setBusy(false)
        setAsking(false)
      },
      (e: unknown) => {
        toast(`${ok ? L('Não consegui aprovar.', "I couldn't approve it.") : L('Não consegui enviar o pedido.', "I couldn't send the request.")} ${errorText(e)}`.trim())
        setBusy(false)
      }
    )
  }
  return (
    <article className="lv-card lvt-wait">
      <FileBadge kind={doc.kind} size={40} />
      <div className="lvt-wait__body">
        <div className="lvt-wait__top">
          <span>
            {[who, where].filter(Boolean).join(' · ')}
            {doc.origin.askedBy && (
              <>
                {' · '}
                <b className="lvt-wait__for">{doc.origin.askedBy === you ? L('seu pedido', 'your request') : L(`pedido de ${firstName(asker)}`, `asked by ${firstName(asker)}`)}</b>
              </>
            )}
          </span>
          <span>{ago(doc.updatedAt, now)}</span>
        </div>
        <h3 className="lvt-wait__name">{doc.name.replace(/\.[^.]+$/, '')}</h3>
        <p className="lvt-wait__text">{doc.summary.trim() ? firstLine(doc.summary, 200) : L('Foi guardado numa pasta que pede aprovação.', 'It was kept in a folder that asks for approval.')}</p>
        {asking ? (
          <div className="lvt-wait__ask">
            <textarea
              autoFocus
              rows={2}
              maxLength={1000}
              value={note}
              placeholder={L('O que precisa mudar?', 'What needs to change?')}
              aria-label={L('O que precisa mudar?', 'What needs to change?')}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') (e.preventDefault(), setAsking(false))
                else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), decide(false))
              }}
            />
            <div className="lvt-wait__acts">
              <button className="lv-btn lv-btn--go" disabled={busy || !note.trim()} onClick={() => decide(false)}>
                {busy ? L('Enviando…', 'Sending…') : L('Enviar pedido', 'Send request')}
              </button>
              <button className="lv-btn" onClick={() => setAsking(false)}>
                {L('Agora não', 'Not now')}
              </button>
            </div>
          </div>
        ) : (
          <div className="lvt-wait__acts">
            <button className="lv-btn lv-btn--go" disabled={busy} onClick={() => decide(true)}>
              {busy ? L('Aprovando…', 'Approving…') : L('Aprovar', 'Approve')}
            </button>
            <button className="lv-btn" disabled={busy} onClick={() => setAsking(true)}>
              {L('Pedir ajuste', 'Ask for changes')}
            </button>
            <button className="lv-link lvt-wait__open" onClick={() => navigate({ kind: 'documents', folder: doc.folderId, doc: doc.id })}>
              {L('Abrir o arquivo', 'Open the file')}
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

export function SharedWaiting(): ReactNode {
  const docs = useStore((s) => s.inbox.documents)
  if (!docs?.length) return null
  return (
    <section className="lv-sec">
      <div className="lv-sec__head">
        <h2 className="lv-h2">{L('Esperando o seu sim', 'Waiting for your yes')}</h2>
        <span className="lv-count">{docs.length}</span>
      </div>
      {docs.map((x) => (
        <WaitingDoc key={x.doc.id} item={x} />
      ))}
    </section>
  )
}
