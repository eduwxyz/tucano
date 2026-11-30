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
  n === 0 ? L('Nenhum site com a conta da empresa por enquanto.', 'No site on the company’s account yet.') : n === 1 ? L('1 site com a conta da empresa', '1 site on the company’s account') : L(`${n} sites com a conta da empresa`, `${n} sites on the company’s account`)

function Colleagues({ items, whose, busy, now, signOut }: { items: BrowserSession[]; whose: Whose; busy: boolean; now: number; signOut: (x: BrowserSession) => void }): ReactNode {
  const agents = useStore((s) => s.agents)
  // Under the company's own heading the colleagues are one level down.
  const Name = whose === 'team' ? 'h3' : 'h2'
  return (
    <div className="lv-in__list">
      {byColleague(items).map(({ agentId, sites }) => {
        const agent = agents.find((a) => a.id === agentId)
        const name = agent?.name ?? L('Um colega que saiu', 'A colleague who left')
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
                      {whose === 'team' ? L(`Aberto ${daysAgo(x.since, now)}`, `Opened ${daysAgo(x.since, now)}`) : L(`Você entrou ${daysAgo(x.since, now)}`, `You signed in ${daysAgo(x.since, now)}`)}
                      {' · '}
                      {L(`usado ${daysAgo(x.used, now)}`, `used ${daysAgo(x.used, now)}`)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="lv-btn lv-btn--small"
                    disabled={busy}
                    aria-label={whose === 'team' ? L(`Sair de ${x.site} no navegador da empresa de ${name}`, `Sign out of ${x.site} in ${name}’s company browser`) : L(`Sair de ${x.site} no navegador de ${name}`, `Sign out of ${x.site} in ${name}’s browser`)}
                    onClick={() => signOut(x)}
                  >
                    {L('Sair', 'Sign out')}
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
            title: L('Sair de todos os sites da empresa?', 'Sign out of all the company’s sites?'),
            body: L(
              'Fecha tudo o que está aberto no navegador da empresa de cada colega, até o que foi aberto antes desta lista existir, e apaga o que foi baixado lá. Nos grupos, os colegas vão precisar entrar de novo nos sites. O navegador de cada pessoa não muda, e as senhas continuam em Logins guardados.',
              'This closes everything open in each colleague’s company browser, even what was opened before this list existed, and deletes what was downloaded there. In groups, the colleagues will need to sign in to the sites again. Each person’s own browser doesn’t change, and the passwords stay in Saved logins.'
            ),
            confirm: L('Sair de todos', 'Sign out of all'),
            danger: true
          }
        : {
            title: L('Sair de todos os sites?', 'Sign out of all sites?'),
            body: several
              ? L(
                  'Fecha tudo o que você abriu no navegador de cada colega, até o que abriu antes desta lista existir, e apaga o que foi baixado lá. Você vai precisar entrar de novo nos sites. O navegador da empresa e o das outras pessoas não mudam, e as senhas continuam em Logins guardados.',
                  'This closes everything you opened in each colleague’s browser, even what you opened before this list existed, and deletes what was downloaded there. You will need to sign in to the sites again. The company’s browser and other people’s don’t change, and the passwords stay in Saved logins.'
                )
              : L(
                  'Fecha tudo o que está aberto no navegador de cada colega, até o que foi aberto antes desta lista existir, e apaga o que foi baixado lá. Vai ser preciso entrar de novo nos sites. As senhas continuam em Logins guardados.',
                  'This closes everything open in each colleague’s browser, even what was opened before this list existed, and deletes what was downloaded there. The sites will need signing in to again. The passwords stay in Saved logins.'
                ),
            confirm: L('Sair de todos', 'Sign out of all'),
            danger: true
          }
    ).then((ok) => {
      if (ok) signOut(whose === 'team' ? { team: true } : {})
    })
  const sites = data?.teamCount?.sites ?? 0
  return (
    <div className="lv-page lv-narrow lv-settings lv-in">
      <Back to={{ kind: 'settings' }} label={L('Ajustes', 'Settings')} />
      <PageHead
        title={L('Onde você entrou', 'Where you signed in')}
        lead={
          several
            ? L('Os sites em que você entrou pelo navegador de cada colega. Ficam abertos só pros seus pedidos.', 'The sites you signed in to through each colleague’s browser. They stay open only for your own requests.')
            : L('Os sites em que o navegador de cada colega está com uma conta aberta.', 'The sites where each colleague’s browser has an account open.')
        }
        right={
          data ? (
            <button type="button" className="lv-btn lv-in__all" disabled={busy} onClick={() => signOutAll('mine')}>
              {L('Sair de todos', 'Sign out of all')}
            </button>
          ) : undefined
        }
      />
      {error && <p className="lv-draft__error">{error}</p>}
      {data && (
        <>
          <section className="lv-set" aria-label={L('Onde você entrou', 'Where you signed in')}>
            {data.mine.length === 0 ? (
              <p className="lv-calm lv-svc__none">{L('Nenhum site aberto por enquanto. Aparece aqui quando você entra num site pelo navegador de um colega.', 'No site open yet. It shows here once you sign in to a site through a colleague’s browser.')}</p>
            ) : (
              <Colleagues items={data.mine} whose="mine" busy={busy} now={now} signOut={(x) => signOut({ agentId: x.agentId, site: x.site })} />
            )}
          </section>

          {several && (
            <section className="lv-set lvt-set" aria-labelledby="lv-in-company">
              <div className="lvt-set__head">
                <div className="lvt-sec-text">
                  <h2 id="lv-in-company" className="lv-h2">
                    {L('O navegador da empresa', 'The company’s browser')}
                  </h2>
                  <p>{L('Cada colega tem também um navegador da empresa, usado nos grupos.', 'Each colleague also has a company browser, used in groups.')}</p>
                </div>
                <span className="lvt-only">
                  <Icon name="lock" size={13} /> {L('Só quem cuida do Tucano', 'Only who looks after Tucano')}
                </span>
                {data.team && (
                  <button type="button" className="lv-btn lv-btn--small" disabled={busy} onClick={() => signOutAll('team')}>
                    {L('Sair de todos', 'Sign out of all')}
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
                      <span className="lv-muted lv-small">{L('Só quem cuida do Tucano vê a lista e fecha.', 'Only who looks after Tucano sees the list and signs out.')}</span>
                    </span>
                  </div>
                </div>
              )}
            </section>
          )}

          <Calm>
            {L(
              'Sair fecha a sua conta naquele site. A senha, se você guardou, continua em Logins guardados. Esta lista começou agora: o que você abriu antes não aparece, e “Sair de todos” fecha também isso.',
              'Signing out closes your account on that site. The password, if you kept it, stays in Saved logins. This list started now: what you opened before doesn’t show, and “Sign out of all” closes that too.'
            )}
          </Calm>
        </>
      )}
    </div>
  )
}
