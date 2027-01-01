// An image or video the size of the window: the wheel zooms where the pointer is, dragging moves it
// and the arrows go through the others.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { canSaveArtifact, closeLightbox, isLeve, moveLightbox, openPanel, saveArtifact, saveLabel, useStore } from '../store'
import { imageMenuState, openImageMenu } from '../image-menu'
import { Picture } from './Picture'
import { Icon } from './ui'

const MAX = 8
type View = { scale: number; x: number; y: number }
const FIT: View = { scale: 1, x: 0, y: 0 }

export function Lightbox(): ReactNode {
  const box = useStore((s) => s.lightbox)
  const item = box?.items[box.index]
  const canSave = useStore(canSaveArtifact)
  // One an agent made, over the conversation it is in: a change can be asked for right on it (PictureView.tsx).
  const asks = useStore((s) => {
    const a = item?.artifact && s.artifacts.find((x) => x.id === item.artifact!.id)
    return !!a?.agentId && !isLeve(s) && s.view?.kind === 'conversation' && s.view.id === a.conversationId
  })
  const [view, setView] = useState<View>(FIT)
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const dragged = useRef(false)
  const video = useRef(false) // its controls keep the arrows and the wheel, and zoom doesn't apply
  video.current = !!item?.video

  useEffect(() => setView(FIT), [item?.url])
  const zoomBy = (factor: number, at?: { x: number; y: number }): void =>
    setView((v) => {
      const scale = Math.min(MAX, Math.max(1, v.scale * factor))
      if (scale === 1) return FIT
      // The point under the pointer stays under it.
      const rect = stage.current!.getBoundingClientRect()
      const px = (at?.x ?? rect.left + rect.width / 2) - rect.left - rect.width / 2
      const py = (at?.y ?? rect.top + rect.height / 2) - rect.top - rect.height / 2
      const k = scale / v.scale
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k }
    })

  useEffect(() => {
    if (!box) return
    const onKey = (e: KeyboardEvent): void => {
      if (imageMenuState()) return // the picture's right-click menu is open: Esc is for that
      const keys: Record<string, () => void> = {
        Escape: closeLightbox,
        ArrowLeft: () => moveLightbox(-1),
        ArrowRight: () => moveLightbox(1),
        '+': () => zoomBy(1.4),
        '=': () => zoomBy(1.4),
        '-': () => zoomBy(1 / 1.4),
        '0': () => setView(FIT)
      }
      const act = keys[e.key]
      if (!act || (video.current && e.key !== 'Escape')) return
      e.preventDefault()
      e.stopPropagation() // Esc here is for this, not for what's behind it
      act()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [!box])

  // React's wheel handler is passive, and this one has to stop the page from scrolling.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (video.current) return
      e.preventDefault()
      zoomBy(Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [!box])

  if (!box || !item) return null
  const many = box.items.length > 1
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={item.title}>
      <header className="lightbox__bar">
        <strong className="lightbox__title">{item.title}</strong>
        {many && <span className="small">{box.index + 1} / {box.items.length}</span>}
        <span className="grow" />
        {!item.video && (
          <>
            <button className="icon-btn" title={L('ui.lightbox.zoomOut')} aria-label={L('ui.lightbox.zoomOut2')} onClick={() => zoomBy(1 / 1.4)}>−</button>
            <span className="small lightbox__zoom">{Math.round(view.scale * 100)}%</span>
            <button className="icon-btn" title={L('ui.lightbox.zoomIn')} aria-label={L('ui.lightbox.zoomIn2')} onClick={() => zoomBy(1.4)}>+</button>
          </>
        )}
        {asks && (
          <button
            className="btn btn--sm btn--ghost"
            onClick={() => {
              closeLightbox()
              openPanel({ kind: 'picture', id: item.artifact!.id })
            }}
          >
            <Icon name="pointer" size={14} /> {L('ui.lightbox.askForAChange')}
          </button>
        )}
        {item.artifact && canSave && (
          <button className="btn btn--sm btn--ghost" title={item.artifact.name} onClick={() => saveArtifact(item.artifact!)}>
            <Icon name="down" size={14} /> {saveLabel()}
          </button>
        )}
        <button className="icon-btn" title={L('ui.lightbox.closeEsc')} aria-label={L('ui.lightbox.close')} onClick={closeLightbox}>
          <Icon name="x" size={16} />
        </button>
      </header>
      <div
        className={`lightbox__stage ${view.scale > 1 ? 'is-zoomed' : ''}`}
        ref={stage}
        onClick={(e) => {
          if (e.target === e.currentTarget && !dragged.current) closeLightbox()
          dragged.current = false
        }}
        onPointerDown={(e) => {
          if (view.scale === 1 || item.video) return
          drag.current = { x: e.clientX - view.x, y: e.clientY - view.y, moved: false }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          // Captured only now: from the press, a click on the image would count as a click on the stage.
          if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId)
          d.moved = true
          setView((v) => ({ ...v, x: e.clientX - d.x, y: e.clientY - d.y }))
        }}
        onPointerUp={() => {
          dragged.current = !!drag.current?.moved
          drag.current = null
        }}
      >
        {item.video ? (
          <video src={item.url} controls autoPlay />
        ) : (
          <Picture title={item.title} url={item.url}>
            {({ attempt, frame, img }) => (
              <img
                key={attempt}
                {...frame}
                {...img}
                tabIndex={-1}
                alt={item.title}
                draggable={false}
                // Right-click here: the two ways out of the app. (In a reply there is a third, the prompt.)
                onContextMenu={(e) => {
                  e.preventDefault()
                  openImageMenu({ url: item.url, title: item.title, surface: 'gallery' }, { x: e.clientX, y: e.clientY })
                }}
                style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
                onDoubleClick={(e) => {
                  if (view.scale > 1) return setView(FIT)
                  const shown = e.currentTarget
                  zoomBy(Math.max(1.5, shown.naturalWidth / shown.clientWidth), { x: e.clientX, y: e.clientY })
                }}
              />
            )}
          </Picture>
        )}
      </div>
      {many && (
        <>
          <button className="lightbox__nav lightbox__nav--prev" aria-label={L('ui.lightbox.previous')} onClick={() => moveLightbox(-1)}>‹</button>
          <button className="lightbox__nav lightbox__nav--next" aria-label={L('ui.lightbox.next')} onClick={() => moveLightbox(1)}>›</button>
        </>
      )}
    </div>
  )
}
