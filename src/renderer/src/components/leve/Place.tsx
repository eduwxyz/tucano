// The top of Leve's sidebar: the Tucano's name. With more than one workspace on this computer, it is the one
// open now, by its name, and it opens a short list to switch to another, as Completo's menu does. Without
// this, someone with several workspaces who picked Leve could only go back through Completo.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { sortWorkspaces } from '../../../../shared/workspaces'
import { useStore } from '../../store'
import { useWorkspaceList } from '../Workspaces'
import { Icon } from '../ui'

// The name at the top: the company's name when one was given, else the open workspace's (with several),
// else "Meu Tucano".
export function usePlaceName(): string {
  const label = useStore((s) => s.settings.workspaceLabel?.trim() ?? '')
  const { list } = useWorkspaceList()
  const open = list && list.workspaces.length > 1 ? list.workspaces.find((w) => w.id === list.selected)?.name : undefined
  return label || open || L('Meu Tucano', 'My Tucano')
}

export function LevePlace({ name, mark, sub }: { name: string; mark: string; sub?: ReactNode }): ReactNode {
  const { list } = useWorkspaceList()
  const api = window.tucano?.workspaces
  const many = !!api && !!list && list.workspaces.length > 1
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [open])
  const head = (
    <>
      <span className="lv-side__mark">{mark}</span>
      <span className="lv-side__name">
        {name}
        {sub}
      </span>
    </>
  )
  if (!many) return <div className="lv-side__place">{head}</div>
  return (
    <div className="lv-place" ref={root}>
      <button type="button" className="lv-side__place lv-place__button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {head}
        <Icon name="caret" size={13} />
      </button>
      {open && (
        <div className="lv-place__menu" role="menu" aria-label={L('Seus Tucanos', 'Your Tucanos')} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
          <span className="lv-place__label">{L('Neste computador', 'On this computer')}</span>
          {sortWorkspaces(list.workspaces).map((w) => (
            <button
              key={w.id}
              type="button"
              role="menuitemradio"
              aria-checked={w.id === list.selected}
              className="lv-place__item"
              onClick={() => {
                setOpen(false)
                if (w.id !== list.selected) void api.switch(w.id).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
              }}
            >
              <span className="lv-place__mark" aria-hidden>
                {w.name.trim().charAt(0).toUpperCase() || 'T'}
              </span>
              <span className="grow">{w.name}</span>
              {!!w.approvals && <span className="lv-badge">{w.approvals}</span>}
              {w.id === list.selected && <Icon name="check" size={14} />}
            </button>
          ))}
        </div>
      )}
      {error && <p className="lv-place__error">{error}</p>}
    </div>
  )
}
