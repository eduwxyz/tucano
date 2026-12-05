import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { toast } from '../store'
import { Card, Field } from './Pages'

// Conectar um relógio (server only): the Apple Watch shows 6 digits and has no camera, so you type
// them here, signed in; the watch then gets a key of its own (src/server/pair-watch.ts).
export function WatchCard(): ReactNode {
  const [digits, setDigits] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = digits.length === 6
  const connect = (): void => {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    void fetch('./pair/watch/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ short: digits }) })
      .then((r) => {
        if (r.ok) {
          setDigits('')
          toast(L('Relógio conectado.', 'Watch connected.'))
          return
        }
        setError(r.status === 410 ? L('Esse código não vale mais. Peça outro no relógio.', "That code isn't good anymore. Ask the watch for another.") : r.status === 429 ? L('Muitas tentativas. Espere um pouco.', 'Too many tries. Wait a little.') : L('Não consegui conectar. Tente de novo.', "I couldn't connect. Try again."))
      })
      .catch(() => setError(L('Não consegui conectar. Tente de novo.', "I couldn't connect. Try again.")))
      .finally(() => setBusy(false))
  }
  return (
    <Card title={L('Conectar um relógio', 'Connect a watch')} lead={L('No Apple Watch, abra o Tucano: ele mostra 6 números. Digite aqui pra ele entrar com a sua conta.', 'On the Apple Watch, open Tucano: it shows 6 digits. Type them here to sign it in as you.')}>
      <Field label={L('Código do relógio', 'Watch code')} error={error || null}>
        <div className="row">
          <input inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000" value={digits} onChange={(e) => (setDigits(e.target.value.replace(/\D/g, '').slice(0, 6)), setError(''))} onKeyDown={(e) => e.key === 'Enter' && connect()} />
          <button className="btn btn--primary btn--sm" disabled={!ready || busy} onClick={connect}>
            {L('Conectar', 'Connect')}
          </button>
        </div>
      </Field>
    </Card>
  )
}
