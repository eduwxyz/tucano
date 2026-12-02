// Settings > General > Video: how an attached video gets understood, and the Gemini key that lets
// the bigger ones through. Drawn as one of the page's own groups (a lead, then rows in one box).
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { amAdmin, openExternal, setVideoKey, useStore } from '../store'
import { openSettingsAt } from './VideoAttach'
import { useVoice } from './VoiceSetup'

const KEY_URL = 'https://aistudio.google.com/apikey'

export function VideoSettings(): ReactNode {
  const gemini = useStore((s) => !!s.settings.videoGemini)
  const admin = useStore(amAdmin)
  const voice = useVoice()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = (value: string | null): void => {
    setBusy(true)
    setError('')
    setVideoKey(value)
      .then(() => setKey(''))
      .catch((e: unknown) => setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)))
      .finally(() => setBusy(false))
  }
  return (
    <div className="settings-group">
      <p className="settings-group__lead">
        {L('Anexe um vídeo na conversa e seus agentes entendem o que acontece nele: uma gravação de tela, uma reunião, um vídeo de cliente.', "Attach a video to the conversation and your agents understand what happens in it: a screen recording, a meeting, a customer's video.")}
      </p>
      <div className="settings-group__box">
        {gemini ? (
          <>
            <div className="row">
              <span className="tag tag--ok">{L('Gemini conectado', 'Gemini connected')}</span>
              <div className="grow">
                <div>
                  <strong>{L('O Gemini assiste seus vídeos', 'Gemini watches your videos')}</strong> <span className="muted">· {L('de até 1 GB', 'up to 1 GB')}</span>
                </div>
                <div className="muted small">{L('Os vídeos anexados são enviados ao Google e ficam lá por até 48 horas.', 'Attached videos are sent to Google and stay there for up to 48 hours.')}</div>
              </div>
              {admin && (
                <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => save(null)}>
                  {L('Desconectar', 'Disconnect')}
                </button>
              )}
            </div>
            <div className="row">
              <span className="tag">{L('Plano B', 'Plan B')}</span>
              <div className="grow muted small">{L('Se o Gemini não responder, vídeos de até 100 MB são entendidos neste computador.', "If Gemini doesn't answer, videos up to 100 MB are understood on this computer.")}</div>
            </div>
            {error && <p className="note note--error">{error}</p>}
          </>
        ) : (
          <>
            <div className="row">
              <span className="tag tag--ok">{L('Funcionando', 'Working')}</span>
              <div className="grow">
                <div>
                  <strong>{L('Neste computador', 'On this computer')}</strong> <span className="muted">· {L('vídeos de até 100 MB', 'videos up to 100 MB')}</span>
                </div>
                <div className="muted small">{L('Os agentes veem as cenas e leem a fala. Nada sai daqui.', 'Agents see the scenes and read the speech. Nothing leaves here.')}</div>
              </div>
            </div>
            {voice && !voice.ready && (
              <div className="row">
                <span className="tag tag--warn">{L('Sem a fala', 'No speech')}</span>
                <div className="grow muted small">{L('O modelo de voz ainda não foi baixado: os agentes veem o vídeo, mas não ouvem o que é dito.', "The voice model hasn't been downloaded yet: agents see the video but don't hear what is said.")}</div>
                {admin && (
                  <button className="btn btn--sm" onClick={() => openSettingsAt('app-dictation')}>
                    {L('Ativar o ditado', 'Turn on dictation')}
                  </button>
                )}
              </div>
            )}
            {admin ? (
              <div>
                <label className="field">
                  <span className="field__label">{L('Vídeos maiores: conecte o Gemini', 'Bigger videos: connect Gemini')}</span>
                  {/* Said before the key is pasted: where the videos go is the first thing to know, not a footnote. */}
                  <span className="hint hint--warn">{L('Com o Gemini, seus vídeos saem deste computador e vão para o Google.', 'With Gemini, your videos leave this computer and go to Google.')}</span>
                  <div className="row">
                    <input className="grow" type="password" autoComplete="off" spellCheck={false} value={key} placeholder={L('Cole a chave aqui', 'Paste the key here')} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && key.trim() && !busy && save(key)} />
                    <button className="btn" disabled={busy || !key.trim()} onClick={() => save(key)}>
                      {busy ? L('Conferindo…', 'Checking…') : L('Salvar', 'Save')}
                    </button>
                  </div>
                  <span className="hint hint--flow">
                    {L('Vídeos de até 1 GB. ', 'Videos up to 1 GB. ')}
                    <a className="link" href={KEY_URL} target="_blank" rel="noreferrer" onClick={(e) => (e.preventDefault(), openExternal(KEY_URL))}>
                      {L('Pegar uma chave grátis', 'Get a free key')}
                    </a>
                    {L('. O app confere a chave antes de guardar.', '. The app checks the key before saving it.')}
                  </span>
                </label>
                {error && <p className="note note--error">{error}</p>}
              </div>
            ) : (
              <p className="muted small">{L('Peça a um administrador para conectar o Gemini.', 'Ask an admin to connect Gemini.')}</p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
