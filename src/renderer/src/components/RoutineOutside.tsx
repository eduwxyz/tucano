// "Receber de fora" on a routine started by a call: a switch that gives it an address on the
// internet (src/core/hooks-outside.ts), the address to copy, "Trocar endereço", where the calls come
// from with its secret (the address takes none until one is saved), and the last calls with what
// came of each. The same in the routine's card (Completo) and on its page (Leve).
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import { routineCalls, routineHookSecret, routineNewAddress, routineOutside, toast, type HookCheck, type HookResult, type Routine, type RoutineCalls } from '../store'
import { Toggle } from './Pages'

const SERVICE: Record<string, string> = { github: 'GitHub', stripe: 'Stripe', standard: 'Standard Webhooks' }

// Where the calls come from, as its person picks it: each one with its own kind of secret.
const SOURCES = (): { check: HookCheck; label: string }[] => [
  { check: 'github', label: 'GitHub' },
  { check: 'stripe', label: 'Stripe' },
  { check: 'standard', label: L('Outro com assinatura', 'Another with a signature') },
  { check: 'bearer', label: L('Zapier, n8n ou script', 'Zapier, n8n or a script') }
]

// What to do with the secret, in each service's own words.
const HOW = (): Record<HookCheck, string> => ({
  github: L('No GitHub, cole o endereço em Payload URL e um segredo em Secret. Gere um aqui ou cole o que já está lá.', 'On GitHub, paste the address in Payload URL and a secret in Secret. Make one here or paste the one already there.'),
  stripe: L('No Stripe, crie o webhook com este endereço e cole aqui o segredo de assinatura que ele mostrar (whsec_…).', 'On Stripe, create the webhook with this address and paste here the signing secret it shows (whsec_…).'),
  standard: L('Pra serviços que assinam no padrão Standard Webhooks (Svix, Clerk, Resend…): cole o segredo de assinatura (whsec_…).', 'For services that sign with Standard Webhooks (Svix, Clerk, Resend…): paste the signing secret (whsec_…).'),
  bearer: L('O Tucano gera uma senha, e o serviço manda ela no cabeçalho Authorization de cada chamada.', 'Tucano makes a password, and the service sends it in the Authorization header of each call.')
})

const RESULT = (): Record<HookResult, { label: string; tone: string }> => ({
  fired: { label: L('Rodou', 'Ran'), tone: 'is-ok' },
  duplicate: { label: L('Repetida: não rodou de novo', 'Repeated: didn’t run again'), tone: '' },
  refused: { label: L('Recusada: sem o segredo certo', 'Refused: without the right secret'), tone: 'is-bad' },
  unset: { label: L('Recusada: falta salvar o segredo', 'Refused: no secret saved yet'), tone: 'is-bad' },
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
  const [made, setMade] = useState<{ check: HookCheck; value: string } | null>(null) // shown once
  const [pick, setPick] = useState<HookCheck | null>(null)
  const [all, setAll] = useState(false)
  const source = pick ?? o?.service ?? null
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
  const turn = (on: boolean): void => void act(() => routineOutside(r.id, on).then(() => (setMade(null), setPick(null), setSure(false))))
  const save = (check: HookCheck): void => void act(() => routineHookSecret(r.id, check, secret).then(() => setSecret('')))
  const make = (check: HookCheck): void => void act(() => routineHookSecret(r.id, check).then((x) => setMade(x.secret ? { check, value: x.secret } : null)))
  const undo = (): void => void act(() => routineHookSecret(r.id, null).then(() => (setMade(null), setPick(null))))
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
          {calls?.online === false && !o.pausedAt && o.check && ( // without a secret it isn't on the relay at all: nothing to say about the line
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
                  <button type="button" className={link} disabled={busy} onClick={undo}>
                    {L('Trocar o segredo', 'Change the secret')}
                  </button>
                )}
              </p>
            ) : (
              <>
                <p className="hook-out__todo">
                  {L('Falta um passo: até salvar o segredo, o endereço não aceita nenhuma chamada.', 'One step left: until the secret is saved, the address takes no call.')}
                  {o.service ? ` ${L(`A última chamada veio do ${SERVICE[o.service]}.`, `The last call came from ${SERVICE[o.service]}.`)}` : ''}
                </p>
                {mayChange && (
                  <>
                    <span className="hook-out__k">{L('De onde vêm as chamadas?', 'Where do the calls come from?')}</span>
                    <div className="hook-out__sources" role="radiogroup" aria-label={L('De onde vêm as chamadas?', 'Where do the calls come from?')}>
                      {SOURCES().map((x) => (
                        <button key={x.check} type="button" role="radio" aria-checked={source === x.check} className={`${btn} ${source === x.check ? 'is-on' : ''}`} onClick={() => (setPick(x.check), setSecret(''))}>
                          {x.label}
                        </button>
                      ))}
                    </div>
                    {source && <p className="hook-out__hint">{HOW()[source]}</p>}
                    {source === 'bearer' ? (
                      <div className="hook-out__row">
                        <button type="button" className={btn} disabled={busy} onClick={() => make('bearer')}>
                          {L('Gerar senha', 'Make a password')}
                        </button>
                      </div>
                    ) : (
                      source && (
                        <div className="hook-out__row">
                          <input className="hook-out__input grow" type="password" autoComplete="off" value={secret} placeholder={L('Segredo', 'Secret')} aria-label={L('Segredo', 'Secret')} onChange={(e) => setSecret(e.target.value)} />
                          <button type="button" className={btn} disabled={busy || !secret.trim()} onClick={() => save(source)}>
                            {L('Salvar', 'Save')}
                          </button>
                          {source === 'github' && (
                            <button type="button" className={link} disabled={busy} onClick={() => make('github')}>
                              {L('Gerar um', 'Make one')}
                            </button>
                          )}
                        </div>
                      )
                    )}
                  </>
                )}
              </>
            )}
            {made && o.check === made.check && (
              <div className="hook-out__bearer">
                <p className="hook-out__hint">
                  {made.check === 'bearer' ? L('Ponha este cabeçalho no serviço. Ele aparece só agora:', 'Put this header in the service. It shows only now:') : L('Cole no campo Secret do GitHub. Ele aparece só agora:', 'Paste it in GitHub’s Secret field. It shows only now:')}
                </p>
                <div className="hook-out__url">
                  <code className="truncate grow">{made.check === 'bearer' ? `Authorization: Bearer ${made.value}` : made.value}</code>
                  <Copy text={made.check === 'bearer' ? `Bearer ${made.value}` : made.value} leve={leve} />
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
