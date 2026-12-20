import type { ReactNode } from 'react'
import { L } from '../../../shared/lang'
import { accountEnabled, updateSettings, useStore, youPerson } from '../store'

export function EmailBanner({ leve = false }: { leve?: boolean }): ReactNode {
  const me = useStore(youPerson)
  const remind = useStore((s) => s.settings.emailReminderAt)
  if (!accountEnabled() || !me || me.email || (remind && remind > Date.now())) return null
  const later = (): void => updateSettings({ emailReminderAt: Date.now() + 7 * 86_400_000 })
  return (
    <aside className={leve ? 'email-banner lv-card' : 'email-banner'}>
      <div>
        <strong>{L('ui.account.title')}</strong>
        <div>{L('ui.account.help')}</div>
      </div>
      <a className={leve ? 'lv-btn lv-btn--go' : 'btn btn--primary btn--sm'} href="/conta/vincular">{L('ui.account.confirm')}</a>
      <button className={leve ? 'lv-btn' : 'btn btn--sm'} onClick={later}>{L('ui.account.later')}</button>
    </aside>
  )
}
