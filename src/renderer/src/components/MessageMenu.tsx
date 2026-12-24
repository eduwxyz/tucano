// What can be done with a message already sent: correct my own, set its thread aside, delete it. The button
// sits beside "reply in thread" and only shows what will go through (src/shared/message-rights.ts, which the
// core enforces).
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { L } from '../../../shared/lang'
import { mayDeleteMessage, mayEditMessage } from '../../../shared/message-rights'
import { readable } from '../../../shared/reading'
import type { Message } from '../../../shared/types'
import { plainText } from '../plain'
import { archiveThread, deleteMessage, editMessage, messageById, openThread, repliesOf, toast, useStore, type State } from '../store'
import { confirmDialog, ContextMenu, type MenuItem, type MenuState } from './Dialogs'
import { Icon } from './ui'

const repliesIn = (s: State, m: Message): Message[] => (m.threadId ? [] : repliesOf(s, m.conversationId, m.id))
const spokenIn = (replies: Message[]): number => replies.filter((r) => r.author.kind !== 'system').length

const rights = (s: State, m: Message): { edit: boolean; remove: boolean } => {
  const me = s.people.find((p) => p.id === s.you)
  const conv = s.conversations.find((c) => c.id === m.conversationId)
  if (!me || !conv) return { edit: false, remove: false }
  const answers = m.run?.replyTo ? messageById(s, m.run.replyTo, m.conversationId) : undefined
  return { edit: mayEditMessage(me, m), remove: mayDeleteMessage(me, m, conv, s.people.find((p) => p.role === 'owner')?.id ?? '', answers) }
}

async function askToDelete(m: Message, replies: number): Promise<void> {
  const ok = await confirmDialog({
    title: replies ? L('ui.messageMenu.deleteTheMessageAndItsThread') : L('ui.messageMenu.deleteThisMessage'),
    body: replies ? L('ui.messageMenu.theRepliesGoToo', { replies }) : L('ui.messageMenu.itGoesForEveryone'),
    confirm: replies ? L('ui.messageMenu.deleteAll') : L('ui.messageMenu.delete'),
    danger: true
  })
  if (ok) void deleteMessage(m.id)
}

// `alone`: no "reply in thread" button beside it (in a thread, or in Leve), so it takes that place.
export function MessageMenu({ message, alone, onEdit }: { message: Message; alone: boolean; onEdit: () => void }): ReactNode {
  const { edit, remove } = useStore((s) => rights(s, message))
  const threaded = useStore((s) => repliesIn(s, message).length > 0)
  const replies = useStore((s) => spokenIn(repliesIn(s, message)))
  const [menu, setMenu] = useState<MenuState>(null)
  const items: MenuItem[] = [
    ...(edit ? [{ label: L('ui.messageMenu.edit'), icon: 'edit' as const, onClick: onEdit }] : []),
    ...(threaded ? [{ label: message.threadArchivedAt ? L('ui.messageMenu.bringTheThreadBack') : L('ui.messageMenu.archiveTheThread'), icon: 'archive' as const, onClick: () => void archiveThread(message.id, !message.threadArchivedAt) }] : []),
    ...(remove ? [{ label: L('ui.messageMenu.deleteDots'), icon: 'trash' as const, danger: true, onClick: () => void askToDelete(message, replies) }] : [])
  ]
  if (!items.length) return null
  return (
    <>
      <button
        type="button"
        className={`icon-btn icon-btn--sm msg__more ${alone ? 'msg__more--alone' : ''} ${menu ? 'is-open' : ''}`}
        title={L('ui.messageMenu.messageOptions')}
        aria-label={L('ui.messageMenu.messageOptions')}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onMouseDown={(e) => menu && e.stopPropagation()}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4, items })
        }}
      >
        <Icon name="more" size={13} />
      </button>
      {menu && createPortal(<ContextMenu menu={menu} onClose={() => setMenu(null)} />, document.body)}
    </>
  )
}

// My message, open to be corrected where it is. Enter saves, Shift+Enter breaks the line, Esc leaves it as it was.
export function EditMessage({ message, onDone }: { message: Message; onDone: () => void }): ReactNode {
  const [text, setText] = useState(message.text)
  const [busy, setBusy] = useState(false)
  const said = text.trim()
  const save = async (): Promise<void> => {
    if (!said || busy) return
    if (said === message.text) return onDone()
    setBusy(true)
    try {
      await editMessage(message.id, said)
      onDone()
    } catch (e) {
      setBusy(false)
      toast(e instanceof Error && e.message ? e.message : L('ui.store.tryAgain'))
    }
  }
  return (
    <div className="msg-edit">
      <textarea
        autoFocus
        value={text}
        rows={Math.min(14, Math.max(2, text.split('\n').length))}
        aria-label={L('ui.messageMenu.editMessage')}
        onFocus={(e) => e.currentTarget.setSelectionRange(text.length, text.length)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault() // the thread's panel closes on Esc too: this one is the field's
            onDone()
          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void save()
          }
        }}
      />
      <div className="msg-edit__foot">
        <span className="muted small">{L('ui.messageMenu.agentsReadTheNewWordsNext')}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onDone}>
          {L('ui.messageMenu.cancel')}
        </button>
        <button type="button" className="btn btn--primary btn--sm" disabled={!said || busy} onClick={() => void save()}>
          {L('ui.messageMenu.save')}
        </button>
      </div>
    </div>
  )
}

// A thread set aside, where it was: one line. A click reads it; "bring back" puts the message and its card back.
// `root`: the message the thread hangs from; `rowId`: the row it stands for (a routine's thread hangs from its request).
export function ArchivedThread({ root, rowId }: { root: Message; rowId: string }): ReactNode {
  const replies = useStore((s) => spokenIn(repliesIn(s, root)))
  const about = root.title || plainText(readable(root.text)).slice(0, 140)
  return (
    <div className="thread-shelved" data-id={rowId}>
      <Icon name="archive" size={13} />
      <button type="button" className="thread-shelved__open" onClick={() => openThread(root.id)}>
        <span className="thread-shelved__what">{L('ui.messageMenu.archivedThread')}</span>
        <span className="thread-shelved__about">{about}</span>
        <span className="muted">{L('ui.conversation.nReplies', { n: replies })}</span>
      </button>
      <button type="button" className="link small" onClick={() => void archiveThread(root.id, false)}>
        {L('ui.messageMenu.bringBack')}
      </button>
    </div>
  )
}
