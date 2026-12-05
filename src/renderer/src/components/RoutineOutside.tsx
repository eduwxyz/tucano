// A routine started by a call, and who calls it (src/core/hooks-outside.ts). Three pieces:
// - SourcePicker: "De onde vem a chamada?", in the routine's form, or before turning it on from its card.
// - OutsideSetup: the step left in the service after that ("Falta um passo no GitHub"): the address,
//   the secret made here or the field for the one the service gives, and the first call arriving.
// - RoutineOutside: in the routine's card (Completo) and on its page (Leve): the address, what it
//   takes, changing the secret or the address, and the last calls with what came of each.
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import {
  routineCalls,
  routineHookSecret,
  routineNewAddress,
  routineOutside,
  toast,
  useStore,
  windowless,
  type HookCheck,
  type HookOutside,
  type HookResult,
  type HookService,
  type Routine,
  type RoutineCalls
} from '../store'
import { Modal } from './Modal'

// Where a routine's calls come from: a service on the internet (with its kind of secret), or only
// this machine (the local address, as before).
export type Source = HookCheck | 'local'

export const outsideOf = (r?: Partial<Routine> | null): HookOutside | undefined => (r?.trigger?.kind === 'webhook' ? r.trigger.outside : undefined)
export const sourceOf = (r?: Partial<Routine> | null): Source => {
  const o = outsideOf(r)
  return o ? (o.check ?? o.service ?? 'github') : 'local'
}

const NAME = (): Record<HookCheck, string> => ({ github: 'GitHub', stripe: 'Stripe', standard: L('serviço', 'service'), bearer: L('Zapier, n8n ou script', 'Zapier, n8n or script') })

export const SOURCES = (server = windowless()): { source: Source; label: string; sub: string }[] => [
  { source: 'github', label: 'GitHub', sub: L('Issues, PRs, pushes, releases', 'Issues, PRs, pushes, releases') },
  { source: 'stripe', label: 'Stripe', sub: L('Pagamentos, assinaturas, faturas', 'Payments, subscriptions, invoices') },
  { source: 'bearer', label: L('Zapier, n8n ou um script', 'Zapier, n8n or a script'), sub: L('Com uma senha que o Tucano gera', 'With a password Tucano makes') },
  { source: 'standard', label: L('Outro serviço', 'Another service'), sub: L('Que assina as chamadas (Standard Webhooks: Resend, Clerk…)', 'That signs its calls (Standard Webhooks: Resend, Clerk…)') },
  server
    ? { source: 'local', label: L('Só deste servidor', 'Only this server'), sub: L('Um script ou hook do git no servidor, sem internet', 'A script or git hook on the server, no internet') }
    : { source: 'local', label: L('Só deste computador', 'Only this computer'), sub: L('Um script ou hook do git aqui mesmo, sem internet', 'A script or git hook right here, no internet') }
]

export function SourcePicker({ value, onChange, local = true, disabled }: { value: Source | null; onChange: (s: Source) => void; local?: boolean; disabled?: boolean }): ReactNode {
  const list = SOURCES().filter((x) => local || x.source !== 'local')
  return (
    <div className="hook-src" role="radiogroup" aria-label={L('De onde vem a chamada?', 'Where does the call come from?')}>
      {list.map((x) => (
        <button key={x.source} type="button" role="radio" aria-checked={value === x.source} disabled={disabled} className={`hook-src__opt ${value === x.source ? 'is-on' : ''} ${x.source === 'local' ? 'hook-src__opt--apart' : ''}`} onClick={() => onChange(x.source)}>
          <span className="hook-src__dot" aria-hidden="true" />
          <span className="hook-src__t">
            <strong>{x.label}</strong>
            <small>{x.sub}</small>
          </span>
        </button>
      ))}
    </div>
  )
}

// What comes after the choice, said under it.
export const sourceHint = (s: HookCheck, made: boolean): string => {
  const first = made ? L('Depois de criar, o Tucano mostra ', 'Once created, Tucano shows ') : L('A seguir, o Tucano mostra ', 'Next, Tucano shows ')
  return s === 'stripe'
    ? first + L('o endereço pra cadastrar no Stripe, e você cola aqui o segredo que ele der.', 'the address to add on Stripe, and you paste here the secret it gives.')
    : s === 'standard'
      ? first + L('o endereço pra cadastrar no serviço, e você cola aqui o segredo que ele der.', 'the address to add on the service, and you paste here the secret it gives.')
      : s === 'bearer'
        ? first + L('o endereço e a senha que vai no cabeçalho Authorization. Sem ela, nada roda.', 'the address and the password that goes in the Authorization header. Without it, nothing runs.')
        : first + L('o endereço e o segredo pra colar no GitHub.', 'the address and the secret to paste on GitHub.')
}

// Puts a saved routine on the source picked: its address on or off, and the secret each kind needs
// (made here for GitHub and a password, shown once; pasted later for Stripe and the others).
// null: nothing left to do in a service.
export async function applySource(r: Routine, want: Source): Promise<{ made?: string } | null> {
  const o = outsideOf(r)
  if (want === 'local') {
    if (o) await routineOutside(r.id, false)
    return null
  }
  if (o && (o.check ?? o.service) === want && (o.check || want === 'stripe' || want === 'standard')) return null
  const service: HookService | undefined = want === 'stripe' || want === 'standard' ? want : undefined
  if (o?.check) await routineHookSecret(r.id, null)
  await routineOutside(r.id, true, service)
  if (want === 'github' || want === 'bearer') return { made: (await routineHookSecret(r.id, want)).secret }
  return {}
}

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

function Row({ k, value, copy }: { k: string; value: string; copy?: string }): ReactNode {
  return (
    <div className="hook-set__field">
      <span className="hook-set__k">{k}</span>
      <code className="hook-set__v truncate" title={value}>
        {value}
      </code>
      {copy !== undefined && <Copy text={copy} />}
    </div>
  )
}

const errText = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking.*?: /, '') : String(e))

// The step left in the service once the routine has its address. `made`: the secret made here, shown
// this once. `created`: just made in the form (says so on top).
export function OutsideSetup({ id, made: madeFirst, created, onDone }: { id: string; made?: string; created?: boolean; onDone: () => void }): ReactNode {
  const r = useStore((s) => s.routines.find((x) => x.id === id))
  const o = outsideOf(r)
  const src: HookCheck = o?.check ?? o?.service ?? 'github'
  const [made, setMade] = useState(madeFirst)
  const [own, setOwn] = useState(false) // "Já tem um segredo? Usar o seu", or a pasted one changed
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<'zapier' | 'n8n' | 'script'>('zapier')
  const [calls, setCalls] = useState<RoutineCalls | null>(null)
  const [base, setBase] = useState<number | null>(null) // the newest call already there: only later ones count

  // Watched while it's open, so the first call shows up here.
  useEffect(() => {
    let live = true
    const tick = (): void =>
      void routineCalls(id).then(
        (c) => {
          if (!live) return
          setCalls(c)
          setBase((b) => b ?? c.calls[0]?.at ?? 0)
        },
        () => undefined
      )
    tick()
    const h = setInterval(tick, 3000)
    return () => {
      live = false
      clearInterval(h)
    }
  }, [id])

  if (!r || !o) return null
  const fresh = base === null ? [] : (calls?.calls ?? []).filter((c) => c.at > base)
  const got = fresh.find((c) => c.result === 'fired' || c.result === 'duplicate')
  const bad = !got && fresh.find((c) => c.result === 'refused' || c.result === 'unset')
  const needsSecret = !o.check // Stripe and the others: pasted after the address is made
  const pasted = src === 'stripe' || src === 'standard'
  const act = async (f: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const save = (): void => void act(() => routineHookSecret(id, src, secret).then(() => (setSecret(''), setOwn(false), setMade(undefined))))
  const remake = (): void => void act(() => routineHookSecret(id, src).then((x) => (setMade(x.secret), setOwn(false))))
  const name = NAME()[src]
  const title = src === 'standard' ? L('Falta um passo no serviço', 'One step left in the service') : L(`Falta um passo no ${name}`, `One step left in ${name}`)
  const secretField = (placeholder: string): ReactNode => (
    <div className="hook-set__paste">
      <input className="grow" type="password" autoComplete="off" value={secret} placeholder={placeholder} aria-label={L('Segredo', 'Secret')} onChange={(e) => setSecret(e.target.value)} />
      <button type="button" className="btn btn--sm" disabled={busy || !secret.trim()} onClick={save}>
        {L('Salvar', 'Save')}
      </button>
    </div>
  )
  const lost = (password: boolean): ReactNode => (
    <p className="hook-set__note">
      {password ? L('A senha já está salva no Tucano.', 'The password is already saved in Tucano.') : L('O segredo já está salvo no Tucano.', 'The secret is already saved in Tucano.')}{' '}
      <button type="button" className="link small" disabled={busy} onClick={remake}>
        {password ? L('Perdeu? Gerar outra', 'Lost it? Make another') : L('Perdeu? Gerar outro', 'Lost it? Make another')}
      </button>
    </p>
  )

  return (
    <div className="card hook-set">
      <div className="hook-set__head">
        {created ? <p className="hook-set__made">{L(`Rotina criada · ${r.name}`, `Routine created · ${r.name}`)}</p> : <p className="hook-set__sub">{r.name}</p>}
        <h2>{title}</h2>
      </div>

      {src === 'github' && (
        <ol className="hook-set__steps">
          <li>
            {L('No repositório, abra ', 'In the repository, open ')}
            <strong>Settings › Webhooks › Add webhook</strong>.
          </li>
          <li>
            {L('Preencha assim:', 'Fill it in like this:')}
            <div className="hook-set__fields">
              <Row k="Payload URL" value={o.url} copy={o.url} />
              <Row k="Content type" value="application/json" />
              {own ? (
                <div className="hook-set__field">
                  <span className="hook-set__k">Secret</span>
                  {secretField(L('Cole o segredo que já está no GitHub', 'Paste the secret already on GitHub'))}
                </div>
              ) : made ? (
                <>
                  <Row k="Secret" value={made} copy={made} />
                  <p className="hook-set__note hook-set__note--in">
                    {L('O Tucano gerou esse segredo. Ele só aparece agora.', 'Tucano made this secret. It shows only now.')}{' '}
                    <button type="button" className="link small" onClick={() => setOwn(true)}>
                      {L('Já tem um segredo? Usar o seu', 'Already have a secret? Use yours')}
                    </button>
                  </p>
                </>
              ) : (
                <div className="hook-set__field">
                  <span className="hook-set__k">Secret</span>
                  {lost(false)}
                </div>
              )}
              <div className="hook-set__field">
                <span className="hook-set__k">{L('Eventos', 'Events')}</span>
                <span className="hook-set__text">{L('“Let me select individual events” e marque os que interessam, como Issues e Pull requests.', '“Let me select individual events” and tick the ones that matter, like Issues and Pull requests.')}</span>
              </div>
            </div>
          </li>
          <li>
            {L('Clique em ', 'Click ')}
            <strong>Add webhook</strong>
            {L('. O GitHub manda uma chamada de teste na hora.', '. GitHub sends a test call right away.')}
          </li>
        </ol>
      )}

      {pasted && (
        <ol className="hook-set__steps">
          <li>
            {src === 'stripe' ? L('No painel do Stripe, abra Webhooks e adicione um endpoint com este endereço:', 'On the Stripe dashboard, open Webhooks and add an endpoint with this address:') : L('No serviço, cadastre um webhook com este endereço:', 'On the service, add a webhook with this address:')}
            <div className="hook-set__fields">
              <Row k={src === 'stripe' ? 'Endpoint URL' : L('Endereço', 'Address')} value={o.url} copy={o.url} />
            </div>
          </li>
          {src === 'stripe' && <li>{L('Escolha os eventos que interessam, como checkout.session.completed.', 'Pick the events that matter, like checkout.session.completed.')}</li>}
          <li>
            {src === 'stripe' ? L('Depois de criar, copie o Signing secret (whsec_…) e cole aqui:', 'Once created, copy the Signing secret (whsec_…) and paste it here:') : L('Cole aqui o segredo de assinatura que ele mostrar (whsec_…):', 'Paste here the signing secret it shows (whsec_…):')}
            <div className="hook-set__fields">
              {needsSecret || own ? (
                secretField('whsec_…')
              ) : (
                <p className="hook-set__note">
                  {L('Segredo salvo.', 'Secret saved.')}{' '}
                  <button type="button" className="link small" onClick={() => setOwn(true)}>
                    {L('Trocar', 'Change')}
                  </button>
                </p>
              )}
            </div>
          </li>
        </ol>
      )}

      {src === 'bearer' && (
        <>
          <p className="hook-set__p">{L('Configure um POST pra este endereço, com esta senha no cabeçalho:', 'Set up a POST to this address, with this password in the header:')}</p>
          <div className="hook-set__fields">
            <Row k={L('Endereço', 'Address')} value={o.url} copy={o.url} />
            {made ? (
              <>
                <Row k={L('Cabeçalho', 'Header')} value={`Authorization: Bearer ${made}`} copy={`Bearer ${made}`} />
                <p className="hook-set__note hook-set__note--in">{L('A senha só aparece agora.', 'The password shows only now.')}</p>
              </>
            ) : (
              <div className="hook-set__field">
                <span className="hook-set__k">{L('Cabeçalho', 'Header')}</span>
                {lost(true)}
              </div>
            )}
          </div>
          <div className="hook-set__tabs" role="tablist">
            {(['zapier', 'n8n', 'script'] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>
                {k === 'zapier' ? 'Zapier' : k === 'n8n' ? 'n8n' : 'Script'}
              </button>
            ))}
          </div>
          {tab === 'zapier' && <p className="hook-set__p">{L('Ação Webhooks by Zapier › POST. Em URL, o endereço. Em Payload Type, json. Em Headers, Authorization com o valor Bearer … acima.', 'Action Webhooks by Zapier › POST. URL: the address. Payload Type: json. Headers: Authorization with the Bearer … value above.')}</p>}
          {tab === 'n8n' && <p className="hook-set__p">{L('Nó HTTP Request: Method POST, URL o endereço, e em Headers um Authorization com o valor Bearer … acima.', 'HTTP Request node: Method POST, URL the address, and under Headers an Authorization with the Bearer … value above.')}</p>}
          {tab === 'script' && <code className="hook-set__code">{`curl -H "Authorization: Bearer ${made ?? '…'}" -d "${L('o que aconteceu', 'what happened')}" ${o.url}`}</code>}
        </>
      )}

      {got ? (
        <div className="hook-set__status is-ok" role="status">
          <strong>{src === 'bearer' ? L('Chegou a primeira chamada com a senha certa.', 'The first call came in with the right password.') : src === 'standard' ? L('O serviço chamou e a assinatura bateu.', 'The service called and the signature matched.') : L(`O ${name} chamou e a assinatura bateu.`, `${name} called and the signature matched.`)}</strong>
          <span>{L('Pronto: daqui pra frente, cada chamada roda a rotina.', 'Done: from now on, each call runs the routine.')}</span>
        </div>
      ) : bad ? (
        <div className="hook-set__status is-bad" role="status">
          <strong>{needsSecret ? L('Chegou uma chamada, mas o segredo ainda não está salvo aqui.', 'A call came in, but the secret isn’t saved here yet.') : L('Chegou uma chamada, mas sem o segredo certo.', 'A call came in, but without the right secret.')}</strong>
          {!needsSecret && <span>{src === 'github' ? L('Confira o Secret e o Content type (application/json).', 'Check the Secret and the Content type (application/json).') : src === 'bearer' ? L('Confira o cabeçalho Authorization.', 'Check the Authorization header.') : L('Confira o segredo colado.', 'Check the secret pasted.')}</span>}
        </div>
      ) : needsSecret ? (
        <p className="hook-set__note">{L('Até salvar o segredo, o endereço não aceita nenhuma chamada.', 'Until the secret is saved, the address takes no call.')}</p>
      ) : (
        <div className="hook-set__status" role="status">
          <span className="hook-set__spin" aria-hidden="true" />
          <span>{src === 'github' ? L('Esperando a primeira chamada do GitHub…', 'Waiting for GitHub’s first call…') : src === 'stripe' ? L('Esperando a primeira chamada… Mande um evento de teste pelo Stripe.', 'Waiting for the first call… Send a test event from Stripe.') : L('Esperando a primeira chamada…', 'Waiting for the first call…')}</span>
        </div>
      )}

      <div className="hook-set__foot">
        {got ? (
          <>
            <span className="grow" />
            <button type="button" className="btn btn--sm btn--primary" onClick={onDone}>
              {L('Concluir', 'Done')}
            </button>
          </>
        ) : (
          <>
            <span className="hint grow">{L('Dá pra fechar e fazer depois: o endereço fica no cartão da rotina.', 'You can close this and do it later: the address stays in the routine’s card.')}</span>
            <button type="button" className="btn btn--sm btn--ghost" onClick={onDone}>
              {L('Fazer depois', 'Later')}
            </button>
            <button type="button" className="btn btn--sm btn--primary" onClick={onDone}>
              {L('Pronto', 'Done')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// From a routine's card: pick where calls come from (when it only takes them from this machine),
// then the step left in that service; or straight to that step.
function OutsideDialog({ r, made, pick, onClose }: { r: Routine; made?: string; pick?: boolean; onClose: () => void }): ReactNode {
  const [stage, setStage] = useState<'pick' | 'setup'>(pick ? 'pick' : 'setup')
  const [src, setSrc] = useState<Source | null>(null)
  const [secret, setSecret] = useState(made)
  const [busy, setBusy] = useState(false)
  const go = (): void => {
    if (!src) return
    setBusy(true)
    applySource(r, src).then(
      (x) => (setSecret(x?.made), setStage('setup')),
      (e: unknown) => (toast(errText(e)), setBusy(false))
    )
  }
  return (
    <Modal title={L('Receber da internet', 'Receive from the internet')} variant="form" onClose={onClose}>
      <div className="agent-form routine-form">
        {stage === 'pick' ? (
          <div className="card hook-set">
            <div className="hook-set__head">
              <p className="hook-set__sub">{r.name}</p>
              <h2>{L('De onde vem a chamada?', 'Where does the call come from?')}</h2>
            </div>
            <SourcePicker value={src} onChange={setSrc} local={false} disabled={busy} />
            {src && src !== 'local' && <p className="hook-set__note">{sourceHint(src, false)}</p>}
            <div className="hook-set__foot">
              <span className="grow" />
              <button type="button" className="btn btn--sm btn--ghost" onClick={onClose}>
                {L('Cancelar', 'Cancel')}
              </button>
              <button type="button" className="btn btn--sm btn--primary" disabled={!src || busy} onClick={go}>
                {L('Continuar', 'Continue')}
              </button>
            </div>
          </div>
        ) : (
          <OutsideSetup id={r.id} made={secret} onDone={onClose} />
        )}
      </div>
    </Modal>
  )
}

export function RoutineOutside({ r, mayChange, leve }: { r: Routine; mayChange: boolean; leve?: boolean }): ReactNode {
  const o = outsideOf(r)
  const [calls, setCalls] = useState<RoutineCalls | null>(null)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState<'address' | 'secret' | 'off' | null>(null)
  const [dialog, setDialog] = useState<{ made?: string; pick?: boolean } | null>(null)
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
      toast(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const dialogEl = dialog && <OutsideDialog r={r} made={dialog.made} pick={dialog.pick} onClose={() => setDialog(null)} />

  if (!o) {
    if (!mayChange) return null
    return (
      <div className={`hook-out ${leve ? 'hook-out--leve' : ''}`}>
        <p className="hook-out__hint">
          {windowless() ? L('Só recebe chamadas do próprio servidor.', 'Only takes calls from the server itself.') : L('Só recebe chamadas deste computador.', 'Only takes calls from this computer.')}{' '}
          <button type="button" className={link} onClick={() => setDialog({ pick: true })}>
            {L('Receber da internet', 'Receive from the internet')}
          </button>
        </p>
        {dialogEl}
      </div>
    )
  }

  const src: HookCheck = o.check ?? o.service ?? 'github'
  const name = NAME()[src]
  const shown = calls ? (all ? calls.calls : calls.calls.slice(0, 5)) : []
  // A new secret: made here for GitHub and a password (shown in the step); for the others, the field to paste it.
  const newSecret = (): void =>
    void act(async () => {
      if (src === 'github' || src === 'bearer') {
        const x = await routineHookSecret(r.id, src)
        setDialog({ made: x.secret })
      } else {
        await routineHookSecret(r.id, null)
        await routineOutside(r.id, true, src)
        setDialog({})
      }
      setSure(null)
    })
  const ASK: Record<'address' | 'secret' | 'off', { q: string; yes: string; run: () => void }> = {
    address: { q: L('O endereço atual para de funcionar na hora. Trocar?', 'The current address stops working right away. Change it?'), yes: L('Trocar', 'Change'), run: () => void act(() => routineNewAddress(r.id).then(() => setSure(null))) },
    secret: {
      q: src === 'bearer' ? L('A senha atual para de valer na hora: até pôr a nova no serviço, as chamadas são recusadas. Trocar?', 'The current password stops working right away: until the new one is in the service, calls are refused. Change it?') : L(`O segredo atual para de valer na hora: até pôr o novo no ${name}, as chamadas são recusadas. Trocar?`, `The current secret stops working right away: until the new one is in ${name}, calls are refused. Change it?`),
      yes: L('Trocar', 'Change'),
      run: newSecret
    },
    off: { q: L('O endereço some na hora, com o segredo. Parar de receber da internet?', 'The address goes right away, with its secret. Stop receiving from the internet?'), yes: L('Parar', 'Stop'), run: () => void act(() => routineOutside(r.id, false).then(() => setSure(null))) }
  }

  return (
    <div className={`hook-out ${leve ? 'hook-out--leve' : ''}`}>
      {o.pausedAt && (
        <p className="hook-out__warn">
          {L(`Pausado desde ${when(o.pausedAt)}: chegaram chamadas demais de uma vez, e nada rodou por elas.`, `Paused since ${when(o.pausedAt)}: too many calls came at once, and nothing ran for them.`)}{' '}
          {mayChange && (
            <button type="button" className={btn} disabled={busy} onClick={() => void act(() => routineOutside(r.id, true))}>
              {L('Ligar de novo', 'Turn back on')}
            </button>
          )}
        </p>
      )}
      {o.check ? (
        <p className="hook-out__ok">{o.check === 'bearer' ? L('Só aceita chamadas com a senha no cabeçalho.', 'Only takes calls with the password in the header.') : L(`Só aceita chamadas assinadas pelo ${name}.`, `Only takes calls signed by ${name}.`)}</p>
      ) : (
        <p className="hook-out__todo">
          {L('Falta um passo: até salvar o segredo, o endereço não aceita nenhuma chamada.', 'One step left: until the secret is saved, the address takes no call.')}{' '}
          {mayChange && (
            <button type="button" className={btn} onClick={() => setDialog({})}>
              {L('Terminar', 'Finish')}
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
      {mayChange &&
        (sure ? (
          <div className="hook-out__row">
            <span className="hook-out__hint grow">{ASK[sure].q}</span>
            <button type="button" className={btn} onClick={() => setSure(null)}>
              {L('Não', 'No')}
            </button>
            <button type="button" className={btn} disabled={busy} onClick={ASK[sure].run}>
              {ASK[sure].yes}
            </button>
          </div>
        ) : (
          <div className="hook-out__links">
            {o.check && (
              <button type="button" className={link} onClick={() => setDialog({})}>
                {src === 'standard' ? L('Ver o passo no serviço', 'See the step in the service') : L(`Ver o passo no ${name}`, `See the step in ${name}`)}
              </button>
            )}
            {o.check && (
              <button type="button" className={link} onClick={() => setSure('secret')}>
                {src === 'bearer' ? L('Trocar a senha', 'Change the password') : L('Trocar o segredo', 'Change the secret')}
              </button>
            )}
            <button type="button" className={link} onClick={() => setSure('address')}>
              {L('Trocar endereço', 'Change address')}
            </button>
            <button type="button" className={link} onClick={() => setSure('off')}>
              {L('Parar de receber da internet', 'Stop receiving from the internet')}
            </button>
          </div>
        ))}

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
      {dialogEl}
    </div>
  )
}
