// Turning dictation on: pick a model, and the app downloads it, with a bar and a way to stop.
// The same piece in the balloon over the microphone and in Settings.
import { useEffect, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { updateSettings, useStore, voiceCancelDownload, voiceDownload, voiceStatus, windowless, type VoiceModelId, type VoiceStatus } from '../store'
import { Icon } from './ui'

export const VOICE_CHOICES = (): { id: VoiceModelId; name: string; size: string; about: string }[] => [
  { id: 'recommended', name: L('ui.voiceSetup.recommended'), size: '574 MB', about: L('ui.voiceSetup.mostAccurateInAnyLanguage') },
  { id: 'light', name: L('ui.voiceSetup.light'), size: '190 MB', about: windowless() ? L('ui.voiceSetup.onAServerTranscriptionIs') : L('ui.voiceSetup.downloadsFasterAndGetsABit') }
]

// Where the audio becomes text: on a server (Tucano Pro's), the server, on a few shared processors, where the
// Recommended model takes most of a minute for one sentence (measured: 47 s for 8 s of speech; the Light one, 9 s).
export const VOICE_WHERE = (): string =>
  windowless()
    ? L('ui.voiceSetup.audioIsTranscribedOnlyOn')
    : L('ui.voiceSetup.audioBecomesTextOnThisComputer')

// Dictation's state, read again whenever the core says it changed.
export function useVoice(): VoiceStatus | null {
  const rev = useStore((s) => s.voiceRev)
  const voice = useStore((s) => s.settings.voice)
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  useEffect(() => void voiceStatus().then(setStatus), [rev, voice])
  return status
}

const mb = (n: number): string => `${Math.round(n / 1_000_000)} MB`

export function VoiceSetup({ status, after }: { status: VoiceStatus; after?: ReactNode }): ReactNode {
  const [pick, setPick] = useState<VoiceModelId>('recommended')
  const d = status.downloading
  if (d)
    return (
      <div className="voice-setup">
        <div className="voice-setup__bar" role="progressbar" aria-valuemin={0} aria-valuemax={d.total} aria-valuenow={d.received}>
          <i style={{ width: `${Math.min(100, (d.received / d.total) * 100)}%` }} />
        </div>
        <div className="voice-setup__row">
          <span className="small muted">
            {L('ui.voiceSetup.downloadingTheVoiceModel')} · {mb(d.received)} {L('ui.voiceSetup.of')} {mb(d.total)}
          </span>
          <button className="btn btn--ghost btn--xs" onClick={() => void voiceCancelDownload()}>
            {L('ui.voiceSetup.cancel')}
          </button>
        </div>
      </div>
    )
  return (
    <div className="voice-setup">
      <div className="voice-setup__choices" role="radiogroup">
        {VOICE_CHOICES().map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={pick === c.id} className={`voice-choice ${pick === c.id ? 'is-on' : ''}`} onClick={() => setPick(c.id)}>
            <span>
              <b>{c.name}</b> <span className="muted">· {c.size}</span>
            </span>
            <small>{c.about}</small>
          </button>
        ))}
      </div>
      {status.error && <p className="field__error">{status.error}</p>}
      <div className="voice-setup__actions">
        <button className="btn btn--primary btn--sm" onClick={() => void voiceDownload(pick)}>
          <Icon name="mic" size={13} /> {status.error ? L('ui.voiceSetup.tryAgain') : L('ui.voiceSetup.turnDictationOn')}
        </button>
        {after}
      </div>
    </div>
  )
}

// Over the microphone, the first time: what it is, and the way to turn it on (or not see it again).
export function VoicePopover({ status, onClose }: { status: VoiceStatus; onClose: () => void }): ReactNode {
  const platform = useStore((s) => s.platform)
  const voice = useStore((s) => s.settings.voice)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => void (e.key === 'Escape' && onClose())
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const key = (space: string): string => (platform === 'mac' ? `⌥ ${space}` : `Ctrl+${space}`)
  return (
    <div className="voice-pop" role="dialog" aria-label={L('ui.voiceSetup.dictateMessages')}>
      <button className="voice-pop__close icon-btn" aria-label={L('ui.voiceSetup.close')} onClick={onClose}>
        <Icon name="x" size={13} />
      </button>
      {status.ready ? (
        <>
          <b>{L('ui.voiceSetup.readyToDictate')}</b>
          <p className="small muted">{L('ui.voiceSetup.useTheMicrophoneOrKey2To', { key: key(L('ui.voiceSetup.spaceKey')) })}</p>
          <button className="btn btn--sm" onClick={onClose}>
            {L('ui.voiceSetup.gotIt')}
          </button>
        </>
      ) : (
        <>
          <b>{L('ui.voiceSetup.dictateMessages')}</b>
          <p className="small muted">{windowless() ? L('ui.voiceSetup.speakInsteadOfTypingItRuns') : L('ui.voiceSetup.speakInsteadOfTypingItRuns2')}</p>
          <VoiceSetup status={status} />
          <button className="text-btn voice-pop__hide" onClick={() => (onClose(), updateSettings({ voice: { ...voice, hidden: true } }))}>
            {L('ui.voiceSetup.dontShowTheMicrophone')}
          </button>
        </>
      )}
    </div>
  )
}
