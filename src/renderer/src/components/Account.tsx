// The Tucano account, optional: the sign-in (a code by email) and the card in Configurações › Geral.
// Signing in publishes in the Loja and, for the Tucano's owner, puts this Tucano in the account's list.
// The window never sees the session's token (core/account.ts keeps it).
import { useEffect, useState, type ReactNode } from 'react'
import type { AccountState, LinkedTucano } from '../../../shared/account'
import { L, lang } from '../../../shared/lang'
import type { StoreAccount, StoreLang } from '../../../shared/store-data'
import { handleOf, NETWORK_NAMES, NETWORKS, type Network } from '../../../shared/social'
import { SocialMark } from './store/Social'
import { call } from '../rpc'
import { amOwner, toast, useStore } from '../store'
import { confirmDialog } from './Dialogs'
import { Card } from './Pages'
import { Face } from './store/parts'
import { StoreModal } from './store/StoreModal'
import { ago, Icon } from './ui'

const message = (e: unknown): string => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : L('ui.store.tryAgain')

export function SignIn({ lead, onEnter, onClose }: { lead: string; onEnter: (me: StoreAccount) => void; onClose: () => void }): ReactNode {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (resend = false): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const language: StoreLang = lang() === 'pt' ? 'pt' : 'en'
      const address = { email: email.trim(), lang: language }
      if (sent && !resend) onEnter(await call('accountEnter', { ...address, code, name: name.trim() || undefined }))
      else {
        await call('accountCode', address)
        setSent(true)
        if (resend) {
          setCode('')
          toast(L('ui.store.community.resent'))
          document.getElementById('lj-code')?.focus()
        }
      }
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <StoreModal className="lj-login" title={L('ui.account.tucanoAccount')} onClose={onClose}>
      <Welcome />
      <form key={String(sent)} className="lj-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {sent ? (
          <>
            <p>{L('ui.store.community.sent', { email })}</p>
            <label className="field"><span className="field__label">{L('ui.store.community.code')}</span>
              <span className="lj-code">
                <input id="lj-code" type="text" autoFocus required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" value={code}
                  onPaste={(e) => {
                    const digits = e.clipboardData.getData('text').replace(/\D/g, '')
                    if (digits.length === 6) { e.preventDefault(); setCode(digits) }
                  }}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                {Array.from({ length: 6 }, (_, i) => <span key={i} aria-hidden="true" className={i === code.length ? 'is-next' : ''}>{code[i]}</span>)}
              </span>
            </label>
            <label className="field"><span className="field__label">{L('ui.account.yourNameShowsOnWhatYouPublish')}</span>
              <input type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="lj-actions">
              <button className="lj-link" type="button" disabled={busy} onClick={() => void submit(true)}>{L('ui.store.community.resend')}</button>
              <button className="lj-link" type="button" disabled={busy} onClick={() => { setSent(false); setCode(''); setError('') }}>{L('ui.store.community.another')}</button>
            </div>
          </>
        ) : (
          <>
            <p>{lead}</p>
            <label className="field"><span className="field__label">{L('ui.store.community.email')}</span>
              <input key="email" autoFocus required type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
          </>
        )}
        {error && <p role="alert" className="field__error">{error}</p>}
        <footer className="modal__foot">
          <button className="btn btn--primary" type="submit" disabled={busy || (sent ? code.length !== 6 : !email.trim())}>{sent ? L('ui.account.signIn') : L('ui.store.community.sendCode')}</button>
        </footer>
      </form>
    </StoreModal>
  )
}

export function Welcome(): ReactNode {
  return (
    <div className="lj-welcome" aria-hidden="true">
      <Face agent={{ name: '', color: 'teal' }} size={46} still />
      <Face agent={{ name: '', color: 'amber' }} size={62} still />
      <Face agent={{ name: '', color: 'violet' }} size={46} still />
    </div>
  )
}

const platformName = (t: LinkedTucano): string =>
  t.platform === 'server' ? L('ui.account.server') : t.platform === 'mac' ? 'Mac' : t.platform === 'windows' ? 'Windows' : 'Linux'

// Configurações › Geral › Conta do Tucano.
export function AccountCard(): ReactNode {
  const owner = useStore(amOwner)
  const [state, setState] = useState<AccountState | null | undefined>(undefined) // undefined: still asking
  const [failed, setFailed] = useState('')
  const [signing, setSigning] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = async (): Promise<void> => {
    setFailed('')
    try {
      setState(await call('accountState'))
    } catch (e) {
      setFailed(message(e))
    }
  }
  useEffect(() => { void load() }, [])

  const leave = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.account.signOut'),
      body: state?.linked
        ? L('ui.account.thisTucanoLeavesYourAccount')
        : L('ui.account.youSignOutOfTheAccountOn'),
      confirm: L('ui.account.signOut2')
    })
    if (!ok) return
    setBusy(true)
    try {
      await call('accountLeave')
      setState(null)
      toast(L('ui.account.youSignedOut'))
    } catch (e) {
      toast(message(e))
    } finally {
      setBusy(false)
    }
  }

  const unlink = async (t: LinkedTucano): Promise<void> => {
    const ok = await confirmDialog({
      title: L('ui.account.takeNameOutOfTheAccount', { name: t.name }),
      body: t.here
        ? L('ui.account.thisTucanoLeavesYourAccount2')
        : L('ui.account.itLeavesYourAccountAndIs'),
      confirm: L('ui.account.takeOut')
    })
    if (!ok) return
    setBusy(true)
    try {
      setState(await call('accountUnlink', { id: t.id }))
    } catch (e) {
      toast(message(e))
    } finally {
      setBusy(false)
    }
  }

  const title = L('ui.account.tucanoAccount')
  if (state === undefined && !failed) return <Card title={title} section="app-account"><p className="muted small">{L('ui.account.loading')}</p></Card>

  if (!state) {
    return (
      <Card title={title} section="app-account" lead={L('ui.account.optionalWithItYouPublish')}>
        {failed && <p className="field__error" role="alert">{failed}</p>}
        <div className="key-row">
          <Icon name="user" />
          <div className="grow">
            <strong>{L('ui.account.youreNotSignedIn')}</strong>
            <p className="muted small">{L('ui.account.tucanoWorksTheSameWithout')}</p>
          </div>
          {failed
            ? <button type="button" className="btn" onClick={() => void load()}>{L('ui.account.tryAgain')}</button>
            : <button type="button" className="btn btn--primary" onClick={() => setSigning(true)}>{L('ui.account.signInOrCreateOne')}</button>}
        </div>
        {signing && (
          <SignIn
            lead={owner
              ? L('ui.account.signingInPutsThisTucanoIn')
              : L('ui.account.youSignInForYourselfThis')}
            onClose={() => setSigning(false)}
            onEnter={() => { setSigning(false); void load() }}
          />
        )}
      </Card>
    )
  }

  const { account, tucanos, linked } = state
  return (
    <Card title={title} section="app-account">
      <div className="key-row">
        <Icon name="user" />
        <div className="grow">
          <strong>{account.name || account.email}</strong>
          <p className="muted small">
            {account.name ? `${account.email} · ` : ''}
            {linked ? L('ui.account.thisTucanoIsInYourAccount')
              : owner ? L('ui.account.thisTucanoIsntInThisAccount')
                : L('ui.account.youSignedInForYourselfThis')}
          </p>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={() => void leave()}>{L('ui.account.signOut2')}</button>
      </div>
      {tucanos.length > 0 && (
        <>
          <h4 className="account-list__head">{L('ui.account.yourTucanos')}</h4>
          <ul className="account-list">
            {tucanos.map((t) => (
              <li key={t.id} className="key-row">
                <Icon name={t.platform === 'server' ? 'server' : 'laptop'} />
                <div className="grow">
                  <span className="account-list__name"><strong>{t.name}</strong>{t.here && <span className="account-list__here">{L('ui.account.thisOne')}</span>}</span>
                  <p className="muted small">
                    {[platformName(t), t.version && L('ui.account.versionVersion', { version: t.version }), !t.here && L('ui.account.openedAgo', { ago: ago(Date.parse(t.lastSeenAt)) })].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => void unlink(t)}>{L('ui.account.takeOut')}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <Profile account={account} saved={(next) => setState({ ...state, account: next })} />
    </Card>
  )
}

// How they show on what they publish in the Loja: their name, and where people can find them. Only a
// handle per known network: the address is made from it (shared/social.ts).
function Profile({ account, saved }: { account: StoreAccount; saved: (account: StoreAccount) => void }): ReactNode {
  const [name, setName] = useState(account.name ?? '')
  const [typed, setTyped] = useState<Record<Network, string>>(() => Object.fromEntries(NETWORKS.map((n) => [n, account.links?.[n] ?? ''])) as Record<Network, string>)
  const [busy, setBusy] = useState(false)
  const wrong = NETWORKS.filter((n) => typed[n].trim() && !handleOf(n, typed[n]))
  const save = async (): Promise<void> => {
    if (wrong.length) return
    setBusy(true)
    try {
      const links = Object.fromEntries(NETWORKS.flatMap((n) => { const h = handleOf(n, typed[n]); return h ? [[n, h]] : [] }))
      const next = await call('accountProfile', { name: name.trim() || undefined, links })
      saved(next)
      setTyped(Object.fromEntries(NETWORKS.map((n) => [n, next.links?.[n] ?? ''])) as Record<Network, string>)
      toast(L('ui.account.profileSaved'))
    } catch (e) {
      toast(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="account-profile" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <h4 className="account-list__head">{L('ui.account.yourProfileInTheStore')}</h4>
      <p className="muted small">{L('ui.account.showsOnWhatYouPublishYour')}</p>
      <label className="field">
        <span className="field__label">{L('ui.account.name')}</span>
        <input type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="account-profile__links">
        {NETWORKS.map((n) => (
          <label key={n} className={`account-profile__link ${wrong.includes(n) ? 'is-invalid' : ''}`}>
            <SocialMark network={n} />
            <span className="sr-only">{NETWORK_NAMES[n]}</span>
            <input type="text" placeholder={`${NETWORK_NAMES[n]} · @`} value={typed[n]} maxLength={120} spellCheck={false} autoCapitalize="off"
              aria-invalid={wrong.includes(n)} onChange={(e) => setTyped({ ...typed, [n]: e.target.value })} />
          </label>
        ))}
      </div>
      {wrong.length > 0 && <p className="field__error">{L('ui.account.checkTheOnWrong', { wrong: wrong.map((n) => NETWORK_NAMES[n]).join(', ') })}</p>}
      <div><button type="submit" className="btn" disabled={busy || wrong.length > 0}>{L('ui.account.saveProfile')}</button></div>
    </form>
  )
}
