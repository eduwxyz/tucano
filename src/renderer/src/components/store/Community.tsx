// Publishing is the only part of the Loja that asks for the Tucano account (Account.tsx). The window
// never sees a session token.
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { ownClick } from '../../repeat-click'
import { L } from '../../../../shared/lang'
import { fromData, type StoreAccount, type StorePublication } from '../../../../shared/store-data'
import { call } from '../../rpc'
import { amAdmin, navigate, setTab, toast, useStore } from '../../store'
import { ContextMenu, type MenuState } from '../Dialogs'
import { StoreModal } from './StoreModal'
import { Icon } from '../ui'
import { Card, Face } from './parts'
import { Publish } from './Publish'
import { SignIn, Welcome } from '../Account'
import { RulesModal } from './Rules'

const message = (e: unknown): string => e instanceof Error ? e.message : L('ui.store.tryAgain')
type Page = 'publish' | StorePublication

// The Loja's page asks from outside the menu (the block at the end of the shelf, Home.tsx).
type Ask = { publish?: StorePublication | 'new'; rules?: true; mine?: true; signIn?: true }
const listeners = new Set<(ask: Ask) => void>()
const tell = (ask: Ask): void => listeners.forEach((l) => l(ask))
const listen = (l: (ask: Ask) => void): (() => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
// item: a new version of that publication; left out, a new one.
export const askToPublish = (item?: StorePublication): void => tell({ publish: item ?? 'new' })
export const showStoreRules = (): void => tell({ rules: true })
const mineChanged = (): void => tell({ mine: true })
const askToSignIn = (): void => tell({ signIn: true })
// Settings › Geral › Conta do Tucano, where the profile shown on publications is edited.
export const editProfile = (): void => {
  setTab('settings', 'conta')
  navigate({ kind: 'settings' })
}

// The person's own publications, for the Loja's "Minhas" (Home.tsx): asked only of an admin who is signed in,
// and again after each version sent or item taken out. undefined while asking; null: not signed in.
export function useMine(admin: boolean): { items: StorePublication[] | null | undefined; error: string; reload: () => void } {
  const [items, setItems] = useState<StorePublication[] | null>()
  const [error, setError] = useState('')
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!admin) return
    let live = true
    setError('')
    void (async () => {
      try {
        // Nobody signed in here: nothing goes to tucano.sh just for opening the Loja.
        const list = (await call('accountSignedIn')) === true ? await call('storeMine') : null
        if (live) setItems(Array.isArray(list) ? list : null)
      } catch (e) {
        if (live) { setItems(null); setError(message(e)) }
      }
    })()
    return () => { live = false }
  }, [admin, turn])
  useEffect(() => listen((ask) => { if (ask.mine) setTurn((n) => n + 1) }), [])
  return { items, error, reload: () => setTurn((n) => n + 1) }
}

export function StoreMenu(): ReactNode {
  const admin = useStore(amAdmin)
  const [menu, setMenu] = useState<MenuState>(null)
  const [account, setAccount] = useState<StoreAccount | null>(null)
  const [page, setPage] = useState<Page | null>(null)
  const [busy, setBusy] = useState(false)
  const [rules, setRules] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  // Publishing opens with who is signed in: the sign-in first when nobody is.
  const start = async (next: Page): Promise<void> => {
    setBusy(true)
    try {
      setAccount((await call('accountState'))?.account ?? null)
    } catch {
      setAccount(null)
    } finally {
      setBusy(false)
    }
    setPage(next)
  }
  useEffect(() => listen((ask) => {
    if (ask.publish) void start(ask.publish === 'new' ? 'publish' : ask.publish)
    if (ask.rules) setRules(true)
    if (ask.signIn) setSigningIn(true)
  }), [])
  if (!admin) return null

  const leave = async (): Promise<void> => {
    setBusy(true)
    try {
      await call('accountLeave')
      setAccount(null)
      mineChanged() // "Minhas" forgets what it showed
      toast(L('ui.store.community.signedOut'))
    } catch (e) {
      toast(message(e))
    } finally {
      setBusy(false)
    }
  }
  const open = async (e: MouseEvent<HTMLButtonElement>): Promise<void> => {
    const { right, bottom } = e.currentTarget.getBoundingClientRect()
    setBusy(true)
    try {
      const me = (await call('accountState'))?.account ?? null
      setAccount(me)
      const items: NonNullable<MenuState>['items'] = [
        { label: L('ui.store.community.mine'), icon: 'store', onClick: () => navigate({ kind: 'store', tab: 'mine' }) },
        { label: L('ui.store.community.myProfile'), icon: 'user', onClick: editProfile },
        { label: L('ui.store.community.storeRules'), icon: 'shield', onClick: () => setRules(true) }
      ]
      if (me) items.push('separator', { label: L('ui.store.community.leave'), onClick: () => void leave() })
      setMenu({ x: Math.max(8, right - 220), y: bottom + 4, items, ...(me ? { head: { title: me.name || me.email, lines: me.name ? [me.email] : [] } } : {}) })
    } catch (e) {
      toast(message(e))
      // A saved session can still be removed offline.
      setMenu({ x: Math.max(8, right - 220), y: bottom + 4, items: [{ label: L('ui.store.community.leave'), onClick: () => void leave() }] })
    } finally {
      setBusy(false)
    }
  }
  const close = (): void => setPage(null)
  // After a version is sent: the person's own shelf, with it in review.
  const toMine = (): void => {
    setPage(null)
    mineChanged()
    navigate({ kind: 'store', tab: 'mine' })
  }
  return (
    <div className="lj-head-actions">
      <button type="button" className="lj-publish-btn" disabled={busy} onClick={() => void start('publish')}>
        <Icon name="plus" size={16} />
        {L('ui.store.community.publishInTheStore')}
      </button>
      <button type="button" className="icon-btn" aria-label={L('ui.store.community.options')} aria-haspopup="menu" aria-expanded={!!menu} disabled={busy} onClick={(e) => void open(e)}>
        <Icon name="more" size={20} />
      </button>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      {rules && <RulesModal onClose={() => setRules(false)} />}
      {signingIn && <SignIn lead={L('ui.store.community.signInToYourTucanoAccount2')}
        onEnter={(me) => { setAccount(me); setSigningIn(false); mineChanged() }} onClose={() => setSigningIn(false)} />}
      {page && (!account ? <SignIn lead={L('ui.store.community.toPublishInTheStoreSignIn')} onEnter={setAccount} onClose={close} />
        : <Publish author={account.name} admin={account.admin} item={page === 'publish' ? undefined : page} onClose={close} onMine={toMine} />)}
    </div>
  )
}

// The Loja's "Minhas" (Home.tsx): each publication as its card, with where it stands and its versions.
export function MineShelf({ items, error, reload }: { items: StorePublication[] | null | undefined; error: string; reload: () => void }): ReactNode {
  const [confirm, setConfirm] = useState('')
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  const withdraw = async (slug: string): Promise<void> => {
    setBusy(true)
    setFailed('')
    try {
      await call('storeWithdraw', { slug })
      setConfirm('')
      reload()
    } catch (e) {
      setFailed(message(e))
    } finally {
      setBusy(false)
    }
  }
  const status = { pending: L('ui.store.community.pending'), approved: L('ui.store.community.approved'), rejected: L('ui.store.community.rejected'), withdrawn: L('ui.store.community.withdrawn') }
  if (items === undefined && !error) return <p className="lj-quiet">{L('ui.store.community.loading')}</p>
  if (!items?.length) {
    return (
      <div className="lj-empty lj-mine-shelf">
        <Welcome />
        <p>{items === null && !error ? L('ui.store.community.signInToYourTucanoAccount') : L('ui.store.community.empty')}</p>
        {error && <p role="alert" className="field__error">{error}</p>}
        {items === null && !error
          ? <button className="btn btn--primary" onClick={askToSignIn}>{L('ui.store.community.signIn')}</button>
          : <button className="btn btn--primary" onClick={() => askToPublish()}>{L('ui.store.community.publishInTheStore')}</button>}
      </div>
    )
  }
  return (
    <div className="lj-mine-shelf">
      <p className="lj-quiet lj-mine-hint">
        {L('ui.store.community.yourNameAndYourNetworksShow')}{' '}
        <button type="button" className="lj-link" onClick={editProfile}>{L('ui.store.community.editProfile')}</button>
      </p>
      {items.map((item) => {
        const latest = item.versions[0]
        const state = item.removed_at ? 'withdrawn' : latest?.status
        const card = item.previous && fromData({ ...item.previous, slug: item.slug, author: null,
          official: false, verified: false, featured: false, installs: item.installs, version: latest?.version ?? 0 })
        return (
          <section key={item.slug} className="lj-listing">
            {card ? <Card item={card} /> : <Welcome />}
            <div className="lj-history">
              <h3>{latest?.title || item.slug}</h3>
              {item.official && <span className="lj-status is-official">{L('ui.store.community.official')}</span>}
              {state && <span className={`lj-status is-${state}`}>{status[state]}</span>}
              {item.approved_version && <p className="lj-quiet">{L('ui.store.community.installs', { n: item.installs })}</p>}
              <ol>
                {item.versions.map((v) => (
                  <li key={v.id} className={`is-${item.removed_at && item.approved_version === v.id ? 'withdrawn' : v.status}`}>
                    <b>v{v.version}</b> · {item.removed_at && item.approved_version === v.id ? status.withdrawn : status[v.status]}
                    {v.note && <p className="lj-warnings">{v.note}</p>}
                  </li>
                ))}
              </ol>
              <div className="lj-actions">
                {confirm === item.slug ? (
                  <>
                    <p>{L('ui.store.community.confirm')}</p>
                    <button className="btn" disabled={busy} onClick={() => setConfirm('')}>{L('ui.store.review.cancel')}</button>
                    <button className="btn btn--danger" disabled={busy} onClick={ownClick(() => void withdraw(item.slug))}>{L('ui.store.community.withdraw')}</button>
                  </>
                ) : (
                  <>
                    <button className="btn" disabled={busy} onClick={() => askToPublish(item)}>{L('ui.store.community.newVersion')}</button>
                    {!item.removed_at && <button className="lj-link" disabled={busy} onClick={() => setConfirm(item.slug)}>{L('ui.store.community.withdraw')}</button>}
                  </>
                )}
              </div>
            </div>
          </section>
        )
      })}
      {(failed || error) && <p role="alert" className="field__error">{failed || error}</p>}
    </div>
  )
}

export function Report({ slug }: { slug: string }): ReactNode {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (): Promise<void> => {
    setBusy(true)
    try {
      await call('storeReport', { slug, reason: reason.trim() })
      setOpen(false)
      setReason('')
      toast(L('ui.store.community.reported'))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className="lj-link lj-report" onClick={() => { setOpen(true); setError('') }}>{L('ui.store.community.report')}</button>
      {open && (
        <StoreModal className="lj-report-dialog" title={L('ui.store.community.report')} onClose={() => setOpen(false)}>
          <label className="field"><span className="field__label">{L('ui.store.community.reason')}</span>
            <textarea autoFocus rows={4} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error && <p role="alert" className="field__error">{error}</p>}
          <footer className="modal__foot">
            <button className="btn btn--primary" disabled={busy || !reason.trim()} onClick={() => void send()}>{L('ui.store.community.sendReport')}</button>
          </footer>
        </StoreModal>
      )}
    </>
  )
}
