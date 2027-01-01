// A level picked from a short menu: the current one as a colored pill (gray for none, blue for reading,
// green for doing, amber for asking first, red for never), and a click opens the choices, each with a
// line on what it means. It takes the place of a row of three buttons repeated on every line, which read
// as a wall of options. The choices stay a radiogroup, kept in the page while closed, so a keyboard, a
// screen reader and the tests reach them the same way.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

export type PillTone = 'off' | 'read' | 'write' | 'ask' | 'never'
export interface PillOption<T extends string> {
  value: T
  label: string
  hint?: string
  tone: PillTone
  disabled?: boolean
  title?: string // why it's disabled
  showing?: string // what the closed pill says while this one is picked, when it isn't its name
}

// `placeholder`: what the pill says while no option is picked yet (a tool with no class).
export function AccessPill<T extends string>({ value, options, label, onChange, disabled = false, placeholder, 'data-ui': of }: { value: T | null; options: PillOption<T>[]; label: string; onChange: (v: T) => void; disabled?: boolean; placeholder?: string; 'data-ui'?: string }): ReactNode {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState<CSSProperties>({})
  const root = useRef<HTMLSpanElement>(null)
  const current = options.find((o) => o.value === value) ?? (placeholder ? { label: placeholder, tone: 'off' as const } : options[0]!)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') (e.stopPropagation(), setOpen(false))
    }
    // The menu is placed on the window (it would be cut by a dialog that scrolls): a scroll elsewhere closes it.
    const scrolled = (e: Event): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc, true)
    window.addEventListener('scroll', scrolled, true)
    return () => (document.removeEventListener('mousedown', away), document.removeEventListener('keydown', esc, true), window.removeEventListener('scroll', scrolled, true))
  }, [open])
  const says = 'showing' in current && current.showing ? current.showing : current.label
  const toggle = (): void => {
    // Placed on the window, under the pill and lined up with its right edge; near the bottom, above it.
    const box = root.current?.getBoundingClientRect?.()
    if (box && typeof window.innerHeight === 'number') {
      const under = window.innerHeight - box.bottom
      const up = under < 220 || (under < 330 && box.top > under)
      setAt({ position: 'fixed', maxHeight: Math.min(330, (up ? box.top : under) - 14), right: Math.max(8, window.innerWidth - box.right), ...(up ? { top: 'auto', bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }) })
    }
    setOpen(!open)
  }
  return (
    <span className={`pill-pick ${open ? 'is-open' : ''}`} ref={root} data-ui-of={of}>
      <button type="button" className={`pill-pick__btn tone-${current.tone}`} aria-haspopup="true" aria-expanded={open} aria-label={`${label}: ${says}`} disabled={disabled} onClick={toggle}>
        {says}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <path d="M2 4l3 3 3-3" />
        </svg>
      </button>
      <span className="pill-pick__menu" style={at} role="radiogroup" aria-label={label} hidden={!open}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            className={o.value === value ? 'is-active' : ''}
            disabled={disabled || o.disabled}
            title={o.title}
            onClick={() => {
              setOpen(false)
              if (o.value !== value) onChange(o.value)
            }}
          >
            <b className={`pill-pick__dot tone-${o.tone}`} aria-hidden />
            <span>
              <strong>{o.label}</strong>
              {o.hint && <small>{o.hint}</small>}
            </span>
          </button>
        ))}
      </span>
    </span>
  )
}
