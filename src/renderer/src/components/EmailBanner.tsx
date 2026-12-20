import { useState, type ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { accountEnabled, answerMyEmail, personName, toast, updateSettings, useStore, youPerson } from '../store'

// On the home, on a server that signs people in by email: "Confirme seu e-mail" for someone with none
// yet, and, for someone whose email another person wrote (Pessoas › Pedir e-mail), who wrote it and
// which one, to say whether it is theirs. That one can't be put off: with it, whoever holds that
// address comes in as them. The core takes the answer only from a device they already had.
export function EmailBanner({ leve = false }: { leve?: boolean }): ReactNode {
  const me = useStore(youPerson)
  const remind = useStore((s) => s.settings.emailReminderAt)
  const by = useStore((s) => (me?.emailBy ? personName(s, me.emailBy) : ''))
  const [busy, setBusy] = useState(false)
  if (!accountEnabled() || !me) return null
  const go = leve ? 'lv-btn lv-btn--go' : 'btn btn--primary btn--sm'
  const plain = leve ? 'lv-btn' : 'btn btn--sm'
  const box = leve ? 'email-banner lv-card' : 'email-banner'
  if (me.email && me.emailBy) {
    const answer = (mine: boolean): void => {
      setBusy(true)
      void answerMyEmail(mine)
        .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
        .finally(() => setBusy(false))
    }
    return (
      <aside className={box} role="alert">
        <div>
          <strong>{L('ui.account.wroteYourEmail', { name: by, email: me.email })}</strong>
          <div>{L('ui.account.wroteYourEmailHelp')}</div>
        </div>
        <button className={go} disabled={busy} onClick={() => answer(true)}>{L('ui.account.itIsMine')}</button>
        <button className={plain} disabled={busy} onClick={() => answer(false)}>{L('ui.account.notMine')}</button>
      </aside>
    )
  }
  if (me.email || (remind && remind > Date.now())) return null
  const later = (): void => updateSettings({ emailReminderAt: Date.now() + 7 * 86_400_000 })
  return (
    <aside className={box}>
      <div>
        <strong>{L('ui.account.title')}</strong>
        <div>{L('ui.account.help')}</div>
      </div>
      <a className={go} href="/conta/vincular">{L('ui.account.confirm')}</a>
      <button className={plain} onClick={later}>{L('ui.account.later')}</button>
    </aside>
  )
}
