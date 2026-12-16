// Keep the app's focus trap and Escape handling until the shade has faded.
import { useRef, type ComponentProps, type ReactNode } from 'react'
import { Modal } from '../Modal'

export function StoreModal({ onClose, ...props }: ComponentProps<typeof Modal>): ReactNode {
  const root = useRef<HTMLDivElement>(null)
  const close = (): void => {
    const shade = root.current?.firstElementChild
    if (!shade?.animate) return onClose()
    if (shade.hasAttribute('inert')) return
    shade.setAttribute('inert', '')
    const timing = { duration: 150, easing: 'ease-out' }
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shade.firstElementChild?.animate({ transform: 'scale(.98)' }, timing)
    }
    shade.animate({ opacity: 0 }, timing).finished.then(onClose, onClose)
  }
  return <div ref={root} className="lj-dialog"><Modal {...props} onClose={close} /></div>
}
