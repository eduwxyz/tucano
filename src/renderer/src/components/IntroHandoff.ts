// The introduction handing over to the app: the preview of the chosen face grows to fill the window and
// gives way to the real app under it, then the first message types itself into #geral and goes. Both
// work outside React: the introduction unmounts in the middle of them.
import { getState } from '../store'
import { composerDraft, setComposerDraft } from './Conversation'

export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

const GROW_MS = 680
const GROW_EASE = 'cubic-bezier(.22,.9,.25,1)'
const SWAP_AT = 200 // the introduction has faded to its paper: the app mounts under the picture
const FADE_AT = 240 // early in the motion, the picture gives way to the real app
const FADE_MS = 400

// The preview's picture, from where it sits to the whole window. `swap` enters the app, once, under it.
// Returns how long until the app shows on its own; 0 when it entered at once (no motion, nothing to grow).
export function growIntoApp(shot: HTMLElement | null, swap: () => void): number {
  // No motion wanted, or no picture on screen (a narrow window hides the side): straight in.
  const img = shot && !reducedMotion() && typeof shot.animate === 'function' ? shot.querySelector('img') : null
  const r = img && shot!.getBoundingClientRect()
  if (!shot || !img || !r || !r.width) {
    swap()
    return 0
  }
  const layer = document.createElement('div')
  layer.className = 'intro-grow'
  layer.setAttribute('aria-hidden', 'true')
  const back = document.createElement('div')
  back.className = 'intro-grow__back'
  const box = document.createElement('div')
  box.className = 'intro-grow__box'
  const pic = document.createElement('img')
  pic.src = img.currentSrc || img.src
  pic.alt = ''
  box.append(pic)
  layer.append(back, box)
  document.body.append(layer)
  shot.style.visibility = 'hidden'

  box.animate(
    [
      { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: '14px' },
      { top: '0px', left: '0px', width: `${window.innerWidth}px`, height: `${window.innerHeight}px`, borderRadius: '0px' }
    ],
    { duration: GROW_MS, easing: GROW_EASE, fill: 'forwards' }
  )
  layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, delay: FADE_AT, easing: 'ease-out', fill: 'forwards' })

  let swapped = false
  const enter = (): void => {
    if (swapped) return
    swapped = true
    back.style.opacity = '1'
    swap()
  }
  setTimeout(enter, SWAP_AT)
  // Gone when the motion ends, or a moment after if the window was hidden and the animations stalled.
  const end = Math.max(GROW_MS, FADE_AT + FADE_MS)
  const gone = (): void => {
    enter()
    layer.remove()
  }
  setTimeout(gone, end + 40)
  setTimeout(gone, end + 600)
  return end - SWAP_AT
}

// The first message, on the first arrival only: typed into the channel's field over about a second and
// sent, as if the person had. The person typing, or leaving the channel, stops it; whatever wasn't sent
// stays in the field as before, for them to send.
export function typeFirstMessage(conversationId: string, text: string, after: number): void {
  const reduced = reducedMotion()
  const started = Date.now()
  const leave = (): void => {
    if (!composerDraft(conversationId).trim()) setComposerDraft(conversationId, text)
  }
  const field = (): HTMLTextAreaElement | null => {
    const view = getState().view
    return view?.kind === 'conversation' && view.id === conversationId ? document.querySelector<HTMLTextAreaElement>('.main .composer textarea') : null
  }
  const find = (): void => {
    const el = field()
    if (el) return type(el)
    if (Date.now() - started > after + 4000) return leave()
    setTimeout(find, 100)
  }
  const type = (el: HTMLTextAreaElement): void => {
    if (el.value.trim()) return // something is already there: the person's, it stays
    let proto: object | null = Object.getPrototypeOf(el)
    let set: ((v: string) => void) | undefined
    while (proto && !set) (set = Object.getOwnPropertyDescriptor(proto, 'value')?.set), (proto = Object.getPrototypeOf(proto))
    if (!set) return leave()
    const win = (el.ownerDocument.defaultView ?? window) as typeof window
    let shown = ''
    // Past React's own tracker, then the input event: the field takes it as typing.
    const put = (v: string): void => {
      set.call(el, v)
      el.dispatchEvent(new win.Event('input', { bubbles: true }))
      shown = v
    }
    // The @handle lands whole, so the mention menu doesn't flash open while it's typed.
    const handle = /^@\S+\s/.exec(text)?.[0].length ?? 0
    const t0 = performance.now()
    // The field went (the person left the channel): the whole message waits there, unsent, as before.
    const gone = (): boolean => !el.isConnected && (setComposerDraft(conversationId, text), true)
    const step = (): void => {
      if (gone() || el.value !== shown) return
      const n = reduced ? text.length : Math.max(handle, Math.round(text.length * Math.min(1, (performance.now() - t0) / 1000)))
      put(text.slice(0, n))
      if (n < text.length) return void requestAnimationFrame(step)
      setTimeout(send, reduced ? 0 : 280)
    }
    // Sent the way the person sends: Enter in the field.
    const send = (): void => {
      if (gone() || el.value !== text) return
      const init = { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }
      el.dispatchEvent(win.KeyboardEvent ? new win.KeyboardEvent('keydown', init) : Object.assign(new win.Event('keydown', init), { key: init.key, code: init.code }))
    }
    step()
  }
  setTimeout(find, after)
}
