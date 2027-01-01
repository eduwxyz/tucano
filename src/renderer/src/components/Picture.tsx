// A picture from the server that the network may lose on its way. It is asked
// for again (lost-pictures.ts), and meanwhile its place says so, with a button
// for whoever doesn't want to wait.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefCallback } from 'react'

import { L } from '../../../shared/lang'
import { watchPicture } from '../lost-pictures'

interface Shown {
  // The picture's `key`: the browser only asks again for a new one.
  attempt: number
  // For what goes away while there is no picture: the picture itself, or the
  // button around it. The keyboard goes back there once it comes.
  frame: { hidden: boolean; ref: RefCallback<HTMLElement> }
  img: { onError: () => void; onLoad: () => void; src: string }
}

interface PictureProps {
  // Only what holds the picture: `frame` and `img` go there.
  children: (shown: Shown) => ReactNode
  // Of the place left without a picture.
  className?: string
  // What else could be pressed there, beside the button that asks again.
  extra?: ReactNode
  style?: CSSProperties
  title: string
  url: string
}

const PictureAt = ({ children, className = '', extra, style, title, url }: PictureProps): ReactNode => {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'here' | 'missing' | 'waits'>('here')
  // Once the button is there, it stays until the picture comes.
  const [canAsk, setCanAsk] = useState(false)
  const [asked, setAsked] = useState(false)
  const picture = useMemo(
    () =>
      watchPicture(url, {
        onHere: () => {
          setAttempt((n) => n + 1)
        },
        onLate: () => {
          setCanAsk(true)
        },
        onMissing: () => {
          setState('missing')
          setCanAsk(true)
        }
      }),
    [url]
  )
  // Nothing is asked for a picture no longer on the page.
  useEffect(() => picture.forget, [picture])

  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const place = useRef<HTMLDivElement | null>(null)
  const hadFocus = useRef(false)
  // React calls what this returns just before it takes the place off the page,
  // the last moment the browser still says where the focus is.
  const placeRef = useCallback((el: HTMLDivElement) => {
    place.current = el
    return () => {
      hadFocus.current = el.contains(document.activeElement)
      place.current = null
    }
  }, [])
  const here = state === 'here'
  useLayoutEffect(() => {
    if (!here && frame === document.activeElement) {
      place.current?.focus({ preventScroll: true })
    }
    if (here && hadFocus.current) {
      hadFocus.current = false
      frame?.focus({ preventScroll: true })
    }
  }, [frame, here])

  return (
    <>
      {children({
        attempt,
        frame: { hidden: !here, ref: setFrame },
        img: {
          onError: () => {
            setState((now) => (now === 'here' ? 'waits' : now))
            picture.lose()
          },
          onLoad: () => {
            picture.forget()
            setAsked(false)
            setCanAsk(false)
            setState('here')
          },
          src: url
        }
      })}
      {!here && (
        <div aria-label={title} className={`lost-picture ${className}`.trim()} ref={placeRef} role="group" style={style} tabIndex={-1} title={title}>
          {/* Heard only by whoever asked: a page may lose many at once. */}
          <span aria-live={asked ? 'polite' : 'off'}>{state === 'missing' ? L('ui.fileViewer.iCouldntOpenThisFile') : L('ui.workspaceManager.loading')}</span>
          <span className="lost-picture__ways">
            {canAsk && (
              <button
                className="text-btn text-btn--strong"
                onClick={() => {
                  setAsked(true)
                  setState('waits')
                  picture.ask()
                }}
                type="button"
              >
                {L('ui.conversation.tryAgain')}
              </button>
            )}
            {extra}
          </span>
        </div>
      )}
    </>
  )
}

// Another address is another picture, with nothing of the one before.
export const Picture = (props: PictureProps): ReactNode => <PictureAt key={props.url} {...props} />
