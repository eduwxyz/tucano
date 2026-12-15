// The Loja's rules for whoever publishes: in the Loja's menu, and agreed to before each version goes to
// the review (Publish.tsx). Short on purpose: what may go in, what never may, and what happens after.
import type { ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import { Icon } from '../ui'
import { StoreModal } from './StoreModal'

const rules = (): { title: string; items: string[]; never?: true }[] => [
  {
    title: L('ui.store.rules.whatYouPublish'),
    items: [
      L('ui.store.rules.onlyWhatIsYoursOrWhatYou'),
      L('ui.store.rules.agentDoesWhatItsPageSays'),
      L('ui.store.rules.noPasswordsKeysOrOtherPeoples'),
      L('ui.store.rules.linksOnlyWhenTheyArePart')
    ]
  },
  {
    title: L('ui.store.rules.whatNeverGoesIn'),
    never: true,
    items: [
      L('ui.store.rules.nothingThatDeceivesHarms'),
      L('ui.store.rules.nothingForSpamScamsHarassment')
    ]
  },
  {
    title: L('ui.store.rules.afterYouSendIt'),
    items: [
      L('ui.store.rules.everyVersionIsReviewedBefore'),
      L('ui.store.rules.itemShowsWithYourNameNever'),
      L('ui.store.rules.whoeverAddsItReviewsEverything'),
      L('ui.store.rules.youCanTakeTheItemOutOfThe')
    ]
  }
]

export function RulesList(): ReactNode {
  return (
    <div className="lj-rules">
      {rules().map((g) => (
        <section key={g.title} className={`lj-rules__group ${g.never ? 'lj-rules__group--never' : ''}`}>
          <h3>{g.title}</h3>
          <ul>
            {g.items.map((t) => <li key={t}><Icon name={g.never ? 'x' : 'check'} size={14} />{t}</li>)}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function RulesModal({ onClose }: { onClose: () => void }): ReactNode {
  return (
    <StoreModal title={L('ui.store.rules.storeRules')} className="lj-rules-modal" onClose={onClose}>
      <p className="lj-rules__lead">{L('ui.store.rules.forWhoeverPublishesAgents')}</p>
      <RulesList />
      <footer className="modal__foot"><button className="btn btn--primary" onClick={onClose}>{L('ui.store.rules.gotIt')}</button></footer>
    </StoreModal>
  )
}
