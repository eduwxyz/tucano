// A routine started by a call, and who calls it (src/core/hooks-outside.ts). Three pieces:
// - SourcePicker: "De onde vem a chamada?", in the routine's form, or before turning it on from its card.
// - OutsideSetup: the step left in the service after that ("Falta um passo no GitHub"): the address,
//   the secret made here or the field for the one the service gives, and the first call arriving.
// - RoutineOutside: in the routine's card (Completo) and on its page (Leve): the address, what it
//   takes, changing the secret or the address, and the last calls with what came of each.
import { useEffect, useState, type ReactNode } from 'react'
import { L, locale } from '../../../shared/lang'
import { ownClick } from '../repeat-click'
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

const NAME = (): Record<HookCheck, string> => ({ github: 'GitHub', stripe: 'Stripe', linear: 'Linear', standard: L('ui.routineOutside.service'), bearer: L('ui.routineOutside.zapierN8nOrScript') })

export const SOURCES = (server = windowless()): { source: Source; label: string; sub: string }[] => [
  { source: 'github', label: 'GitHub', sub: L('ui.routineOutside.issuesPrsPushesReleases') },
  { source: 'stripe', label: 'Stripe', sub: L('ui.routineOutside.paymentsSubscriptionsInvoices') },
  { source: 'linear', label: 'Linear', sub: L('ui.routineOutside.issuesCommentsProjects') },
  { source: 'bearer', label: L('ui.routineOutside.zapierN8nOrAScript'), sub: L('ui.routineOutside.withAPasswordTucanoMakes') },
  { source: 'standard', label: L('ui.routineOutside.anotherService'), sub: L('ui.routineOutside.thatSignsItsCallsStandard') },
  server
    ? { source: 'local', label: L('ui.routineOutside.onlyThisServer'), sub: L('ui.routineOutside.scriptOrGitHookOnTheServer') }
    : { source: 'local', label: L('ui.routineOutside.onlyThisComputer'), sub: L('ui.routineOutside.scriptOrGitHookRightHere') }
]

export function SourcePicker({ value, onChange, local = true, disabled }: { value: Source | null; onChange: (s: Source) => void; local?: boolean; disabled?: boolean }): ReactNode {
  const list = SOURCES().filter((x) => local || x.source !== 'local')
  return (
    <div className="hook-src" role="radiogroup" aria-label={L('ui.routineOutside.whereDoesTheCallComeFrom')}>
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
  const first = made ? L('ui.routineOutside.onceCreatedTucanoShows') : L('ui.routineOutside.nextTucanoShows')
  return s === 'stripe'
    ? first + L('ui.routineOutside.addressToAddOnStripeAndYou')
    : s === 'linear'
      ? first + L('ui.routineOutside.addressToAddOnLinearAndYou')
      : s === 'standard'
        ? first + L('ui.routineOutside.addressToAddOnTheService')
        : s === 'bearer'
          ? first + L('ui.routineOutside.addressAndThePasswordThat')
          : first + L('ui.routineOutside.addressAndTheSecretToPaste')
}

// The services whose signing secret is pasted here after the address is made (GitHub's and a password are made here).
const pastes = (s: Source): s is 'stripe' | 'linear' | 'standard' => s === 'stripe' || s === 'linear' || s === 'standard'

// Puts a saved routine on the source picked: its address on or off, and the secret each kind needs
// (made here for GitHub and a password, shown once; pasted later for Stripe, Linear and the others).
// null: nothing left to do in a service.
export async function applySource(r: Routine, want: Source): Promise<{ made?: string } | null> {
  const o = outsideOf(r)
  if (want === 'local') {
    if (o) await routineOutside(r.id, false)
    return null
  }
  if (o && (o.check ?? o.service) === want && (o.check || pastes(want))) return null
  const service: HookService | undefined = pastes(want) ? want : undefined
  if (o?.check) await routineHookSecret(r.id, null)
  await routineOutside(r.id, true, service)
  if (want === 'github' || want === 'bearer') return { made: (await routineHookSecret(r.id, want)).secret }
  return {}
}

const RESULT = (): Record<HookResult, { label: string; tone: string }> => ({
  fired: { label: L('ui.routineOutside.ran'), tone: 'is-ok' },
  duplicate: { label: L('ui.routineOutside.repeatedDidntRunAgain'), tone: '' },
  refused: { label: L('ui.routineOutside.refusedWithoutTheRightSecret'), tone: 'is-bad' },
  unset: { label: L('ui.routineOutside.refusedNoSecretSavedYet'), tone: 'is-bad' },
  limited: { label: L('ui.routineOutside.refusedTooManyCalls'), tone: 'is-bad' },
  busy: { label: L('ui.routineOutside.refusedItWasStillRunning'), tone: 'is-bad' },
  off: { label: L('ui.routineOutside.didntRunRoutineOff'), tone: '' }
})

const when = (t: number): string => new Date(t).toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function Copy({ text, leve }: { text: string; leve?: boolean }): ReactNode {
  const [copied, setCopied] = useState(false)
  return (
    <button type="button" className={leve ? 'lv-btn lv-btn--small' : 'btn btn--xs'} onClick={() => void navigator.clipboard.writeText(text).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))}>
      {copied ? L('ui.routineOutside.copied') : L('ui.routineOutside.copy')}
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
  const pasted = pastes(src)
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
  const title = src === 'standard' ? L('ui.routineOutside.oneStepLeftInTheService') : L('ui.routineOutside.oneStepLeftInName', { name })
  const secretField = (placeholder: string): ReactNode => (
    <div className="hook-set__paste">
      <input className="grow" type="password" autoComplete="off" value={secret} placeholder={placeholder} aria-label={L('ui.routineOutside.secret')} onChange={(e) => setSecret(e.target.value)} />
      <button type="button" className="btn btn--sm" disabled={busy || !secret.trim()} onClick={save}>
        {L('ui.routineOutside.save')}
      </button>
    </div>
  )
  const lost = (password: boolean): ReactNode => (
    <p className="hook-set__note">
      {password ? L('ui.routineOutside.passwordIsAlreadySavedIn') : L('ui.routineOutside.secretIsAlreadySavedInTucano')}{' '}
      <button type="button" className="link small" disabled={busy} onClick={remake}>
        {password ? L('ui.routineOutside.lostItMakeAnother') : L('ui.routineOutside.lostItMakeAnother2')}
      </button>
    </p>
  )

  return (
    <div className="card hook-set">
      <div className="hook-set__head">
        {created ? <p className="hook-set__made">{L('ui.routineOutside.routineCreatedName', { name: r.name })}</p> : <p className="hook-set__sub">{r.name}</p>}
        <h2>{title}</h2>
      </div>

      {src === 'github' && (
        <ol className="hook-set__steps">
          <li>
            {L('ui.routineOutside.inTheRepositoryOpen')}
            <strong>Settings › Webhooks › Add webhook</strong>.
          </li>
          <li>
            {L('ui.routineOutside.fillItInLikeThis')}
            <div className="hook-set__fields">
              <Row k="Payload URL" value={o.url} copy={o.url} />
              <Row k="Content type" value="application/json" />
              {own ? (
                <div className="hook-set__field">
                  <span className="hook-set__k">Secret</span>
                  {secretField(L('ui.routineOutside.pasteTheSecretAlreadyOnGithub'))}
                </div>
              ) : made ? (
                <>
                  <Row k="Secret" value={made} copy={made} />
                  <p className="hook-set__note hook-set__note--in">
                    {L('ui.routineOutside.tucanoMadeThisSecretItShows')}{' '}
                    <button type="button" className="link small" onClick={() => setOwn(true)}>
                      {L('ui.routineOutside.alreadyHaveASecretUseYours')}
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
                <span className="hook-set__k">{L('ui.routineOutside.events')}</span>
                <span className="hook-set__text">{L('ui.routineOutside.letMeSelectIndividualEvents')}</span>
              </div>
            </div>
          </li>
          <li>
            {L('ui.routineOutside.click')}
            <strong>Add webhook</strong>
            {L('ui.routineOutside.githubSendsATestCallRight')}
          </li>
        </ol>
      )}

      {pasted && (
        <ol className="hook-set__steps">
          <li>
            {src === 'stripe' ? L('ui.routineOutside.onTheStripeDashboardOpen') : src === 'linear' ? L('ui.routineOutside.inLinearOpenSettingsApi') : L('ui.routineOutside.onTheServiceAddAWebhookWith')}
            <div className="hook-set__fields">
              <Row k={src === 'stripe' ? 'Endpoint URL' : src === 'linear' ? 'URL' : L('ui.routineOutside.address')} value={o.url} copy={o.url} />
            </div>
          </li>
          {src === 'stripe' && <li>{L('ui.routineOutside.pickTheEventsThatMatterLike')}</li>}
          {src === 'linear' && <li>{L('ui.routineOutside.pickTheTeamsAndDataLinear')}</li>}
          <li>
            {src === 'stripe' ? L('ui.routineOutside.onceCreatedCopyTheSigning') : src === 'linear' ? L('ui.routineOutside.onceCreatedCopyTheLinearSecret') : L('ui.routineOutside.pasteHereTheSigningSecret')}
            <div className="hook-set__fields">
              {needsSecret || own ? (
                secretField(src === 'linear' ? 'Signing secret' : 'whsec_…')
              ) : (
                <p className="hook-set__note">
                  {L('ui.routineOutside.secretSaved')}{' '}
                  <button type="button" className="link small" onClick={() => setOwn(true)}>
                    {L('ui.routineOutside.change')}
                  </button>
                </p>
              )}
            </div>
          </li>
        </ol>
      )}

      {src === 'bearer' && (
        <>
          <p className="hook-set__p">{L('ui.routineOutside.setUpAPostToThisAddressWith')}</p>
          <div className="hook-set__fields">
            <Row k={L('ui.routineOutside.address')} value={o.url} copy={o.url} />
            {made ? (
              <>
                <Row k={L('ui.routineOutside.header')} value={`Authorization: Bearer ${made}`} copy={`Bearer ${made}`} />
                <p className="hook-set__note hook-set__note--in">{L('ui.routineOutside.passwordShowsOnlyNow')}</p>
              </>
            ) : (
              <div className="hook-set__field">
                <span className="hook-set__k">{L('ui.routineOutside.header')}</span>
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
          {tab === 'zapier' && <p className="hook-set__p">{L('ui.routineOutside.actionWebhooksByZapierPost')}</p>}
          {tab === 'n8n' && <p className="hook-set__p">{L('ui.routineOutside.httpRequestNodeMethodPost')}</p>}
          {tab === 'script' && <code className="hook-set__code">{`curl -H "Authorization: Bearer ${made ?? '…'}" -d "${L('ui.routineOutside.whatHappened')}" ${o.url}`}</code>}
        </>
      )}

      {got ? (
        <div className="hook-set__status is-ok" role="status">
          <strong>{src === 'bearer' ? L('ui.routineOutside.firstCallCameInWithTheRight') : src === 'standard' ? L('ui.routineOutside.serviceCalledAndTheSignature') : L('ui.routineOutside.nameCalledAndTheSignature', { name })}</strong>
          <span>{L('ui.routineOutside.doneFromNowOnEachCallRuns')}</span>
        </div>
      ) : bad ? (
        <div className="hook-set__status is-bad" role="status">
          <strong>{needsSecret ? L('ui.routineOutside.callCameInButTheSecretIsnt') : L('ui.routineOutside.callCameInButWithoutTheRight')}</strong>
          {!needsSecret && <span>{src === 'github' ? L('ui.routineOutside.checkTheSecretAndTheContent') : src === 'bearer' ? L('ui.routineOutside.checkTheAuthorizationHeader') : L('ui.routineOutside.checkTheSecretPasted')}</span>}
        </div>
      ) : needsSecret ? (
        <p className="hook-set__note">{L('ui.routineOutside.untilTheSecretIsSavedThe')}</p>
      ) : (
        <div className="hook-set__status" role="status">
          <span className="hook-set__spin" aria-hidden="true" />
          <span>{src === 'github' ? L('ui.routineOutside.waitingForGithubsFirstCall') : src === 'stripe' ? L('ui.routineOutside.waitingForTheFirstCallSend') : src === 'linear' ? L('ui.routineOutside.waitingForTheFirstCallLinear') : L('ui.routineOutside.waitingForTheFirstCall')}</span>
        </div>
      )}

      <div className="hook-set__foot">
        {got ? (
          <>
            <span className="grow" />
            <button type="button" className="btn btn--sm btn--primary" onClick={onDone}>
              {L('ui.routineOutside.done')}
            </button>
          </>
        ) : (
          <>
            <span className="hint grow">{L('ui.routineOutside.youCanCloseThisAndDoItLater')}</span>
            <button type="button" className="btn btn--sm btn--ghost" onClick={onDone}>
              {L('ui.routineOutside.later')}
            </button>
            <button type="button" className="btn btn--sm btn--primary" onClick={onDone}>
              {L('ui.routineOutside.done2')}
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
    <Modal usage="routine_outside" title={L('ui.routineOutside.receiveFromTheInternet')} variant="form" onClose={onClose}>
      <div className="agent-form routine-form">
        {stage === 'pick' ? (
          <div className="card hook-set">
            <div className="hook-set__head">
              <p className="hook-set__sub">{r.name}</p>
              <h2>{L('ui.routineOutside.whereDoesTheCallComeFrom')}</h2>
            </div>
            <SourcePicker value={src} onChange={setSrc} local={false} disabled={busy} />
            {src && src !== 'local' && <p className="hook-set__note">{sourceHint(src, false)}</p>}
            <div className="hook-set__foot">
              <span className="grow" />
              <button type="button" className="btn btn--sm btn--ghost" onClick={onClose}>
                {L('ui.routineOutside.cancel')}
              </button>
              <button type="button" className="btn btn--sm btn--primary" disabled={!src || busy} onClick={go}>
                {L('ui.routineOutside.continue')}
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
          {windowless() ? L('ui.routineOutside.onlyTakesCallsFromTheServer') : L('ui.routineOutside.onlyTakesCallsFromThisComputer')}{' '}
          <button type="button" className={link} onClick={() => setDialog({ pick: true })}>
            {L('ui.routineOutside.receiveFromTheInternet')}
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
    address: { q: L('ui.routineOutside.currentAddressStopsWorking'), yes: L('ui.routineOutside.change'), run: () => void act(() => routineNewAddress(r.id).then(() => setSure(null))) },
    secret: {
      q: src === 'bearer' ? L('ui.routineOutside.currentPasswordStopsWorking') : L('ui.routineOutside.currentSecretStopsWorking', { name }),
      yes: L('ui.routineOutside.change'),
      run: newSecret
    },
    off: { q: L('ui.routineOutside.addressGoesRightAwayWith'), yes: L('ui.routineOutside.stop'), run: () => void act(() => routineOutside(r.id, false).then(() => setSure(null))) }
  }

  return (
    <div className={`hook-out ${leve ? 'hook-out--leve' : ''}`}>
      {o.pausedAt && (
        <p className="hook-out__warn">
          {L('ui.routineOutside.pausedSinceWhenTooManyCalls', { when: when(o.pausedAt) })}{' '}
          {mayChange && (
            <button type="button" className={btn} disabled={busy} onClick={() => void act(() => routineOutside(r.id, true))}>
              {L('ui.routineOutside.turnBackOn')}
            </button>
          )}
        </p>
      )}
      {o.check ? (
        <p className="hook-out__ok">{o.check === 'bearer' ? L('ui.routineOutside.onlyTakesCallsWithThePassword') : L('ui.routineOutside.onlyTakesCallsSignedByName', { name })}</p>
      ) : (
        <p className="hook-out__todo">
          {L('ui.routineOutside.oneStepLeftUntilTheSecret')}{' '}
          {mayChange && (
            <button type="button" className={btn} onClick={() => setDialog({})}>
              {L('ui.routineOutside.finish')}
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
        <p className="hook-out__hint">{L('ui.routineOutside.thisComputerIsOfflineFor')}</p>
      )}
      {mayChange &&
        (sure ? (
          <div className="hook-out__row">
            <span className="hook-out__hint grow">{ASK[sure].q}</span>
            <button type="button" className={btn} onClick={() => setSure(null)}>
              {L('ui.routineOutside.no')}
            </button>
            {/* It comes over the links that ask: the second click of a double click there may land on it. */}
            <button type="button" className={btn} disabled={busy} onClick={ownClick(() => ASK[sure].run())}>
              {ASK[sure].yes}
            </button>
          </div>
        ) : (
          <div className="hook-out__links">
            {o.check && (
              <button type="button" className={link} onClick={() => setDialog({})}>
                {src === 'standard' ? L('ui.routineOutside.seeTheStepInTheService') : L('ui.routineOutside.seeTheStepInName', { name })}
              </button>
            )}
            {o.check && (
              <button type="button" className={link} onClick={() => setSure('secret')}>
                {src === 'bearer' ? L('ui.routineOutside.changeThePassword') : L('ui.routineOutside.changeTheSecret')}
              </button>
            )}
            <button type="button" className={link} onClick={() => setSure('address')}>
              {L('ui.routineOutside.changeAddress')}
            </button>
            <button type="button" className={link} onClick={() => setSure('off')}>
              {L('ui.routineOutside.stopReceivingFromTheInternet')}
            </button>
          </div>
        ))}

      {calls && calls.calls.length > 0 && (
        <div className="hook-out__calls">
          <span className="hook-out__k">{L('ui.routineOutside.lastCalls')}</span>
          {calls.waited > 0 && (
            <p className="hook-out__hint">
              {calls.waited === 1 ? L('ui.routineOutside.n1CallWaitedForTheComputer') : L('ui.routineOutside.waitedCallsWaitedForTheComputer', { waited: calls.waited })}
            </p>
          )}
          <ul>
            {shown.map((c, i) => (
              <li key={`${c.at}-${i}`}>
                <span className="hook-out__at">{when(c.at)}</span>
                <span className="truncate grow" title={c.ip}>
                  {c.from ?? L('ui.routineOutside.call')}
                  {c.ip ? ` · ${c.ip}` : ''}
                  {c.waited ? ` · ${L('ui.routineOutside.waitedForTheComputer')}` : ''}
                </span>
                <span className={`hook-out__res ${RESULT()[c.result]?.tone ?? ''}`}>{RESULT()[c.result]?.label ?? c.result}</span>
              </li>
            ))}
          </ul>
          {calls.calls.length > 5 && (
            <button type="button" className={link} onClick={() => setAll(!all)}>
              {all ? L('ui.routineOutside.showFewer') : L('ui.routineOutside.seeAllCallscount', { callsCount: calls.calls.length })}
            </button>
          )}
        </div>
      )}
      {dialogEl}
    </div>
  )
}
