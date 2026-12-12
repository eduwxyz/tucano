import { useEffect, useRef, type DragEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { closeChat, conversationTitle, getState, navigate, useStore } from '../store'
import { dropOnChat } from './Conversation'
import { Icon } from './ui'

export function chatDrop(id: string) {
  return {
    'data-drop-chat': id,
    onDragOver(e: DragEvent<HTMLElement>) {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.currentTarget.classList.add('is-file-target')
    },
    onDragLeave(e: DragEvent<HTMLElement>) {
      e.currentTarget.classList.remove('is-file-target')
    },
    onDrop(e: DragEvent<HTMLElement>) {
      e.currentTarget.classList.remove('is-file-target')
      if (!e.dataTransfer.files.length) return
      e.preventDefault()
      dropOnChat(id, [...e.dataTransfer.files])
    },
  }
}

export function ChatTabs(): ReactNode {
  const active = useStore((s) => (s.view?.kind === 'conversation' ? s.view.id : undefined))
  const ids = useStore((s) => s.openChats.filter((id) => s.conversations.some((c) => c.id === id && !c.archived)))
  const names = useStore((s) =>
    ids.map((id) => {
      const c = s.conversations.find((v) => v.id === id)
      return c ? conversationTitle(s, c) : ''
    }),
  )
  const row = useRef<HTMLElement>(null)
  useEffect(() => {
    row.current?.querySelector('[aria-current]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [active, ids])
  useEffect(() => {
    const cycle = (e: KeyboardEvent): void => {
      if (!e.ctrlKey || e.key !== 'Tab' || !ids.length || getState().dialog) return
      e.preventDefault()
      const i = active ? ids.indexOf(active) : -1
      navigate({ kind: 'conversation', id: ids[(i + (e.shiftKey ? -1 : 1) + ids.length) % ids.length]! })
    }
    window.addEventListener('keydown', cycle)
    return () => window.removeEventListener('keydown', cycle)
  }, [active, ids])
  return (
    <nav ref={row} className="desk-tabs grow" aria-label={L('ui.desktop.tabs')}>
      {ids.length > 1 &&
        ids.map((id, i) => (
          <div key={id} {...chatDrop(id)} className="desk-tab">
            <button title={names[i]} aria-current={id === active ? 'page' : undefined} onClick={() => navigate({ kind: 'conversation', id })}>
              {names[i]}
            </button>
            <button aria-label={L('ui.desktop.closeTab') + ' · ' + names[i]} onClick={() => closeChat(id)}>
              <Icon name="x" size={12} />
            </button>
          </div>
        ))}
    </nav>
  )
}
