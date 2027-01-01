// What can be done with a message already sent: edit my own (which is sending it again), go between the versions
// it has, set its thread aside, delete it. The buttons sit beside "reply in thread" and only show what will go
// through (src/shared/message-rights.ts and message-versions.ts, which the core enforces).
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { L } from '../../../shared/lang'
import { mayDeleteMessage, mayEditMessage } from '../../../shared/message-rights'
import { deeds, editable, onlyMine, underWay } from '../../../shared/message-versions'
import { readable } from '../../../shared/reading'
import type { Message } from '../../../shared/types'
import { plainText } from '../plain'
import { answersApart, archiveThread, deleteMessage, editMessage, getState, mentionsOnly, messageById, openThread, repliesOf, showVersion, tailIn, toast, useStore, type State } from '../store'
import { confirmDialog, ContextMenu, type MenuItem, type MenuState } from './Dialogs'
import { Icon } from './ui'

const repliesIn = (s: State, m: Message): Message[] => (m.threadId ? [] : repliesOf(s, m.conversationId, m.id))
const spokenIn = (replies: Message[]): Message[] => replies.filter((r) => r.author.kind !== 'system')

const rights = (s: State, m: Message): { edit: boolean; remove: boolean } => {
  const me = s.people.find((p) => p.id === s.you)
  const conv = s.conversations.find((c) => c.id === m.conversationId)
  if (!me || !conv) return { edit: false, remove: false }
  const answers = m.run?.replyTo ? messageById(s, m.run.replyTo, m.conversationId) : undefined
  return { edit: mayEditMessage(me, m) && editable(m, tailIn(s, m), conv, mentionsOnly(s)), remove: mayDeleteMessage(me, m, conv, s.people.find((p) => p.role === 'owner')?.id ?? '', answers) }
}

// The replies that go with a message if it is deleted now; undefined once it is gone itself. Lines of the app go too,
// uncounted. The menu and the question keep what they had when they opened, while replies go on coming: these are read
// as the person picks Delete, and again as they confirm.
const goingWith = (m: Message): Message[] | undefined => {
  const s = getState()
  return messageById(s, m.id, m.conversationId) && spokenIn(repliesIn(s, m))
}

async function askToDelete(m: Message): Promise<void> {
  const told = goingWith(m)
  if (!told) {
    return
  }
  const replies = told.length
  const ok = await confirmDialog({
    title: replies ? L('ui.messageMenu.deleteTheMessageAndItsThread') : L('ui.messageMenu.deleteThisMessage'),
    body: replies ? L('ui.messageMenu.theRepliesGoToo', { replies }) : L('ui.messageMenu.itGoesForEveryone'),
    confirm: replies ? L('ui.messageMenu.deleteAll') : L('ui.messageMenu.delete'),
    danger: true
  })
  if (!ok) {
    return
  }
  // A reply the question didn't count would go with no warning: it is asked again, with that one in it. If the message
  // itself left meanwhile, the server says so.
  const counted = new Set(told.map((r) => r.id))
  const isMore = goingWith(m)?.some((r) => !counted.has(r.id)) === true
  await (isMore ? askToDelete(m) : deleteMessage(m.id))
}

// `alone`: no "reply in thread" button beside it (in a thread, or in Leve), so it takes that place.
export function MessageMenu({ message, alone, onEdit }: { message: Message; alone: boolean; onEdit: () => void }): ReactNode {
  const { edit, remove } = useStore((s) => rights(s, message))
  const threaded = useStore((s) => repliesIn(s, message).length > 0)
  const [menu, setMenu] = useState<MenuState>(null)
  const items: MenuItem[] = [
    ...(threaded ? [{ label: message.threadArchivedAt ? L('ui.messageMenu.bringTheThreadBack') : L('ui.messageMenu.archiveTheThread'), icon: 'archive' as const, onClick: () => void archiveThread(message.id, !message.threadArchivedAt) }] : []),
    ...(remove ? [{ label: L('ui.messageMenu.deleteDots'), icon: 'trash' as const, danger: true, onClick: () => void askToDelete(message) }] : [])
  ]
  if (!edit && !items.length) return null
  return (
    <span className={`msg__more ${alone ? 'msg__more--alone' : ''} ${menu ? 'is-open' : ''}`}>
      {edit && (
        <button type="button" className="icon-btn icon-btn--sm" data-use="message_edit" title={L('ui.messageMenu.editMessage')} aria-label={L('ui.messageMenu.editMessage')} onClick={onEdit}>
          <Icon name="edit" size={13} />
        </button>
      )}
      {items.length > 0 && (
      <button
        type="button"
        className="icon-btn icon-btn--sm"
        data-use="message_menu"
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
      )}
      {menu && createPortal(<ContextMenu menu={menu} onClose={() => setMenu(null)} />, document.body)}
    </span>
  )
}

// Under a message that was edited. Whoever wrote it goes between its versions: the one shown is the one the
// conversation goes on from, for everyone there and for the agents. To anyone else, it only says it was edited.
export function Edited({ message }: { message: Message }): ReactNode {
  const at = message.version
  const mine = useStore((s) => message.author.kind === 'person' && message.author.id === s.you)
  const why = useStore((s) => {
    if (!mine || !at) return ''
    const tail = tailIn(s, message)
    return !onlyMine(s.you, tail) ? L('ui.messageMenu.someoneWroteAfter') : underWay(message, tail) ? L('ui.messageMenu.waitForTheReply') : ''
  })
  const [busy, setBusy] = useState(false)
  if (!mine || !at) return message.editedAt ? <span className="msg__edited">{L('ui.messageMenu.edited')}</span> : null
  const go = async (n: number): Promise<void> => {
    setBusy(true)
    await showVersion(message.id, n)
    setBusy(false)
  }
  const arrow = (n: number, name: 'chevronBack' | 'chevron', label: string): ReactNode => (
    <button type="button" className="icon-btn icon-btn--sm" title={why || label} aria-label={label} disabled={!!why || busy || n < 1 || n > at.of} onClick={() => void go(n)}>
      <Icon name={name} size={13} />
    </button>
  )
  return (
    <span className="msg__versions" role="group" aria-label={L('ui.messageMenu.versionNOfTotal', { n: at.n, total: at.of })}>
      {arrow(at.n - 1, 'chevronBack', L('ui.messageMenu.earlierVersion'))}
      <span aria-hidden="true">
        {at.n}/{at.of}
      </span>
      {arrow(at.n + 1, 'chevron', L('ui.messageMenu.laterVersion'))}
    </span>
  )
}

// What the answers to a message really did, in a few words: editing it takes none of that back.
const doneSince = (s: State, m: Message): string => {
  const done = tailIn(s, m).flatMap((x) => deeds(x.run).map((d) => plainText(d.what ?? [d.label, d.detail].filter(Boolean).join(': ')).replace(/\s+/g, ' ')))
  const [first, second, ...rest] = [...new Set(done)].map((t) => (t.length > 60 ? `${t.slice(0, 59)}…` : t))
  return [first, second, rest.length ? `+${rest.length}` : ''].filter(Boolean).join(', ')
}

// My message, open where it is to be sent again. Enter sends, Shift+Enter breaks the line, Esc leaves it as it was.
export function EditMessage({ message, onDone }: { message: Message; onDone: () => void }): ReactNode {
  const [text, setText] = useState(message.text)
  const [busy, setBusy] = useState(false)
  const answered = useStore((s) => tailIn(s, message).some((x) => x.author.kind === 'agent'))
  const done = useStore((s) => doneSince(s, message))
  const apart = useStore((s) => answersApart(s, message.conversationId))
  const said = text.trim()
  const send = async (): Promise<void> => {
    if (!said || busy) return
    if (said === message.text && !answered) return onDone()
    setBusy(true)
    try {
      await editMessage(message.id, said)
      onDone()
      if (apart && answered && !message.threadId) openThread(message.id) // where the new answer comes, as on sending one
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
            void send()
          }
        }}
      />
      <div className="msg-edit__foot">
        <span className="muted small">{done && L('ui.messageMenu.alreadyDoneStays', { what: done })}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onDone}>
          {L('ui.messageMenu.cancel')}
        </button>
        <button type="button" className="btn btn--primary btn--sm" disabled={!said || busy} onClick={() => void send()}>
          {L('ui.messageMenu.send')}
        </button>
      </div>
    </div>
  )
}

// A thread set aside, where it was: one line. A click reads it; "bring back" puts the message and its card back.
// `root`: the message the thread hangs from; `rowId`: the row it stands for (a routine's thread hangs from its request).
export function ArchivedThread({ root, rowId }: { root: Message; rowId: string }): ReactNode {
  const replies = useStore((s) => spokenIn(repliesIn(s, root)).length)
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
