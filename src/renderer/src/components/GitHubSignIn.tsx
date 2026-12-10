import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { GITHUB_APP } from '../../../shared/connector-catalog'
import { githubSignInCheck, githubSignInStart, openExternal } from '../store'
import { Icon } from './ui'

type Phase = { at: 'idle' } | { at: 'code'; attempt: string; userCode: string; verificationUri: string; wait: number } | { at: 'saving' } | { at: 'install' } | { at: 'done' }

const errorOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking.*?: /, '').replace(/^Error: /, '')

// Signing in to GitHub by code, with Tucano's app ("Tucano Agents"): a button, then the code to type at
// github.com/login/device (copied, with a button that opens the page), checked until it's allowed. `finish` puts
// the access where it goes (a new connector, the team's, one's own) and says whether the app is on any repository
// yet: when it isn't, the agents would see none, so this says where to install it before `onDone`.
export function GitHubSignIn({ finish, onDone, label, secondary = false }: { finish: (attempt: string) => Promise<{ installed: boolean }>; onDone?: () => void; label?: string; secondary?: boolean }): ReactNode {
  const [phase, setPhase] = useState<Phase>({ at: 'idle' })
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const finishRef = useRef(finish)
  finishRef.current = finish
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  // Whether this is still on screen. The checks stop with the code (a new attempt, Cancelar); what comes after an
  // allowed code (saving the access, closing) runs to the end whatever the phase turns into meanwhile.
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => void (shown.current = false)
  }, [])

  const save = async (attempt: string): Promise<void> => {
    setPhase({ at: 'saving' })
    try {
      const { installed } = await finishRef.current(attempt)
      if (!shown.current) return
      setPhase({ at: installed ? 'done' : 'install' })
      if (installed) doneRef.current?.()
    } catch (e) {
      if (shown.current) (setError(errorOf(e)), setPhase({ at: 'idle' }))
    }
  }

  // While the code is shown: ask the core (which asks GitHub) at the pace GitHub sets, until it's allowed.
  const attempt = phase.at === 'code' ? phase.attempt : undefined
  const firstWait = phase.at === 'code' ? phase.wait : 5
  useEffect(() => {
    if (!attempt) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const check = (wait: number): void => {
      timer = setTimeout(() => {
        void githubSignInCheck(attempt).then(
          (r) => {
            if (stopped) return
            if ('wait' in r) return check(r.wait)
            void save(attempt)
          },
          (e: unknown) => !stopped && (setError(errorOf(e)), setPhase({ at: 'idle' }))
        )
      }, wait * 1000)
    }
    check(firstWait)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [attempt])

  const start = (): void => {
    setError('')
    void githubSignInStart().then(
      (c) => {
        setPhase({ at: 'code', attempt: c.attempt, userCode: c.userCode, verificationUri: c.verificationUri, wait: c.interval })
        void navigator.clipboard?.writeText(c.userCode).then(() => setCopied(true), () => {})
      },
      (e: unknown) => setError(errorOf(e))
    )
  }

  return (
    <div className="gh-sign-in">
      {phase.at === 'idle' && (
        <button type="button" className={secondary ? 'btn btn--sm' : 'btn btn--primary'} onClick={start}>
          <Icon name="code" size={14} /> {label ?? L('ui.gitHubSignIn.signInWithGithub')}
        </button>
      )}
      {phase.at === 'code' && (
        <div className="gh-sign-in__code">
          <span className="small">{L('ui.gitHubSignIn.openGithubAndTypeThisCode')}</span>
          <div className="row">
            <code className="gh-sign-in__value" aria-label={L('ui.gitHubSignIn.code')}>
              {phase.userCode}
            </code>
            <button type="button" className="btn btn--sm" onClick={() => void navigator.clipboard?.writeText(phase.userCode).then(() => setCopied(true), () => {})}>
              {copied ? L('ui.gitHubSignIn.copied') : L('ui.gitHubSignIn.copy')}
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => openExternal(phase.verificationUri)}>
              {L('ui.gitHubSignIn.openGithub')}
            </button>
          </div>
          <div className="row">
            <span className="hint grow">{L('ui.gitHubSignIn.waitingForYouToAllowTucano')}</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setPhase({ at: 'idle' })}>
              {L('ui.gitHubSignIn.cancel')}
            </button>
          </div>
        </div>
      )}
      {phase.at === 'saving' && <span className="small muted">{L('ui.gitHubSignIn.connecting')}</span>}
      {phase.at === 'install' && (
        <div className="gh-sign-in__code">
          <span className="small">
            {L('ui.gitHubSignIn.signedInTheRepositoriesAre')}
          </span>
          <div className="row">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => openExternal(GITHUB_APP.install)}>
              {L('ui.gitHubSignIn.installOnGithub')}
            </button>
            <button type="button" className="btn btn--sm" onClick={() => (setPhase({ at: 'done' }), doneRef.current?.())}>
              {L('ui.gitHubSignIn.done')}
            </button>
          </div>
        </div>
      )}
      {phase.at === 'done' && !onDone && <span className="small muted">{L('ui.gitHubSignIn.connectedThroughGithub')}</span>}
      {error && <p className="note note--error">{error}</p>}
    </div>
  )
}
