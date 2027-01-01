// The box that writes about one spot of what an agent made: a point of a picture, a line of code. Nothing goes out by
// clicking around: what is written waits, with any other spot's, until it is sent.
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { useStore } from '../store'
import { used } from '../usage'
import { useDictation, VoiceButton } from './Conversation'
import { Icon } from './ui'

export const sendLabel = (n: number): string => (n > 1 ? L('ui.work.sendNRequests', { n }) : L('ui.work.send'))

// Gone with something written and never sent, for the usage data: only that it happened.
export function useNotesLeft(written: number): void {
  const left = useRef(written)
  left.current = written
  useEffect(() => () => void (left.current > 0 && used('notes_left')), [])
}

export function NoteBox({ id, text, count, className = '', style, sending, onChange, onRemove, onClose, onSend }: { id: string; text: string; count: number; className?: string; style?: CSSProperties; sending?: boolean; onChange: (text: string) => void; onRemove: () => void; onClose: () => void; onSend: () => void }): ReactNode {
  const field = useRef<HTMLTextAreaElement>(null)
  const said = useRef(text)
  said.current = text
  const platform = useStore((s) => s.platform)
  const [voice, controls] = useDictation(
    (words) => {
      const glue = said.current && !/\s$/.test(said.current) ? ' ' : ''
      onChange(`${said.current}${glue}${words}`)
    },
    () => {},
    id
  )
  useEffect(() => {
    const el = field.current
    el?.focus({ preventScroll: true })
    el?.setSelectionRange(el.value.length, el.value.length)
    el?.closest('.note-box')?.scrollIntoView({ block: 'nearest' })
  }, [id])
  const ready = !!text.trim() && voice === 'idle' && !sending
  return (
    <div className={`note-box ${className}`} style={style}>
      <textarea
        ref={field}
        rows={2}
        value={text}
        placeholder={L('ui.work.whatToChangeHere')}
        aria-label={L('ui.work.whatToChangeHere')}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.code === 'Space' && (platform === 'mac' ? e.altKey : e.ctrlKey)) {
            e.preventDefault()
            if (!e.repeat) controls.press()
          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (ready) onSend()
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            if (voice !== 'idle') controls.cancel()
            else onClose()
          }
        }}
      />
      <div className="note-box__row">
        <VoiceButton controls={controls} state={voice} clock={false} />
        <button type="button" className="icon-btn icon-btn--sm" data-use="note_remove" title={L('ui.work.removeThisRequest')} aria-label={L('ui.work.removeThisRequest')} onClick={onRemove}>
          <Icon name="trash" size={14} />
        </button>
        <span className="grow" />
        <button type="button" className="btn btn--primary btn--sm" disabled={!ready} onClick={onSend}>
          {sendLabel(count)}
        </button>
      </div>
    </div>
  )
}
