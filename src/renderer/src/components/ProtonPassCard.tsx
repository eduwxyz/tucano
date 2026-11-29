// Settings › Agents: turn the read-only Proton Pass Vault source on and keep its AI access token
// in the Cofre's encrypted secret store. The token is never shown again after it is saved.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { checkProtonPass, protonPass, saveProtonPass, updateSettings, useStore } from '../store'
import { Card, Field, Toggle } from './Pages'
import { Icon } from './ui'

const stateText = (state: string): string =>
  state === 'connected'
    ? L('Conectado', 'Connected')
    : state === 'cli-missing'
      ? L('Proton Pass não conectado: o pass-cli não está instalado', 'Proton Pass not connected: pass-cli is not installed')
      : state === 'expired'
        ? L('Proton Pass não conectado: o token expirou', 'Proton Pass not connected: the token expired')
        : L('Proton Pass não conectado', 'Proton Pass not connected')

export function ProtonPassCard(): ReactNode {
  const on = useStore((s) => !!s.settings.protonPass)
  const [connection, setConnection] = useState<Awaited<ReturnType<typeof protonPass>>>()
  const [token, setToken] = useState('')
  const [vault, setVault] = useState('')
  const [item, setItem] = useState('')
  const [items, setItems] = useState('')
  const [error, setError] = useState('')
  const tokenRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void protonPass().then(setConnection).catch(() => setConnection(undefined))
  }, [])

  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const typed = tokenRef.current?.value?.trim() ?? ''
    setError('')
    try {
      const saved = await saveProtonPass({
        ...(typed ? { token: typed } : {}),
        ...(vault.trim() ? { vault: vault.trim() } : {}),
        ...(item.trim() ? { item: item.trim() } : {}),
        ...(items.trim() ? { items: items.split(',').map((s) => s.trim()).filter(Boolean) } : {})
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
      lead={L(
        'O Cofre lê senhas do Proton Pass só quando um agente pede, com um token de acesso de IA guardado como segredo. Cada leitura é registrada no Proton Pass com o motivo; revogar o token lá tira o acesso aqui.',
        'The Vault reads Proton Pass passwords only when an agent asks, using an AI access token kept as a secret. Each read is recorded in Proton Pass with its reason; revoking the token there removes access here.'
      )}
    >
      <div className="key-row">
        <Icon name="key" />
        <div className="grow">
          <strong>{L('Ler Proton Pass pelo Cofre', 'Read Proton Pass through the Vault')}</strong>
          <p className="muted small">{stateText(connection?.state ?? 'not-connected')}</p>
        </div>
        <Toggle on={on} onChange={(v) => updateSettings({ protonPass: v })} label={L('Ler Proton Pass pelo Cofre', 'Read Proton Pass through the Vault')} />
      </div>
      {connection?.hint && <p className="muted small">{L('Token salvo', 'Saved token')}: {connection.hint}</p>}
      {missing && (
        <p className="muted small">
          {L('Instale o pass-cli para usar esta conexão.', 'Install pass-cli to use this connection.')}{' '}
          <a href="https://protonpass.github.io/pass-cli/" target="_blank" rel="noreferrer">{L('Instruções de instalação', 'Install pass-cli')}</a>
        </p>
      )}
      <form onSubmit={(e) => void save(e)} className="settings-form">
        <Field label={L('Token de acesso de IA', 'AI access token')} hint={L('Aparece como •••• depois de salvar.', 'Shown as •••• after saving.')}>
          <input ref={tokenRef} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={L('Cole um novo token para substituir o atual', 'Paste a new token to replace the saved one')} aria-label={L('Token de acesso de IA do Proton Pass', 'Proton Pass AI access token')} autoComplete="off" />
        </Field>
        <Field label={L('Cofre do Proton Pass', 'Proton Pass vault')}>
          <input value={vault} onChange={(e) => setVault(e.target.value)} placeholder="Personal" aria-label={L('Cofre do Proton Pass', 'Proton Pass vault')} />
        </Field>
        <Field label={L('Item de exemplo', 'Example item')} hint={L('Cada item liberado no Cofre vira uma entrada separada.', 'Each item granted in the Vault becomes a separate entry.')}>
          <input value={item} onChange={(e) => setItem(e.target.value)} placeholder={L('Título do item', 'Item title')} aria-label={L('Item de exemplo do Proton Pass', 'Example Proton Pass item')} />
        </Field>
        <Field label={L('Itens permitidos pelo token', 'Items allowed by the token')} hint={L('Separados por vírgula; o que não estiver aqui não é lido.', 'Comma separated; anything outside this list is not read.')}>
          <input value={items} onChange={(e) => setItems(e.target.value)} placeholder="DB password, API key" aria-label={L('Itens permitidos pelo token', 'Items allowed by the token')} />
        </Field>
        {error && <p className="field__error" role="status">{error}</p>}
        <div className="row row--end">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => void check()}>{L('Verificar conexão', 'Check connection')}</button>
          <button type="submit" className="btn btn--primary btn--sm" disabled={!token.trim()}>{L('Salvar token', 'Save token')}</button>
        </div>
      </form>
    </Card>
  )
}
