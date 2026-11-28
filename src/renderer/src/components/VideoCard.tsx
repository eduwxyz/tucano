// The card of a video the person attached: the same card as any file, with where its preparation
// stands in one plain line (and the one thing that can be done about it). The status comes from the
// core's artifact events; a card that opens without one asks for it once.
import { useEffect, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { VideoStatus } from '../../../shared/video'
import { amAdmin, loadVideoStatus, openPanel, videoRetry, useStore, type Artifact } from '../store'
import { bytes } from './FileViewer'
import { Icon } from './ui'
import { needGeminiText, openSettingsAt } from './VideoAttach'
import { useVoice } from './VoiceSetup'

// `percent` is drawn beside the text but kept out of the live region: a screen reader isn't told every step.
type Line = { text: string; percent?: string; hint?: string; action?: { label: string; run: () => void } }

const WORKING: Record<string, () => string> = {
  copying: () => L('Preparando o vídeo…', 'Getting the video ready…'),
  frames: () => L('Olhando as cenas…', 'Looking at the scenes…'),
  listening: () => L('Ouvindo o áudio…', 'Listening to the audio…'),
  'gemini-upload': () => L('Enviando ao Gemini…', 'Sending to Gemini…'),
  'gemini-watching': () => L('O Gemini está assistindo…', 'Gemini is watching…')
}

// What a failed or unfinished state says, and its one action. Never the core's own error text.
// A video refused before its file was copied (`kept` false) has nothing to prepare again, so it is never offered "Try again".
function failedLine(reason: 'format' | 'too-big' | 'no-engine' | 'other', ctx: { admin: boolean; gemini: boolean; id: string; kept: boolean }): Line {
  const retry = { label: L('Tentar de novo', 'Try again'), run: () => videoRetry(ctx.id) }
  const connect = { label: L('Conectar o Gemini', 'Connect Gemini'), run: () => openSettingsAt('app-video') }
  if (reason === 'other') return ctx.kept ? { text: L('Não deu para preparar esse vídeo.', "I couldn't get this video ready."), action: retry } : { text: L('Não deu para receber esse vídeo. Anexe de novo.', "I couldn't take this video in. Attach it again.") }
  // Without an admin to connect Gemini, trying again can't change the answer, so there is no button.
  if (reason === 'format' && !ctx.admin && !ctx.gemini) return { text: L('Não consegui abrir esse formato aqui. Peça a um administrador para conectar o Gemini.', "I can't open this format here. Ask an admin to connect Gemini.") }
  if (reason === 'format') {
    const action = ctx.admin && !ctx.gemini ? connect : ctx.kept ? retry : undefined
    return { text: L('Não consegui abrir esse formato aqui.', "I can't open this format here."), ...(action ? { action } : {}) }
  }
  // Too big for this computer, or a server that can't open videos itself: Gemini is the way, and once it is connected, trying again is.
  if (ctx.gemini) return ctx.kept ? { text: L('Agora o Gemini está conectado.', 'Gemini is connected now.'), action: retry } : { text: L('Agora o Gemini está conectado. Anexe o vídeo de novo.', 'Gemini is connected now. Attach the video again.') }
  const text = reason === 'too-big' ? needGeminiText(ctx.admin) : ctx.admin ? L('Este servidor não consegue abrir vídeos sozinho. Conecte o Gemini para os agentes entenderem vídeos.', "This server can't open videos on its own. Connect Gemini so the agents can understand videos.") : needGeminiText(false)
  return { text, ...(ctx.admin ? { action: connect } : {}) }
}

function lineOf(status: VideoStatus, ctx: { admin: boolean; gemini: boolean; id: string; voiceReady: boolean; kept: boolean }): Line {
  if (status.phase === 'failed') return failedLine(status.reason, ctx)
  if (status.phase !== 'ready') {
    const base = (WORKING[status.phase] ?? WORKING.copying!)()
    // A 0% says nothing the phase doesn't, so the number waits until there is progress to show.
    const percent = status.pct !== undefined && status.pct > 0 ? `${Math.round(status.pct)}%` : undefined
    return { text: base, ...(percent ? { percent } : {}), hint: L('O agente responde assim que o vídeo ficar pronto.', 'The agent answers as soon as the video is ready.') }
  }
  if (status.noVoice) {
    const text = L('Não consegui ouvir a fala do vídeo.', "I couldn't hear what's said in the video.")
    if (ctx.voiceReady) return { text, action: { label: L('Transcrever agora', 'Transcribe now'), run: () => videoRetry(ctx.id) } }
    return { text, ...(ctx.admin ? { action: { label: L('Baixar o modelo de voz', 'Download the voice model'), run: () => openSettingsAt('app-dictation') } } : {}) }
  }
  const text = L('Pronto para os agentes', 'Ready for the agents')
  if (status.fellBack) return { text, hint: L('O Gemini não respondeu; preparei aqui mesmo.', "Gemini didn't answer; I prepared it here.") }
  return { text, ...(status.engine === 'gemini' ? { hint: L('pelo Gemini', 'by Gemini') } : {}) }
}

export function VideoCard({ a, open, save }: { a: Artifact; open: boolean; save: ReactNode }): ReactNode {
  const status = useStore((s) => s.videos[a.id])
  const admin = useStore(amAdmin)
  const gemini = useStore((s) => !!s.settings.videoGemini)
  // Only a video with no speech transcript needs to know whether dictation's model has arrived.
  const needVoice = status?.phase === 'ready' && !!status.noVoice
  useEffect(() => loadVideoStatus(a.id), [a.id])
  const show = (): void => openPanel({ kind: 'artifact', id: a.id })
  const working = status && status.phase !== 'ready' && status.phase !== 'failed' ? status : null
  const pct = working?.pct
  const kept = a.size > 0
  return (
    <div className={`artifact-card video-card ${open ? 'is-open' : ''}`}>
      <div className="video-card__body">
        <button className="artifact-card__main" onClick={show}>
          <span className="artifact-card__icon">
            <Icon name="play" size={16} />
          </span>
          <span className="artifact-card__text">
            <strong>{a.title}</strong>
            <span className="muted small">
              {L('Vídeo', 'Video')}
              {kept && ` · ${bytes(a.size)}`}
            </span>
          </span>
        </button>
        {status && (needVoice ? <VoiceLine id={a.id} status={status} admin={admin} gemini={gemini} kept={kept} /> : <StatusLine line={lineOf(status, { admin, gemini, id: a.id, voiceReady: false, kept })} />)}
        {working && (
          <div
            className={`video-card__bar ${pct === undefined ? 'is-indeterminate' : ''}`}
            role="progressbar"
            aria-label={L('Preparando o vídeo', 'Getting the video ready')}
            aria-valuemin={0}
            aria-valuemax={100}
            {...(pct === undefined ? {} : { 'aria-valuenow': Math.round(pct) })}
          >
            <i style={pct === undefined ? undefined : { width: `${Math.min(100, Math.max(0, pct))}%` }} />
          </div>
        )}
      </div>
      <button className="artifact-card__open" onClick={show}>
        {L('Abrir', 'Open')}
      </button>
      {save}
    </div>
  )
}

// Split out so dictation's state is read only for the card that has a use for it.
function VoiceLine({ id, status, admin, gemini, kept }: { id: string; status: VideoStatus; admin: boolean; gemini: boolean; kept: boolean }): ReactNode {
  const voiceReady = !!useVoice()?.ready
  return <StatusLine line={lineOf(status, { admin, gemini, id, voiceReady, kept })} />
}

// One line, announced when it changes; its action (at most one) sits at the end of it.
function StatusLine({ line }: { line: Line }): ReactNode {
  return (
    <div className="video-card__state small">
      <span>
        <span role="status" aria-live="polite">
          {line.text}
        </span>
        {line.percent && <span aria-hidden="true"> {line.percent}</span>}
        {line.hint && <span className="muted"> · {line.hint}</span>}
      </span>
      {line.action && (
        <button type="button" className="link" onClick={line.action.run}>
          {line.action.label}
        </button>
      )}
    </div>
  )
}
