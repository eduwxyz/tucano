// A connector added by hand, changed where it is set up: its address, or its command, arguments and variables.
// Saving keeps what the agents may do with it and its tools' classes. Saved secrets never come back to the page:
// a variable says it has a value, and only typing over it changes it.
import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import type { ConnectorAuth } from '../../../shared/types'
import { updateConnector, type Connector } from '../store'
import { Field } from './Pages'
import { Icon } from './ui'
import { Select } from './Select'

type Var = { name: string; value: string; saved: boolean } // saved: it has a value here already, kept unless typed over

export function ConnectorEdit({ c, address }: { c: Connector; address: string }): ReactNode {
  const [open, setOpen] = useState(false)
  if (!open)
    return (
      <div className="conn-modal__how">
        <strong className="small">{L('ui.pages.howItRuns')}</strong>
        <span className="mono small conn-modal__address">{address}</span>
        {c.kind === 'stdio' && <span className="muted small">{L('ui.pages.localConnectorRunsAProcess')}</span>}
        <div>
          <button className="btn btn--sm" onClick={() => setOpen(true)}>
            <Icon name="edit" size={13} /> {L('ui.connectorEdit.edit')}
          </button>
        </div>
      </div>
    )
  return <Form c={c} onDone={() => setOpen(false)} />
}

function Form({ c, onDone }: { c: Connector; onDone: () => void }): ReactNode {
  const [name, setName] = useState(c.name)
  const [url, setUrl] = useState(c.url ?? '')
  const [auth, setAuth] = useState<ConnectorAuth>(c.auth)
  const [token, setToken] = useState('')
  const [command, setCommand] = useState(c.command ?? '')
  const [args, setArgs] = useState((c.args ?? []).join('\n'))
  const [vars, setVars] = useState<Var[]>((c.envKeys ?? []).map((k) => ({ name: k, value: '', saved: true })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const setVar = (at: number, v: Partial<Var>): void => setVars(vars.map((x, i) => (i === at ? { ...x, ...v } : x)))

  const save = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await updateConnector(
        c.id,
        c.kind === 'remote'
          ? { name, url, auth, ...(auth === 'token' && token.trim() ? { token } : {}) }
          : {
              name,
              command,
              args: args.split('\n').map((a) => a.trim()).filter(Boolean),
              env: Object.fromEntries(vars.filter((v) => v.name.trim() && (v.saved || v.value)).map((v) => [v.name.trim(), v.saved && !v.value ? null : v.value]))
            }
      )
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '').replace(/^Error: /, '') : String(e))
      setBusy(false)
    }
  }

  return (
    <form
      className="conn-edit"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) void save()
      }}
    >
      <Field label={L('ui.pages.name')}>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {c.kind === 'remote' ? (
        <>
          <Field label={L('ui.pages.mcpServerUrl')} hint={L('ui.connectorEdit.anotherAddressAsksToSignInAgain')}>
            <input value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label={L('ui.pages.authentication')} group>
            <Select
              value={auth}
              onChange={(v) => v && setAuth(v as ConnectorAuth)}
              options={[
                { value: 'oauth', label: L('ui.pages.oauthOpensTheBrowserToAuthorize') },
                { value: 'token', label: L('ui.pages.tokenAuthorizationBearerHeader') },
                { value: 'none', label: L('ui.pages.none2') }
              ]}
              placeholder={L('ui.pages.pickAnAuthentication')}
            />
          </Field>
          {auth === 'token' && (
            <Field label="Token">
              <input type="password" value={token} placeholder={c.auth === 'token' ? L('ui.connectorEdit.savedTypeToReplace') : ''} onChange={(e) => setToken(e.target.value)} />
            </Field>
          )}
        </>
      ) : (
        <>
          <Field label={L('ui.pages.command')}>
            <input className="mono" value={command} onChange={(e) => setCommand(e.target.value)} />
          </Field>
          <Field label={L('ui.pages.arguments')} hint={L('ui.connectorEdit.oneArgumentPerLine')}>
            <textarea className="mono" rows={Math.min(8, Math.max(3, args.split('\n').length))} value={args} spellCheck={false} onChange={(e) => setArgs(e.target.value)} />
          </Field>
          <Field label={L('ui.pages.environmentVariables')} group>
            <div className="conn-edit__vars">
              {vars.map((v, i) => (
                <div key={i} className="conn-edit__var">
                  <input className="mono" aria-label={L('ui.connectorEdit.variableName')} placeholder={L('ui.connectorEdit.variableName')} value={v.name} readOnly={v.saved} onChange={(e) => setVar(i, { name: e.target.value })} />
                  <input type="password" autoComplete="off" aria-label={L('ui.connectorEdit.valueOfName', { name: v.name || L('ui.connectorEdit.variableName') })} placeholder={v.saved ? L('ui.connectorEdit.savedTypeToReplace') : L('ui.connectorEdit.value')} value={v.value} onChange={(e) => setVar(i, { value: e.target.value })} />
                  <button type="button" className="icon-btn icon-btn--sm" title={L('ui.connectorEdit.removeVariable')} aria-label={L('ui.connectorEdit.removeVariable')} onClick={() => setVars(vars.filter((_, at) => at !== i))}>
                    <Icon name="x" size={12} />
                  </button>
                </div>
              ))}
              <button type="button" className="link small" onClick={() => setVars([...vars, { name: '', value: '', saved: false }])}>
                {L('ui.connectorEdit.addVariable')}
              </button>
            </div>
          </Field>
        </>
      )}
      {error && <p className="note note--error" role="alert">{error}</p>}
      <div className="conn-edit__foot">
        <span className="muted small">{L('ui.connectorEdit.agentsKeepTheirAccess')}</span>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onDone}>
          {L('ui.pages.cancel')}
        </button>
        <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !name.trim()}>
          {busy ? L('ui.connectorEdit.saving') : L('ui.connectorEdit.saveAndReconnect')}
        </button>
      </div>
    </form>
  )
}
