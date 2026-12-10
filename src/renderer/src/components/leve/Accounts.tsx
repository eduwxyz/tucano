// Ajustes › Suas contas: with more people here, the services each person links for themselves, as whoever reads
// it has them. Their own accounts (Ligar, Desligar), when a colleague uses one and when it never does, and the
// company's services to read. It is the whole of Serviços ligados for someone who only works here, and the
// reader's own corner of it for whoever looks after the Tucano.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { amAdmin, isPersonal, navigate, sharesConnectors, useStore } from '../../store'
import { Icon } from '../ui'
import { Back, PageHead } from './Leve'
import { CompanyRows, MyServiceRow, Services } from './Services'

// Where a colleague uses the reader's own account, and where it never does.
const RULES = (): { yes: boolean; title: string; text: string }[] => [
  { yes: true, title: L('ui.leve.accounts.inYourPrivateConversation'), text: L('ui.leve.accounts.whenTheRequestIsYours') },
  { yes: true, title: L('ui.leve.accounts.inYourRoutinesMarkedOnly'), text: L('ui.leve.accounts.oneThatChecksYourCalendar') },
  { yes: false, title: L('ui.leve.accounts.inAGroup'), text: L('ui.leve.accounts.onlyTheCompanysServicesCount') },
  { yes: false, title: L('ui.leve.accounts.inSomeoneElsesRequest'), text: L('ui.leve.accounts.notOfWhoeverLooksAfterThe') }
]

export function YourAccounts(): ReactNode {
  const mine = useStore((s) => s.connectors.filter(isPersonal))
  const admin = useStore(amAdmin)
  return (
    <div className="lv-page lv-narrow lv-settings">
      <Back to={{ kind: 'settings' }} label={L('ui.leve.accounts.settings')} />
      <PageHead title={L('ui.leve.accounts.yourAccounts')} lead={L('ui.leve.accounts.whatYouLinkedTheColleagues')} />

      <section className="lv-set" aria-label={L('ui.leve.accounts.yourAccounts')}>
        {mine.length === 0 ? (
          <p className="lv-calm lv-svc__none">{L('ui.leve.accounts.noServiceForYouToLinkYet')}</p>
        ) : (
          <div className="lv-card lv-set__card">
            {mine.map((c) => (
              <MyServiceRow key={c.id} c={c} />
            ))}
          </div>
        )}
      </section>

      <section className="lv-set" aria-labelledby="lv-acc-when">
        <h2 id="lv-acc-when" className="lv-h2 lv-acc__h2">
          {L('ui.leve.accounts.whenTheColleaguesUseYour')}
        </h2>
        <div className="lv-card lv-set__card">
          {RULES().map((r) => (
            <div key={r.title} className="lv-set__row">
              <span className={`lv-acc__mark ${r.yes ? 'is-yes' : ''}`} aria-hidden>
                <Icon name={r.yes ? 'check' : 'x'} size={14} />
              </span>
              <span className="lv-set__text">
                <span>{r.title}</span>
                <span className="lv-muted lv-small">{r.text}</span>
              </span>
              <span className={`lv-acc__word ${r.yes ? 'is-yes' : ''}`}>{r.yes ? L('ui.leve.accounts.theyUseIt') : L('ui.leve.accounts.never')}</span>
            </div>
          ))}
        </div>
        <p className="lv-set__note">{L('ui.leve.accounts.sendingDeletingOrPayingThrough')}</p>
      </section>

      <section className="lv-set lvt-set" aria-labelledby="lv-acc-company">
        <div className="lvt-set__head">
          <div className="lvt-sec-text">
            <h2 id="lv-acc-company" className="lv-h2">
              {L('ui.leve.accounts.companys')}
            </h2>
            <p>{L('ui.leve.accounts.colleaguesUseThemForEveryone')}</p>
          </div>
          <span className="lvt-only">
            <Icon name="lock" size={13} /> {L('ui.leve.accounts.whoeverLooksAfterTucanoLinks')}
          </span>
        </div>
        <CompanyRows />
      </section>

      {admin && (
        <div className="lv-set__foot">
          <button className="lv-link" onClick={() => navigate({ kind: 'connectors' })}>
            {L('ui.leve.accounts.seeTheWholeTeamsServices')}
          </button>
        </div>
      )}
    </div>
  )
}

// Serviços ligados, or the reader's own accounts: with more people here, someone who only works here has just
// their own to link, and whoever looks after the Tucano gets there from "Suas contas".
export function ServicesPage({ mine }: { mine?: boolean | undefined }): ReactNode {
  const own = useStore((s) => sharesConnectors(s) && (!!mine || !amAdmin(s)))
  return own ? <YourAccounts /> : <Services />
}
