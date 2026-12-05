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
  { yes: true, title: L('Na sua conversa privada com um colega', 'In your private conversation with a colleague'), text: L('Quando o pedido é seu.', 'When the request is yours.') },
  { yes: true, title: L('Nas suas rotinas marcadas Só pra mim', 'In your routines marked Only for me'), text: L('Uma que confere a sua agenda toda manhã, por exemplo.', 'One that checks your calendar every morning, for example.') },
  { yes: false, title: L('Num grupo', 'In a group'), text: L('Lá valem só os serviços da empresa. O colega continua na conversa privada com você.', 'Only the company’s services count there. The colleague goes on in the private conversation with you.') },
  { yes: false, title: L('No pedido de outra pessoa', 'In someone else’s request'), text: L('Nem de quem cuida do colega, nem de quem cuida do Tucano.', 'Not of whoever looks after the colleague, nor of whoever looks after Tucano.') }
]

export function YourAccounts(): ReactNode {
  const mine = useStore((s) => s.connectors.filter(isPersonal))
  const admin = useStore(amAdmin)
  return (
    <div className="lv-page lv-narrow lv-settings">
      <Back to={{ kind: 'settings' }} label={L('Ajustes', 'Settings')} />
      <PageHead title={L('Suas contas', 'Your accounts')} lead={L('O que você ligou. Os colegas usam por você, e ninguém mais do time usa nem vê.', 'What you linked. The colleagues use it for you, and no one else on the team uses or sees it.')} />

      <section className="lv-set" aria-label={L('Suas contas', 'Your accounts')}>
        {mine.length === 0 ? (
          <p className="lv-calm lv-svc__none">{L('Nenhum serviço pra você ligar ainda. Quem cuida do Tucano escolhe quais são de cada pessoa.', 'No service for you to link yet. Whoever looks after Tucano picks which ones are each person’s.')}</p>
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
          {L('Quando os colegas usam a sua conta', 'When the colleagues use your account')}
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
              <span className={`lv-acc__word ${r.yes ? 'is-yes' : ''}`}>{r.yes ? L('Usam', 'They use it') : L('Nunca', 'Never')}</span>
            </div>
          ))}
        </div>
        <p className="lv-set__note">{L('Enviar, apagar ou pagar pela sua conta sempre pede o seu ok. Ninguém aprova por você.', 'Sending, deleting or paying through your account always asks for your ok. No one approves for you.')}</p>
      </section>

      <section className="lv-set lvt-set" aria-labelledby="lv-acc-company">
        <div className="lvt-set__head">
          <div className="lvt-sec-text">
            <h2 id="lv-acc-company" className="lv-h2">
              {L('Da empresa', 'The company’s')}
            </h2>
            <p>{L('Os colegas usam pra todo mundo, e nos grupos.', 'The colleagues use them for everyone, and in groups.')}</p>
          </div>
          <span className="lvt-only">
            <Icon name="lock" size={13} /> {L('Quem cuida do Tucano liga', 'Whoever looks after Tucano links them')}
          </span>
        </div>
        <CompanyRows />
      </section>

      {admin && (
        <div className="lv-set__foot">
          <button className="lv-link" onClick={() => navigate({ kind: 'connectors' })}>
            {L('Ver os serviços de todo o time', 'See the whole team’s services')}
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
