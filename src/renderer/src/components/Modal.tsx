import { useEffect, useRef, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { UsageWindow } from '../../../shared/usage-actions'
import { followEnter, followSpace } from '../held-enter'
import { openedWindow } from '../usage'
import { Icon } from './ui'

// Open windows, newest last: Esc and Tab belong to the one on top only.
const openModals: object[] = []
// What does something in a window, unlike a way out of it: the main button, a switch, a choice.
const DOES = '.btn--primary, .btn--danger, [type="submit"], [role="switch"], [role="radio"], [role="checkbox"], [aria-pressed], [data-use]'
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Closing plays the opening back, quicker (transitions.dev modal: open --duration-fast, close
// --duration-quick, both from --scale-large): the card shrinks a little as the shade fades, and the
// window goes once it has. Where nothing can animate (reduced motion, a DOM without animate) it
// goes at once. Inert meanwhile, so a second click or Esc doesn't close what's behind it.
function closeAnimated(shade: HTMLElement | null, done: () => void): void {
  if (!shade?.animate) return done()
  if (shade.hasAttribute('inert')) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return done()
  shade.setAttribute('inert', '')
  const css = getComputedStyle(shade)
  const timing = { duration: parseFloat(css.getPropertyValue('--duration-quick')) || 150, easing: css.getPropertyValue('--ease-smooth-out').trim() || 'ease-out', fill: 'forwards' as const }
  shade.firstElementChild?.animate({ transform: `scale(${css.getPropertyValue('--scale-large').trim() || 0.96})` }, timing)
  shade.animate({ opacity: 0 }, timing).finished.then(done, done)
}

// `className`: a card of another size (the news after an update). `variant: 'form'`: a form
// that draws its own heading (a routine, a skill). `actions`: buttons beside the close one. `usage`: which
// window it is, for the usage data (usage.ts), which also hears whether anything in it was used.
export function Modal({ usage, title, onClose, children, className, variant = 'dialog', actions }: {
  usage: UsageWindow
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
  variant?: 'dialog' | 'form'
  actions?: ReactNode
}): ReactNode {
  const card = useRef<HTMLDivElement>(null)
  const shade = useRef<HTMLDivElement>(null)
  const open = useRef(true)
  const touched = useRef(false)
  const close = useRef(onClose)
  close.current = (): void => closeAnimated(shade.current, () => open.current && onClose())
  useEffect(() => {
    const closed = openedWindow(usage)
    return () => closed(touched.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    const me = {}
    open.current = true
    openModals.push(me)
    const before = document.activeElement as HTMLElement | null
    if (!card.current?.contains(document.activeElement)) card.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    const stopEnter = followEnter()
    const stopSpace = followSpace()
    // Captured before the page's own keys, so an Esc here doesn't also close what's behind.
    const keys = (e: KeyboardEvent): void => {
      if (openModals[openModals.length - 1] !== me) return
      // Esc with a select's menu open closes just the menu (it's in a portal, outside the card).
      // …and the same for an open level's menu (AccessPill), which closes itself.
      if (e.key === 'Escape' && e.target instanceof Element && e.target.closest('.select__menu, .pill-pick.is-open')) return
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        // The Esc that gives up on an accent is the field's: the window stays.
        if (e.isComposing || e.repeat) return
        e.preventDefault()
        close.current()
      } else if (e.key === 'Tab' && card.current) {
        const all = [...card.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
        if (!all.length) return
        const [first, last] = [all[0]!, all[all.length - 1]!]
        const inside = card.current.contains(document.activeElement)
        if (e.shiftKey && (document.activeElement === first || !inside)) (e.preventDefault(), last.focus())
        else if (!e.shiftKey && (document.activeElement === last || !inside)) (e.preventDefault(), first.focus())
      }
    }
    window.addEventListener('keydown', keys, true)
    return () => {
      window.removeEventListener('keydown', keys, true)
      stopEnter()
      stopSpace()
      open.current = false
      openModals.splice(openModals.indexOf(me), 1)
      if (before?.isConnected) before.focus()
    }
  }, [])
  return (
    <div className="modal" ref={shade} onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div className={`${variant === 'form' ? 'form-modal' : 'modal__card'} ${className ?? ''}`} role="dialog" aria-modal="true" aria-label={title} ref={card} onClickCapture={(e) => (touched.current ||= !!(e.target as Element).closest?.(DOES))} onChangeCapture={() => (touched.current = true)}>
        {variant === 'dialog' && (
          <header className="modal__head">
            <strong>{title}</strong>
            <div className="modal__actions">
              {actions}
              <button className="icon-btn icon-btn--sm" title={L('ui.modal.close')} onClick={() => close.current()}>
                <Icon name="x" size={14} />
              </button>
            </div>
          </header>
        )}
        {children}
      </div>
    </div>
  )
}
