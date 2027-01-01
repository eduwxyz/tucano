// A harness's sign-in on Tucano as a server, from the browser (src/core/login-terminal.ts): the CLI's
// login runs in the server's own terminal, and this window shows its screen, the page to open and
// the code to type there, and sends back what the person types (a code to paste, a menu's arrows).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { ENGINES, loginAccount, loginEngine, loginInput, loginScreen, openExternal, refreshEngines, showLogin, stopLogin, toast, useLoginShown, type LoginKey, type LoginScreen } from '../store'
import { Modal } from './Modal'
import { Icon } from './ui'

const copy = (text: string): void =>
  void navigator.clipboard.writeText(text).then(
    () => toast(L('ui.loginTerminal.copied')),
    () => toast(L('ui.loginTerminal.iCouldntCopy'))
  )

export function LoginHost(): ReactNode {
  const shown = useLoginShown()
  return shown ? <LoginWindow key={shown.id} first={shown} /> : null
}

function LoginWindow({ first }: { first: LoginScreen }): ReactNode {
  const [s, setS] = useState(first)
  const [text, setText] = useState('')
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const label = ENGINES[s.engine].label
  const running = s.state === 'running'
  // The page and the code are drawn as controls below; keep the terminal lines about the rest.
  const deviceLines = s.lines.filter((line) =>
    !line.startsWith(`${L('ui.loginTerminal.page')} `) && !line.startsWith(`${L('ui.loginTerminal.code')} `)
  )

  useEffect(() => {
    if (!running) return
    timer.current = setInterval(() => {
      void loginScreen().then((now) => {
        if (!now) return
        // Another sign-in started (one at a time): this one is over.
        if (now.id !== first.id) return setS((was) => ({ ...was, state: 'cancelled', error: L('ui.loginTerminal.anotherSignInTookItsPlace') }))
        setS(now)
        if (now.state === 'done') refreshEngines()
      })
    }, 800)
    return () => clearInterval(timer.current)
  }, [running, first.id])

  const send = (input: { text?: string; key?: LoginKey; enter?: boolean }): void =>
    void loginInput(s.id, input).then((now) => now && setS(now))
  const close = (): void => {
    if (running) stopLogin(s.id)
    showLogin(null)
  }
  const again = (): void => {
    if (s.kind === 'device' && s.account) {
      void loginAccount(s.account).then((r) => { if (r.screen) showLogin(r.screen) })
    } else void loginEngine(s.engine)
  }

  return (
    <Modal usage="sign_in" title={L('ui.loginTerminal.signInToLabel', { label })} onClose={close} className="login-term">
      {s.state === 'done' ? (
        <p className="note note--ok">
          <Icon name="check" size={14} /> {L('ui.loginTerminal.doneLabelIsConnected', { label })}
        </p>
      ) : (
        <>
          <p className="small modal__lead">
            {s.hint ??
              (s.code
                ? L('ui.loginTerminal.openThePageSignInToYourAccount')
                : L('ui.loginTerminal.openThePageAndSignInToYour'))}
          </p>
          {s.kind !== 'device' && (s.url || s.code) && (
            <div className="login-term__go">
              {s.url && (
                <button className="btn btn--primary btn--sm" onClick={() => openExternal(s.url!)}>
                  {L('ui.loginTerminal.openTheSignInPage')}
                </button>
              )}
              {s.url && (
                <button className="btn btn--ghost btn--sm" onClick={() => copy(s.url!)}>
                  <Icon name="copy" size={13} /> {L('ui.loginTerminal.copyLink')}
                </button>
              )}
              {s.code && (
                <button className="login-term__code" onClick={() => copy(s.code!)} title={L('ui.loginTerminal.copyTheCode')}>
                  <span className="mono">{s.code}</span> <Icon name="copy" size={13} />
                </button>
              )}
            </div>
          )}
        </>
      )}
      {s.kind === 'device' ? (
        <div className="login-term__screen login-term__screen--device" aria-label={L('ui.loginTerminal.signInScreen')}>
          <pre className="login-term__lines" aria-live="polite">
            {deviceLines.join('\n')}
          </pre>
          {(s.url || s.code) && (
            <div className="login-term__device-controls">
              {s.url && (
                <button
                  type="button"
                  className="login-term__url"
                  onClick={() => openExternal(s.url!)}
                  aria-label={L('ui.loginTerminal.openTheVerificationPageUrl', { url: s.url })}
                >
                  <span className="mono login-term__url-text">{s.url}</span> <span className="login-term__open" aria-hidden="true"><Icon name="globe" size={13} /></span>
                </button>
              )}
              {s.code && (
                <button
                  type="button"
                  className="login-term__code login-term__code--device"
                  onClick={() => copy(s.code!)}
                  aria-label={L('ui.loginTerminal.copyTheDeviceCodeCode', { code: s.code })}
                >
                  <span className="mono">{s.code}</span> <span className="login-term__clip" aria-hidden="true"><Icon name="copy" size={13} /></span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <pre className="login-term__screen" aria-label={L('ui.loginTerminal.signInScreen')} aria-live="polite">
          {s.lines.join('\n') || L('ui.loginTerminal.opening')}
        </pre>
      )}
      {running && s.kind !== 'device' && (
        <>
          <form
            className="row login-term__type"
            onSubmit={(e) => {
              e.preventDefault()
              send({ text, enter: true })
              setText('')
            }}
          >
            <input className="grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={L('ui.loginTerminal.pasteTheCodeOrTypeHere')} autoComplete="off" spellCheck={false} />
            <button className="btn btn--sm" type="submit">
              {L('ui.loginTerminal.send')}
            </button>
          </form>
          <div className="login-term__keys" aria-label={L('ui.loginTerminal.keys')}>
            {(
              [
                ['up', '↑', L('ui.loginTerminal.up')],
                ['down', '↓', L('ui.loginTerminal.down')],
                ['left', '←', L('ui.loginTerminal.left')],
                ['right', '→', L('ui.loginTerminal.right')],
                ['tab', 'Tab', 'Tab'],
                ['enter', 'Enter', 'Enter'],
                ['esc', 'Esc', 'Esc']
              ] as const
            ).map(([key, face, name]) => (
              <button key={key} className="btn btn--ghost btn--sm" aria-label={name} onClick={() => send({ key })}>
                {face}
              </button>
            ))}
          </div>
        </>
      )}
      {s.kind === 'device' && running && (
        <p className="small muted" role="status">{L('ui.loginTerminal.waitingForAuthorization')}</p>
      )}
      {(s.state === 'failed' || s.state === 'cancelled') && (
        <div className="row">
          <span className="small grow field__error">{s.error ?? L('ui.loginTerminal.signInWasStopped')}</span>
          <button className="btn btn--sm btn--primary" onClick={again}>
            {L('ui.loginTerminal.tryAgain')}
          </button>
        </div>
      )}
      {!running && (
        <div className="row row--end">
          <button className="btn btn--sm" onClick={close}>
            {L('ui.loginTerminal.close')}
          </button>
        </div>
      )}
    </Modal>
  )
}
