// The two cards the person sees: a video they sent and a YouTube link in a finished reply.
// Neither rewrites the message, and the YouTube frame does not exist until the person clicks.
import { parseHTML } from 'linkedom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setLang } from '../src/shared/lang'

const { window, document } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node, IS_REACT_ACT_ENVIRONMENT: true })

const { createRoot } = await import('react-dom/client')
const { VideoAttachmentCard, YouTubePreviewCard } = await import('../src/renderer/src/components/VideoPreview')
const { AttachedList } = await import('../src/renderer/src/components/Attachments')

const ID = 'dQw4w9WgXcQ'
let root: Root
beforeEach(() => {
  setLang('pt')
  root = createRoot(document.getElementById('root')!)
})
afterEach(async () => {
  await act(async () => root.unmount())
  setLang('pt')
})

const draw = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(node))
}
const click = async (el: Element): Promise<void> => {
  await act(async () => void el.dispatchEvent(new window.Event('click', { bubbles: true })))
}
const q = (selector: string): Element | null => document.querySelector(selector)
const all = (selector: string): Element[] => [...document.querySelectorAll(selector)]

describe('a video the person sent', () => {
  it('plays inline with controls, metadata only and no autoplay, and keeps the file actions', async () => {
    await draw(
      <VideoAttachmentCard
        src="tucano://artifact/a1/clip.webm"
        title="Caminhada"
        name="clip.webm"
        sizeLabel="1.2 MB"
        actions={<><button type="button">Abrir</button><button type="button">Copiar</button><button type="button">Salvar…</button></>}
      />
    )
    const video = q('video')!
    expect(video.getAttribute('src')).toBe('tucano://artifact/a1/clip.webm')
    expect(video.hasAttribute('controls')).toBe(true)
    expect(video.getAttribute('preload')).toBe('metadata')
    expect(video.hasAttribute('autoplay')).toBe(false)
    expect(video.getAttribute('aria-label')).toBe('Vídeo: Caminhada')
    expect(q('.video-card')?.textContent).toContain('clip.webm')
    expect(q('.video-card')?.textContent).toContain('1.2 MB')
    expect(all('.video-card__actions button').map((b) => b.textContent)).toEqual(['Abrir', 'Copiar', 'Salvar…'])
  })
})

describe('a video waiting in the composer', () => {
  it('keeps the file chip and gives it a video glyph and label, without a player', async () => {
    await draw(<AttachedList items={[{ name: 'clip.webm', mime: 'video/webm', data: '', url: '', size: 1000 }]} onRemove={() => {}} />)
    expect(q('.composer__file-name')?.textContent).toBe('clip.webm')
    expect(q('.composer__file-glyph')?.getAttribute('aria-label')).toBe('Vídeo')
    expect(q('video')).toBeNull()
  })
})

describe('a YouTube link in a finished reply', () => {
  it('shows a poster that is an accessible link to the watch page, with no embed', async () => {
    await draw(<YouTubePreviewCard id={ID} />)
    expect(q('iframe')).toBeNull()
    expect(q('img')?.getAttribute('src')).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`)
    const link = q('a.yt-card__poster')!
    expect(link.getAttribute('href')).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noreferrer')
    expect(link.getAttribute('aria-label')).toBe('Assistir no YouTube')
    expect(link.textContent).toContain('Vídeo do YouTube')
  })

  it('opens the watch page from the poster and never builds a player', async () => {
    await draw(<YouTubePreviewCard id={ID} />)
    const link = q('a.yt-card__poster')!
    await click(link)
    expect(link.getAttribute('href')).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect(q('iframe')).toBeNull()
    expect(q('video')).toBeNull()
  })

  it('keeps the link, play glyph and title when the poster fails to load', async () => {
    await draw(<YouTubePreviewCard id={ID} />)
    await act(async () => void q('.yt-card__poster img')!.dispatchEvent(new window.Event('error', { bubbles: true })))
    expect(q('.yt-card__poster')?.textContent).toContain('Prévia indisponível')
    expect(q('.yt-card__poster')?.getAttribute('href')).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect(q('.yt-card__glyph')).toBeTruthy()
  })

  it('names the link in English when the app speaks English', async () => {
    setLang('en')
    await draw(<YouTubePreviewCard id={ID} />)
    expect(q('a.yt-card__poster')?.getAttribute('aria-label')).toBe('Watch on YouTube')
    expect(q('.yt-card__title')?.textContent).toBe('YouTube video')
  })
})
