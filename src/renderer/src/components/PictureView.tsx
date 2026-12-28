// A picture an agent made, large: its versions, and a way to ask for a change right on the spot. A click marks a point
// and opens the box to write in; several points go together, in one message, with the marks drawn on a copy of it.
import { useMemo, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { questionsOf } from '../../../shared/questions'
import { pictureVersions } from '../../../shared/picture-versions'
import type { Message } from '../../../shared/types'
import { markedPicture } from '../picture-marks'
import { agentById, answerDecision, artifactUrl, canSaveArtifact, getState, isWorking, messagesIn, navigate, saveArtifact, saveLabel, sendMessage, submitDecisions, toast, useStore } from '../store'
import { askedForChange } from '../usage'
import { NoteBox, sendLabel, useNotesLeft } from './NoteBox'
import { showImages } from './Panel'
import { Icon } from './ui'

interface Mark {
  x: number
  y: number
  text: string
}

// The question still open here that offers this picture as one of its options.
const askedOf = (messages: Message[], id: string): { message: Message; at: number; option: number; label: string } | undefined => {
  for (const m of [...messages].reverse()) {
    if (m.run?.status !== 'waiting_input') continue
    const questions = questionsOf(m.run)
    const option = questions.length === 1 && questions[0]!.kind === 'single' ? (questions[0]!.options ?? []).findIndex((o) => o.image === id) : -1
    if (option >= 0) return { message: m, at: 0, option, label: questions[0]!.options![option]!.label }
  }
  return undefined
}

// `others`: the pictures it sits among (a stage's, a question's), to go from one to the next.
export function PictureView({ id, others, onPick }: { id: string; others: string[]; onPick: (id: string) => void }): ReactNode {
  const all = useStore((s) => s.artifacts)
  const versions = useMemo(() => pictureVersions(id, all), [id, all])
  const [shown, setShown] = useState<string | 'both' | undefined>(undefined) // unset: the newest one
  const newest = versions.at(-1)!
  const picture = all.find((a) => a.id === (shown && shown !== 'both' ? shown : newest))
  const [marks, setMarks] = useState<Mark[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const canSave = useStore(canSaveArtifact)
  const { agent, threadId, asked, busy } = useStore((s) => {
    const from = picture && messagesIn(s, picture.conversationId).find((m) => m.id === picture.messageId)
    const q = askedOf(picture ? messagesIn(s, picture.conversationId) : [], picture?.id ?? '')
    return { agent: picture ? agentById(s, picture.agentId)?.name : undefined, threadId: from?.threadId, asked: q && `${q.message.id} ${q.option}`, busy: !!picture && isWorking(s, picture.conversationId) }
  })
  useNotesLeft(marks.filter((m) => m.text.trim()).length)
  if (!picture) return <p className="empty">{L('ui.panel.thisFileNoLongerExistsAsk')}</p>
  const current = picture.id === newest && shown !== 'both'
  const written = marks.filter((m) => m.text.trim())
  const tidy = (): Mark[] => marks.filter((m, i) => i !== open || m.text.trim())

  const send = async (): Promise<void> => {
    if (!written.length || sending) return
    setSending(true)
    const image = await markedPicture(picture, written)
    const list = written.length > 1 ? written.map((m, i) => `${i + 1}. ${m.text.trim()}`).join('\n') : written[0]!.text.trim()
    // Without the marks it still says which picture: the words are what was asked.
    const text = `${L('ui.work.aboutThePicture', { title: picture.title, n: written.length, hasMarks: !!image })}\n\n${list}`
    const sent = await sendMessage(picture.conversationId, text, image ? [image] : [], threadId)
    setSending(false)
    if (!sent) return
    askedForChange('picture', written.length)
    setMarks([])
    setOpen(null)
    // Made on a request, the picture is in another conversation: what was asked is there, with whoever made it.
    const elsewhere = getState().view?.kind !== 'conversation' || (getState().view as { id: string }).id !== picture.conversationId
    toast(L('ui.work.sentToName', { name: agent ?? '', hasName: !!agent }), elsewhere ? { label: L('ui.conversation.see'), run: () => navigate({ kind: 'conversation', id: picture.conversationId, ...(threadId ? { message: threadId } : {}) }) } : undefined)
  }
  const back = async (): Promise<void> => {
    const image = await markedPicture(picture, [])
    if (await sendMessage(picture.conversationId, L('ui.work.useThisVersion', { title: picture.title, n: versions.indexOf(picture.id) + 1 }), image ? [image] : [], threadId)) setShown(undefined)
  }

  return (
    <div className="picture">
      {versions.length > 1 && (
        <div className="picture__versions" role="group" aria-label={L('ui.work.versions')}>
          {versions.map((v, i) => (
            <button key={v} type="button" data-use="picture_version" aria-pressed={shown === v || (!shown && v === newest)} onClick={() => (setShown(v === newest ? undefined : v), setOpen(null))}>
              {v === newest ? L('ui.work.currentVersion') : L('ui.work.nthVersion', { n: i + 1 })}
            </button>
          ))}
          <button type="button" data-use="picture_compare" aria-pressed={shown === 'both'} onClick={() => (setShown('both'), setOpen(null))}>
            {L('ui.work.compare')}
          </button>
        </div>
      )}
      {shown === 'both' ? (
        <div className="picture__pair">
          {[versions.at(-2)!, newest].map((v, i) => {
            const a = all.find((x) => x.id === v)
            return (
              a && (
                <figure key={v}>
                  <img src={artifactUrl(a)} alt={a.title} />
                  <figcaption>{i ? L('shared.result.after') : L('shared.result.before')}</figcaption>
                </figure>
              )
            )
          })}
        </div>
      ) : (
        <div className="picture__stage">
          <div className="picture__sheet">
            <button
              type="button"
              className={`picture__image ${current ? '' : 'is-old'}`}
              data-use="picture_spot"
              disabled={!current}
              aria-label={L('ui.work.clickWhereToChange')}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                // From the keyboard there is no point: the middle of it.
                const [x, y] = e.detail === 0 ? [0.5, 0.5] : [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
                const kept = tidy()
                setMarks([...kept, { x, y, text: '' }])
                setOpen(kept.length)
              }}
            >
              <img src={artifactUrl(picture)} alt={picture.title} draggable={false} />
            </button>
            {current &&
              marks.map((m, i) => (
                <button
                  key={i}
                  type="button"
                  className={`picture__mark ${open === i ? 'is-open' : ''}`}
                  style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
                  aria-label={L('ui.work.nthRequest', { n: i + 1 })}
                  onClick={() => {
                    const gone = open !== null && open !== i && !marks[open]?.text.trim()
                    setMarks(gone ? marks.filter((_, j) => j !== open) : marks)
                    setOpen(gone && open < i ? i - 1 : i)
                  }}
                >
                  {i + 1}
                </button>
              ))}
            {current && open !== null && marks[open] && (
              <NoteBox
                key={open}
                id={`picture:${picture.id}:${open}`}
                className={`picture__note ${marks[open]!.y > 0.55 ? 'is-above' : ''}`}
                style={{ left: `clamp(0px, calc(${marks[open]!.x * 100}% - 140px), max(0px, 100% - 280px))`, top: `${marks[open]!.y * 100}%` }}
                text={marks[open]!.text}
                count={Math.max(1, written.length)}
                sending={sending}
                onChange={(text) => setMarks((list) => list.map((m, i) => (i === open ? { ...m, text } : m)))}
                onRemove={() => (setMarks(marks.filter((_, i) => i !== open)), setOpen(null))}
                onClose={() => (setMarks(tidy()), setOpen(null))}
                onSend={() => void send()}
              />
            )}
          </div>
        </div>
      )}
      <div className="picture__foot">
        {shown !== 'both' && (
          <p>{!current ? '' : marks.length ? L('ui.work.nothingWasSentYetPicture') : busy ? L('ui.work.nameIsAtWorkClickToAsk', { name: agent ?? '', hasName: !!agent }) : L('ui.work.wantAChangeClickThePlace')}</p>
        )}
        <div className="picture__acts">
          {current && written.length > 0 && open === null && (
            <button type="button" className="btn btn--primary btn--sm" disabled={sending} onClick={() => void send()}>
              {sendLabel(written.length)}
            </button>
          )}
          {!current && shown !== 'both' && (
            <button type="button" className="btn btn--sm" data-use="picture_restore" onClick={() => void back()}>
              {L('ui.work.goBackToThisVersion')}
            </button>
          )}
          {current && asked && !marks.length && (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              data-use="picture_choose"
              onClick={() => {
                const [message, option] = asked.split(' ') as [string, string]
                answerDecision(message, 0, { chosen: [Number(option)] })
                void submitDecisions(message)
              }}
            >
              {L('ui.work.chooseThisOne')}
            </button>
          )}
          {canSave && shown !== 'both' && !marks.length && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => saveArtifact(picture)}>
              <Icon name="down" size={14} /> {saveLabel()}
            </button>
          )}
          {shown !== 'both' && !marks.length && (
            <button type="button" className="btn btn--ghost btn--sm" data-use="picture_full" onClick={() => showImages(picture)}>
              <Icon name="expand" size={13} /> {L('ui.work.fullSize')}
            </button>
          )}
        </div>
      </div>
      {others.length > 1 && (
        <div className="picture__others">
          {others.map((o) => {
            const last = pictureVersions(o, all).at(-1)!
            const a = all.find((x) => x.id === last)
            return (
              a && (
                <button key={o} type="button" data-use="picture_next" className={last === newest ? 'is-on' : ''} title={a.title} aria-label={a.title} onClick={() => onPick(o)}>
                  <img src={artifactUrl(a)} alt="" />
                </button>
              )
            )
          })}
        </div>
      )}
    </div>
  )
}
