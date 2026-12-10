// Ajustes › Onde você entrou: the sites a colleague's browser has an account open on, by colleague, each to sign
// out of (browserSessions in the core). With more people here a colleague has one browser per person, used only in
// that person's own conversation with it, and one for the company, used in groups: the reader's own sites first,
// then the company's, which whoever looks after the Tucano reads and closes and anyone else only counts.
// "Sair" closes one site; "Sair de todos" clears those browsers whole. Completo's face of it is Cofre › Sessões.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { L } from '../../../../shared/lang'
import type { BrowserSession, BrowserSessions } from '../../../../shared/types'
import { browserProfiles, browserSessions, browserSignOut, useStore } from '../../store'
import { confirmDialog } from '../Dialogs'
import { message as errorText } from '../Invite'
import { AgentAvatar, Icon } from '../ui'
import { Back, PageHead } from './Leve'
import { useNow } from './hooks'
import { daysAgo } from './leve-data'
import { Calm } from './team/bits'

// Whose browser a list is of: the reader's own (alone, the only one there is), or the company's.
type Whose = 'mine' | 'team'

// The sites of one list, under the colleague whose browser they are open in.
const byColleague = (items: BrowserSession[]): { agentId: string; sites: BrowserSession[] }[] => {
  const groups = new Map<string, BrowserSession[]>()
  for (const x of items) groups.set(x.agentId, [...(groups.get(x.agentId) ?? []), x])
  return [...groups].map(([agentId, sites]) => ({ agentId, sites }))
}

// How many sites the company's browsers are signed in to, for whoever may not read which.
export const companySitesWords = (n: number): string =>
  n === 0 ? L('ui.leve.signedIn.noSiteOnTheCompanysAccount') : n === 1 ? L('ui.leve.signedIn.n1SiteOnTheCompanysAccount') : L('ui.leve.signedIn.nSitesOnTheCompanysAccount', { n })

function Colleagues({ items, whose, busy, now, signOut }: { items: BrowserSession[]; whose: Whose; busy: boolean; now: number; signOut: (x: BrowserSession) => void }): ReactNode {
  const agents = useStore((s) => s.agents)
  // Under the company's own heading the colleagues are one level down.
  const Name = whose === 'team' ? 'h3' : 'h2'
  return (
    <div className="lv-in__list">
      {byColleague(items).map(({ agentId, sites }) => {
        const agent = agents.find((a) => a.id === agentId)
        const name = agent?.name ?? L('ui.leve.signedIn.colleagueWhoLeft')
        return (
          <section key={agentId} className="lv-in__group" data-colleague={agentId} aria-label={name}>
            <div className="lv-in__who">
              {/* The name is beside it. */}
              {agent && (
                <span aria-hidden>
                  <AgentAvatar agent={agent} size={28} still />
                </span>
              )}
              <Name className="lv-h2">{name}</Name>
              {agent?.role && <span className="lv-in__role">{agent.role}</span>}
            </div>
            <div className="lv-card lv-set__card">
              {sites.map((x) => (
                <div key={x.site} className="lv-set__row lv-in__row" data-site={x.site}>
                  <span className="lv-in__icon" aria-hidden>
                    <Icon name="globe" size={18} />
                  </span>
                  <span className="lv-set__text">
                    <span>{x.site}</span>
                    <span className="lv-muted lv-small">
                      {whose === 'team' ? L('ui.leve.signedIn.openedDaysago', { daysAgo: daysAgo(x.since, now) }) : L('ui.leve.signedIn.youSignedInDaysago', { daysAgo: daysAgo(x.since, now) })}
                      {' · '}
                      {L('ui.leve.signedIn.usedDaysago', { daysAgo: daysAgo(x.used, now) })}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="lv-btn lv-btn--small"
                    disabled={busy}
                    aria-label={whose === 'team' ? L('ui.leve.signedIn.signOutOfSiteInNameSCompany', { site: x.site, name }) : L('ui.leve.signedIn.signOutOfSiteInNameSBrowser', { site: x.site, name })}
                    onClick={() => signOut(x)}
                  >
                    {L('ui.leve.signedIn.signOut')}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export function SignedIn(): ReactNode {
  const [data, setData] = useState<BrowserSessions | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const rev = useStore((s) => s.browserSessionsRev)
  const now = useNow()
  const asked = useRef(0)
  const load = (): void => {
    const n = ++asked.current // the latest answer is the one kept
    void browserSessions().then(
      (d) => n === asked.current && setData(d),
      (e: unknown) => n === asked.current && setError(errorText(e))
    )
  }
  useEffect(load, [rev])
  // One at a time: every button waits while a sign-out runs, and the list is read again when it ends.
  const signOut = (p: { agentId?: string; site?: string; team?: boolean }): void => {
    if (busy) return
    setBusy(true)
    setError('')
    browserSignOut(p)
      .then(load, (e: unknown) => setError(errorText(e)))
      .finally(() => setBusy(false))
  }
  // The core says which it is: with more people it sends the company's list, or how many sites it has. Until it
  // answers, what the store already knows of it.
  const profiles = useStore(browserProfiles)
  const several = data ? data.team !== undefined || data.teamCount !== undefined : profiles
  const signOutAll = (whose: Whose): void =>
    void confirmDialog(
      whose === 'team'
        ? {
            title: L('ui.leve.signedIn.signOutOfAllTheCompanysSites'),
            body: L('ui.leve.signedIn.thisClosesEverythingOpen'),
            confirm: L('ui.leve.signedIn.signOutOfAll'),
            danger: true
          }
        : {
            title: L('ui.leve.signedIn.signOutOfAllSites'),
            body: several
              ? L('ui.leve.signedIn.thisClosesEverythingYouOpened')
              : L('ui.leve.signedIn.thisClosesEverythingOpen2'),
            confirm: L('ui.leve.signedIn.signOutOfAll'),
            danger: true
          }
    ).then((ok) => {
      if (ok) signOut(whose === 'team' ? { team: true } : {})
    })
  const sites = data?.teamCount?.sites ?? 0
  return (
    <div className="lv-page lv-narrow lv-settings lv-in">
      <Back to={{ kind: 'settings' }} label={L('ui.leve.signedIn.settings')} />
      <PageHead
        title={L('ui.leve.signedIn.whereYouSignedIn')}
        lead={
          several
            ? L('ui.leve.signedIn.sitesYouSignedInToThrough')
            : L('ui.leve.signedIn.sitesWhereEachColleagues')
        }
        right={
          data ? (
            <button type="button" className="lv-btn lv-in__all" disabled={busy} onClick={() => signOutAll('mine')}>
              {L('ui.leve.signedIn.signOutOfAll')}
            </button>
          ) : undefined
        }
      />
      {error && <p className="lv-draft__error">{error}</p>}
      {data && (
        <>
          <section className="lv-set" aria-label={L('ui.leve.signedIn.whereYouSignedIn')}>
            {data.mine.length === 0 ? (
              <p className="lv-calm lv-svc__none">{L('ui.leve.signedIn.noSiteOpenYetItShowsHere')}</p>
            ) : (
              <Colleagues items={data.mine} whose="mine" busy={busy} now={now} signOut={(x) => signOut({ agentId: x.agentId, site: x.site })} />
            )}
          </section>

          {several && (
            <section className="lv-set lvt-set" aria-labelledby="lv-in-company">
              <div className="lvt-set__head">
                <div className="lvt-sec-text">
                  <h2 id="lv-in-company" className="lv-h2">
                    {L('ui.leve.signedIn.companysBrowser')}
                  </h2>
                  <p>{L('ui.leve.signedIn.eachColleagueAlsoHasACompany')}</p>
                </div>
                <span className="lvt-only">
                  <Icon name="lock" size={13} /> {L('ui.leve.signedIn.onlyWhoLooksAfterTucano')}
                </span>
                {data.team && (
                  <button type="button" className="lv-btn lv-btn--small" disabled={busy} onClick={() => signOutAll('team')}>
                    {L('ui.leve.signedIn.signOutOfAll')}
                  </button>
                )}
              </div>
              {data.team ? (
                data.team.length === 0 ? (
                  <p className="lv-calm lv-svc__none">{companySitesWords(0)}</p>
                ) : (
                  <Colleagues items={data.team} whose="team" busy={busy} now={now} signOut={(x) => signOut({ agentId: x.agentId, site: x.site, team: true })} />
                )
              ) : (
                <div className="lv-card lv-set__card">
                  <div className="lv-set__row lv-in__row">
                    <span className="lv-in__icon lv-in__icon--company" aria-hidden>
                      <Icon name="home" size={18} />
                    </span>
                    <span className="lv-set__text">
                      <span>{companySitesWords(sites)}</span>
                      <span className="lv-muted lv-small">{L('ui.leve.signedIn.onlyWhoLooksAfterTucanoSees')}</span>
                    </span>
                  </div>
                </div>
              )}
            </section>
          )}

          <Calm>
            {L('ui.leve.signedIn.signingOutClosesYourAccount')}
          </Calm>
        </>
      )}
    </div>
  )
}
