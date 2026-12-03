// "Receber de fora" on a routine started by a call: a switch that gives it an address on the
// internet (src/core/hooks-outside.ts), the address to copy, "Trocar endereço", the secret that makes
// it take only one service's calls, and the last calls with what came of each. The same in the
// routine's card (Completo) and on its page (Leve).
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import { routineCalls, routineHookSecret, routineNewAddress, routineOutside, toast, type HookCheck, type HookResult, type Routine, type RoutineCalls } from '../store'
import { Toggle } from './Pages'

const SERVICE: Record<string, string> = { github: 'GitHub', stripe: 'Stripe', standard: 'Standard Webhooks' }

// Where each service keeps the secret, in its own words.
const WHERE = (): Record<string, string> => ({
  github: L('Cole o segredo do webhook (Secret) pra só aceitar as dele.', 'Paste the webhook secret (Secret) to accept only its calls.'),
  stripe: L('Cole o segredo de assinatura (whsec_…) pra só aceitar as dele.', 'Paste the signing secret (whsec_…) to accept only its calls.'),
  standard: L('Cole o segredo de assinatura (whsec_…) pra só aceitar as dele.', 'Paste the signing secret (whsec_…) to accept only its calls.')
})

const RESULT = (): Record<HookResult, { label: string; tone: string }> => ({
  fired: { label: L('Rodou', 'Ran'), tone: 'is-ok' },
  duplicate: { label: L('Repetida: não rodou de novo', 'Repeated: didn’t run again'), tone: '' },
  refused: { label: L('Recusada: sem o segredo certo', 'Refused: without the right secret'), tone: 'is-bad' },
  limited: { label: L('Recusada: chamadas demais', 'Refused: too many calls'), tone: 'is-bad' },
  busy: { label: L('Recusada: ainda estava rodando', 'Refused: it was still running'), tone: 'is-bad' },
  off: { label: L('Não rodou: rotina desligada', 'Didn’t run: routine off'), tone: '' }
})

const when = (t: number): string => new Date(t).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function Copy({ text, leve }: { text: string; leve?: boolean }): ReactNode {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" className={leve ? 'lv-btn lv-btn--small' : 'btn btn--xs'} onClick={() => void navigator.clipboard.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}>
      {copied ? L('Copiado', 'Copied') : L('Copiar', 'Copy')}
    </button>
  )
}

export function RoutineOutside({ r, mayChange, leve }: { r: Routine; mayChange: boolean; leve?: boolean }): ReactNode {
  const o = r.trigger?.kind === 'webhook' ? r.trigger.outside : undefined
  const [calls, setCalls] = useState<RoutineCalls | null>(null)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [secret, setSecret] = useState('')
  const [bearer, setBearer] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const btn = leve ? 'lv-btn lv-btn--small' : 'btn btn--xs'
  const link = leve ? 'lv-link' : 'link small'

  // Fetched again each time the routine changes: a call that arrives saves it.
  useEffect(() => {
    let live = true
    if (o) void routineCalls(r.id).then((c) => live && setCalls(c), () => undefined)
    else setCalls(null)
    return () => void (live = false)
  }, [r, o?.id])

  const act = async (f: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const turn = (on: boolean): void => void act(() => routineOutside(r.id, on).then(() => (setBearer(null), setSure(false))))
  const save = (check: HookCheck): void => void act(() => routineHookSecret(r.id, check, secret).then(() => setSecret('')))
  const askBearer = (): void => void act(() => routineHookSecret(r.id, 'bearer').then((x) => setBearer(x.secret ?? null)))
  const shown = calls ? (all ? calls.calls : calls.calls.slice(0, 5)) : []

  return (
    <div className={`hook-out ${leve ? 'hook-out--leve' : ''}`}>
      <div className="hook-out__top">
        <div className="grow">
          <strong>{L('Receber de fora', 'Receive from outside')}</strong>
          <p className="hook-out__hint">
            {o
              ? L('Um serviço da internet (GitHub, Stripe, Zapier, n8n…) chama este endereço, e a rotina roda com o que ele mandar.', 'A service on the internet (GitHub, Stripe, Zapier, n8n…) calls this address, and the routine runs with what it sends.')
              : L('Dá à rotina um endereço na internet, pra um serviço (GitHub, Stripe, Zapier…) chamar.', 'Gives the routine an address on the internet, for a service (GitHub, Stripe, Zapier…) to call.')}
          </p>
        </div>
        <Toggle on={!!o} disabled={!mayChange || busy} label={L('Receber de fora', 'Receive from outside')} onChange={turn} />
      </div>
      {o && (
        <>
          {o.pausedAt && (
            <p className="hook-out__warn">
              {L(`Pausado desde ${when(o.pausedAt)}: chegaram chamadas demais de uma vez, e nada rodou por elas.`, `Paused since ${when(o.pausedAt)}: too many calls came at once, and nothing ran for them.`)}{' '}
              {mayChange && (
                <button type="button" className={btn} disabled={busy} onClick={() => turn(true)}>
                  {L('Ligar de novo', 'Turn back on')}
                </button>
              )}
            </p>
          )}
          <div className="hook-out__url">
            <code className="truncate grow" title={o.url}>
              {o.url}
            </code>
            <Copy text={o.url} leve={leve} />
          </div>
          {calls?.online === false && !o.pausedAt && (
            <p className="hook-out__hint">{L('Este computador está fora do ar pro endereço: as chamadas esperam até 24 h, guardadas com cadeado, e chegam quando ele voltar.', 'This computer is offline for the address: calls wait up to 24 h, locked, and arrive when it’s back.')}</p>
          )}
          {mayChange && (
            <div className="hook-out__row">
              {sure ? (
                <>
                  <span className="hook-out__hint grow">{L('O endereço atual para de funcionar na hora. Trocar?', 'The current address stops working right away. Change it?')}</span>
                  <button type="button" className={btn} onClick={() => setSure(false)}>
                    {L('Não', 'No')}
                  </button>
                  <button type="button" className={btn} disabled={busy} onClick={() => void act(() => routineNewAddress(r.id).then(() => setSure(false)))}>
                    {L('Trocar', 'Change')}
                  </button>
                </>
              ) : (
                <button type="button" className={link} onClick={() => setSure(true)}>
                  {L('Trocar endereço', 'Change address')}
                </button>
              )}
            </div>
          )}

          <div className="hook-out__secret">
            {o.check ? (
              <p className="hook-out__ok">
                {o.check === 'bearer'
                  ? L('Só aceita chamadas com a senha no cabeçalho.', 'Only takes calls with the password in the header.')
                  : L(`Só aceita chamadas assinadas pelo ${SERVICE[o.check]}.`, `Only takes calls signed by ${SERVICE[o.check]}.`)}{' '}
                {mayChange && (
                  <button type="button" className={link} disabled={busy} onClick={() => void act(() => routineHookSecret(r.id, null).then(() => setBearer(null)))}>
                    {L('Tirar', 'Remove')}
                  </button>
                )}
              </p>
            ) : o.service ? (
              <>
                <p className="hook-out__hint">
                  {L(`Essa chamada veio do ${SERVICE[o.service]}.`, `That call came from ${SERVICE[o.service]}.`)} {WHERE()[o.service]}
                </p>
                {mayChange && (
                  <div className="hook-out__row">
                    <input className="hook-out__input grow" type="password" autoComplete="off" value={secret} placeholder={L('Segredo', 'Secret')} onChange={(e) => setSecret(e.target.value)} />
                    <button type="button" className={btn} disabled={busy || !secret.trim()} onClick={() => save(o.service!)}>
                      {L('Salvar', 'Save')}
                    </button>
                  </div>
                )}
              </>
            ) : (
              mayChange && (
                <p className="hook-out__hint">
                  {L('Zapier, n8n ou um script?', 'Zapier, n8n or a script?')}{' '}
                  <button type="button" className={link} disabled={busy} onClick={askBearer}>
                    {L('Pedir uma senha no cabeçalho', 'Require a password in the header')}
                  </button>
                </p>
              )
            )}
            {bearer && (
              <div className="hook-out__bearer">
                <p className="hook-out__hint">{L('Ponha este cabeçalho no serviço. Ele aparece só agora:', 'Put this header in the service. It shows only now:')}</p>
                <div className="hook-out__url">
                  <code className="truncate grow">Authorization: Bearer {bearer}</code>
                  <Copy text={`Bearer ${bearer}`} leve={leve} />
                </div>
              </div>
            )}
          </div>

          {calls && calls.calls.length > 0 && (
            <div className="hook-out__calls">
              <span className="hook-out__k">{L('Últimas chamadas', 'Last calls')}</span>
              {calls.waited > 0 && (
                <p className="hook-out__hint">
                  {calls.waited === 1 ? L('1 chamada esperou o computador voltar.', '1 call waited for the computer to come back.') : L(`${calls.waited} chamadas esperaram o computador voltar.`, `${calls.waited} calls waited for the computer to come back.`)}
                </p>
              )}
              <ul>
                {shown.map((c, i) => (
                  <li key={`${c.at}-${i}`}>
                    <span className="hook-out__at">{when(c.at)}</span>
                    <span className="truncate grow" title={c.ip}>
                      {c.from ?? L('chamada', 'call')}
                      {c.ip ? ` · ${c.ip}` : ''}
                      {c.waited ? ` · ${L('esperou o computador', 'waited for the computer')}` : ''}
                    </span>
                    <span className={`hook-out__res ${RESULT()[c.result]?.tone ?? ''}`}>{RESULT()[c.result]?.label ?? c.result}</span>
                  </li>
                ))}
              </ul>
              {calls.calls.length > 5 && (
                <button type="button" className={link} onClick={() => setAll(!all)}>
                  {all ? L('Mostrar menos', 'Show fewer') : L(`Ver as ${calls.calls.length}`, `See all ${calls.calls.length}`)}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
