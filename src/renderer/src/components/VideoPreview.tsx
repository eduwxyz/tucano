// Cards the person can act on without leaving the conversation. Presentational only: the
// artifact card keeps its own actions. A YouTube link keeps its words and its thumbnail; the
// player opens on YouTube, because the app's file:// renderer sends no Referer and YouTube
// answers an embedded player with "Error 153: Video player configuration error".
import { L } from '../../../shared/lang'
import { useState, type ReactNode } from 'react'
import { youtubeWatchUrl } from '../../../shared/video-preview'
import { Icon } from './ui'

export function VideoAttachmentCard({ src, title, name, sizeLabel, actions }: { src: string; title: string; name: string; sizeLabel: string; actions: ReactNode }): ReactNode {
  return (
    <div className="video-card">
      <video className="video-card__player" src={src} controls preload="metadata" aria-label={`${L('Vídeo', 'Video')}: ${title}`} />
      <div className="video-card__info">
        <span className="video-card__title">{title}</span>
        <span className="small muted">{L('Vídeo', 'Video')} · {name} · {sizeLabel}</span>
      </div>
      <div className="video-card__actions artifact-card__actions">{actions}</div>
    </div>
  )
}

export function YouTubePreviewCard({ id }: { id: string }): ReactNode {
  const [posterFailed, setPosterFailed] = useState(false)
  const label = L('Assistir no YouTube', 'Watch on YouTube')
  return (
    <article className="yt-card">
      <a className="yt-card__poster" href={youtubeWatchUrl(id)} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}>
        {posterFailed ? (
          <span className="yt-card__fallback"><Icon name="play" size={22} /> {L('Prévia indisponível', 'Preview unavailable')}</span>
        ) : (
          <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" onError={() => setPosterFailed(true)} />
        )}
        <span className="yt-card__glyph" aria-hidden="true"><Icon name="play" size={20} /></span>
        <span className="yt-card__title">{L('Vídeo do YouTube', 'YouTube video')}</span>
      </a>
    </article>
  )
}
