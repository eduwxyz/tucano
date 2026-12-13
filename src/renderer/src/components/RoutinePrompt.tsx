// What a routine asks its agent, readable whole wherever the routine is shown (the calendar's panel,
// Leve's week and its routine page). A short one shows as it is, with no control; a long one shows its
// first lines and "Ver tudo", which opens it whole (its own line breaks kept) and scrolls when it is
// longer than the panel can take; "Ver menos" closes it again.
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { promptIsLong } from './routines-view'

export function RoutinePrompt({
  text,
  className,
  buttonClass = 'link',
  lines = 5,
  perLine = 60,
  quote = false,
  open: openAs,
  onOpen
}: {
  text: string
  className: string
  buttonClass?: string
  lines?: number // shown before "Ver tudo"
  perLine?: number // about how many characters fit in a line of the box
  quote?: boolean // between quotation marks, as Leve says what was asked
  open?: boolean // controlled: the panel that holds it places itself again when it opens
  onOpen?: (open: boolean) => void
}): ReactNode {
  const [own, setOwn] = useState(false)
  const open = openAs ?? own
  const long = promptIsLong(text, lines, perLine)
  const shown = quote ? `“${text.trim()}”` : text.trim()
  if (!long) return <p className={`rt-prompt ${className}`}>{shown}</p>
  const toggle = (): void => (onOpen ? onOpen(!open) : setOwn(!open))
  return (
    <div className="rt-prompt-box">
      <p className={`rt-prompt ${className} ${open ? 'is-open' : 'is-clamped'}`} style={{ ['--rt-lines' as string]: lines }}>
        {shown}
      </p>
      <button type="button" className={`rt-prompt__more ${buttonClass}`} aria-expanded={open} onClick={toggle}>
        {open ? L('ui.routinePrompt.showLess') : L('ui.routinePrompt.showAll')}
      </button>
    </div>
  )
}
