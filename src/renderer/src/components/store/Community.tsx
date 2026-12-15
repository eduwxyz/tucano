// Publishing is the only part of the Loja with a sign-in. The window never sees a session token.
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { L, lang } from '../../../../shared/lang'
import type { StoreAccount, StoreLang, StorePublication } from '../../../../shared/store-data'
import { call } from '../../rpc'
import { amAdmin, toast, useStore } from '../../store'
import { ContextMenu, type MenuState } from '../Dialogs'
import { Modal } from '../Modal'
import { Icon } from '../ui'
import { Publish } from './Publish'

const message = (e: unknown): string => e instanceof Error ? e.message : L('ui.store.tryAgain')
type Page = 'mine' | 'publish' | StorePublication

export function StoreMenu(): ReactNode {
  const admin = useStore(amAdmin)
  const [menu, setMenu] = useState<MenuState>(null)
  const [account, setAccount] = useState<StoreAccount | null>(null)
  const [page, setPage] = useState<Page | null>(null)
  const [busy, setBusy] = useState(false)
  if (!admin) return null

  const leave = async (): Promise<void> => {
    setBusy(true)
    try {
      await call('storeLeave')
      setAccount(null)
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
      const me = await call('storeAccount')
      setAccount(me)
      const items: NonNullable<MenuState>['items'] = [
        { label: L('ui.store.community.publish'), icon: 'plus', onClick: () => setPage('publish') },
        { label: L('ui.store.community.mine'), icon: 'store', onClick: () => setPage('mine') }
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
  return (
    <>
      <button type="button" className="icon-btn" aria-label={L('ui.store.community.options')} aria-haspopup="menu" aria-expanded={!!menu} disabled={busy} onClick={(e) => void open(e)}>
        <Icon name="more" size={20} />
      </button>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      {page && (!account ? <SignIn onEnter={setAccount} onClose={close} />
        : page === 'mine' ? <Mine onEdit={setPage} onClose={close} />
        : <Publish item={page === 'publish' ? undefined : page} onClose={close} onMine={() => setPage('mine')} />)}
    </>
  )
}

function SignIn({ onEnter, onClose }: { onEnter: (me: StoreAccount) => void; onClose: () => void }): ReactNode {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const language: StoreLang = lang() === 'pt' ? 'pt' : 'en'
      const address = { email: email.trim(), lang: language }
      if (sent) onEnter(await call('storeEnter', { ...address, code, name: name.trim() || undefined }))
      else {
        await call('storeCode', address)
        setSent(true)
      }
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={L('ui.store.community.enter')} onClose={onClose}>
      <form className="lj-form" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {sent ? (
          <>
            <p>{L('ui.store.community.sent', { email })}</p>
            <label className="field"><span className="field__label">{L('ui.store.community.code')}</span>
              <input type="text" key="code" autoFocus required autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </label>
            <label className="field"><span className="field__label">{L('ui.store.community.name')}</span>
              <input type="text" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button className="lj-link" type="button" disabled={busy} onClick={() => { setSent(false); setCode(''); setError('') }}>{L('ui.store.community.another')}</button>
          </>
        ) : (
          <>
            <p>{L('ui.store.community.onlyPublish')}</p>
            <label className="field"><span className="field__label">{L('ui.store.community.email')}</span>
              <input key="email" autoFocus required type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
          </>
        )}
        {error && <p role="alert" className="field__error">{error}</p>}
        <footer className="modal__foot">
          <button className="btn btn--primary" type="submit" disabled={busy || (sent ? code.length !== 6 : !email.trim())}>{sent ? L('ui.store.community.enter') : L('ui.store.community.sendCode')}</button>
        </footer>
      </form>
    </Modal>
  )
}

function Mine({ onEdit, onClose }: { onEdit: (item: StorePublication) => void; onClose: () => void }): ReactNode {
  const [items, setItems] = useState<StorePublication[]>()
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    call('storeMine').then((list) => live && setItems(list), (e) => live && setError(message(e)))
    return () => { live = false }
  }, [])
  const withdraw = async (slug: string): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await call('storeWithdraw', { slug })
      setConfirm('')
      setItems(await call('storeMine'))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const status = { pending: L('ui.store.community.pending'), approved: L('ui.store.community.approved'), rejected: L('ui.store.community.rejected'), withdrawn: L('ui.store.community.withdrawn') }
  return (
    <Modal title={L('ui.store.community.mine')} className="lj-publish" onClose={onClose}>
      {!items && !error && <p>{L('ui.store.community.loading')}</p>}
      {items?.length === 0 && <p>{L('ui.store.community.empty')}</p>}
      {items?.map((item) => (
        <section key={item.slug} className="lj-publication">
          <strong>{item.versions[0]?.title || item.slug}</strong>
          {item.removed_at && <span className="tag">{status.withdrawn}</span>}
          {item.versions.map((v) => (
            <div className="lj-line" key={v.id}>
              <div className="lj-line__text">
                <b>v{v.version}</b> · {item.removed_at && item.approved_version === v.id ? status.withdrawn : status[v.status]}
                {v.note && <small>{v.note}</small>}
              </div>
            </div>
          ))}
          <div className="lj-actions">
            {confirm === item.slug ? (
              <>
                <p>{L('ui.store.community.confirm')}</p>
                <button className="btn" disabled={busy} onClick={() => setConfirm('')}>{L('ui.store.review.cancel')}</button>
                <button className="btn btn--danger" disabled={busy} onClick={() => void withdraw(item.slug)}>{L('ui.store.community.withdraw')}</button>
              </>
            ) : (
              <>
                <button className="btn" disabled={busy} onClick={() => onEdit(item)}>{L('ui.store.community.newVersion')}</button>
                {!item.removed_at && <button className="lj-link" disabled={busy} onClick={() => setConfirm(item.slug)}>{L('ui.store.community.withdraw')}</button>}
              </>
            )}
          </div>
        </section>
      ))}
      {error && <p role="alert" className="field__error">{error}</p>}
    </Modal>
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
        <Modal title={L('ui.store.community.report')} onClose={() => setOpen(false)}>
          <label className="field"><span className="field__label">{L('ui.store.community.reason')}</span>
            <textarea autoFocus rows={4} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error && <p role="alert" className="field__error">{error}</p>}
          <footer className="modal__foot">
            <button className="btn btn--primary" disabled={busy || !reason.trim()} onClick={() => void send()}>{L('ui.store.community.sendReport')}</button>
          </footer>
        </Modal>
      )}
    </>
  )
}
