// Settings › Agents: turn the read-only Proton Pass Vault source on and keep its AI access token
// in the Cofre's encrypted secret store. The token is never shown again after it is saved.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { amAdmin, checkProtonPass, protonPass, saveProtonPass, updateSettings, useStore } from '../store'
import { Card, Field, Toggle } from './Pages'
import { Icon } from './ui'

const stateText = (state: string): string =>
  state === 'connected'
    ? L('ui.protonPass.connected')
    : state === 'cli-missing'
      ? L('ui.protonPass.notInstalled')
      : state === 'expired'
        ? L('ui.protonPass.refused')
        : L('ui.protonPass.notConnected')

export function ProtonPassCard(): ReactNode {
  // Unset is on in the core: only an explicit false turns the source off.
  const on = useStore((s) => s.settings.protonPass !== false)
  const admin = useStore(amAdmin)
  const [connection, setConnection] = useState<Awaited<ReturnType<typeof protonPass>>>()
  const [token, setToken] = useState('')
  const [vault, setVault] = useState('')
  const [error, setError] = useState('')
  const tokenRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!admin) return
    void protonPass().then(setConnection).catch(() => setConnection(undefined))
    // A saved token is only a claim. The CLI check is what makes the state honest.
    void checkProtonPass().then(setConnection).catch(() => {})
  }, [admin])

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const typed = tokenRef.current?.value?.trim() ?? ''
    setError('')
    try {
      const saved = await saveProtonPass({
        ...(typed ? { token: typed } : {}),
        ...(vault.trim() ? { vault: vault.trim() } : {}),
      })
      setConnection(saved)
      setToken('')
      if (tokenRef.current) tokenRef.current.value = ''
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const check = async (): Promise<void> => {
    setError('')
    try {
      setConnection(await checkProtonPass())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const missing = connection?.state === 'cli-missing'

  return (
    <Card
      title="Proton Pass"
      section="agents-proton-pass"
      lead={L('ui.protonPass.lead')}
    >
      <div className="key-row">
        <Icon name="key" />
        <div className="grow">
          <strong>{L('ui.protonPass.title')}</strong>
          <p className="muted small">{stateText(connection?.state ?? 'not-connected')}</p>
        </div>
        <Toggle on={on} onChange={(v) => updateSettings({ protonPass: v })} label={L('ui.protonPass.title')} />
      </div>
      {connection?.hint && <p className="muted small">{L('ui.protonPass.savedToken')}: {connection.hint}</p>}
      {missing && (
        <p className="muted small">
          {L('ui.protonPass.install')}{' '}
          <a href="https://protonpass.github.io/pass-cli/" target="_blank" rel="noreferrer">{L('ui.protonPass.installLink')}</a>
        </p>
      )}
      <form onSubmit={(e) => void save(e)} className="settings-form">
        <Field label={L('ui.protonPass.tokenLabel')} hint={L('ui.protonPass.tokenHint')}>
          <input ref={tokenRef} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={L('ui.protonPass.tokenPlaceholder')} aria-label={L('ui.protonPass.tokenAria')} autoComplete="off" />
        </Field>
        <Field label={L('ui.protonPass.vaultLabel')}>
          <input value={vault} onChange={(e) => setVault(e.target.value)} placeholder="Personal" aria-label={L('ui.protonPass.vaultLabel')} />
        </Field>
        {error && <p className="field__error" role="status">{error}</p>}
        <div className="row row--end">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => void check()}>{L('ui.protonPass.check')}</button>
          <button type="submit" className="btn btn--primary btn--sm" disabled={!token.trim()}>{L('ui.protonPass.save')}</button>
        </div>
      </form>
    </Card>
  )
}
