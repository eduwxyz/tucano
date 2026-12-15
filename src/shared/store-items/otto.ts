import { L } from '../lang'
import type { StoreAgent, StoreItem } from '../store'

const ottoAgent: StoreAgent = {
  handle: 'otto',
  name: 'Otto',
  role: () => L('shared.storeItems.otto.dependencySecurity'),
  color: 'graphite',
  does: () =>
    L('shared.storeItems.otto.everyDayChecksYourRepositories'),
  keeps: () => L('shared.storeItems.otto.opensThePrNeverMerges'),
  instructions: () =>
    L('shared.storeItems.otto.youTakeCareOfTheSecurity'),
  needs: [
    { service: 'code', level: 'read_write', why: () => L('shared.storeItems.otto.whereTheRepositoriesAreRead') },
    { service: 'vulnerabilities', level: 'read', why: () => L('shared.storeItems.otto.cveNowsPublicVulnerability') }
  ],
  computer: true,
  routines: [
    {
      name: () => L('shared.storeItems.otto.checkTheDependencies'),
      prompt: () =>
        L('shared.storeItems.otto.checkTheDependenciesOfThe'),
      schedule: { days: [1, 2, 3, 4, 5], time: '09:00' }
    },
    {
      name: () => L('shared.storeItems.otto.weeklySummary'),
      prompt: () =>
        L('shared.storeItems.otto.sendMeTheWeeklySummaryThe'),
      schedule: { days: [5], time: '16:00' }
    }
  ],
  tasks: [
    () => L('shared.storeItems.otto.checkTheDependenciesOfThe2'),
    () => L('shared.storeItems.otto.whichOfMyRepositoriesHave')
  ]
}

export const otto: StoreItem = {
  id: 'seguranca-das-dependencias',
  kind: 'agent',
  official: true,
  author: 'Tucano',
  tint: 'graphite',
  title: () => L('shared.storeItems.otto.dependencySecurity'),
  headline: () => L('shared.storeItems.otto.seriousFlawInYourDependencies'),
  pitch: () =>
    L('shared.storeItems.otto.checksYourRepositoriesEvery'),
  about: () =>
    L('shared.storeItems.otto.ottoChecksYourRepositories'),
  agents: [ottoAgent],
  steps: [
    { agent: 'otto', title: () => L('shared.storeItems.otto.readsTheLockfiles'), text: () => L('shared.storeItems.otto.getsTheLockfileOfEachListed') },
    {
      agent: 'otto',
      title: () => L('shared.storeItems.otto.checksOnCveNow'),
      text: () => L('shared.storeItems.otto.seesWhichPackagesHaveAFlaw')
    },
    {
      agent: 'otto',
      title: () => L('shared.storeItems.otto.opensThePullRequest'),
      text: () => L('shared.storeItems.otto.updatesTheLockfileOnItsComputer')
    },
    { agent: 'otto', title: () => L('shared.storeItems.otto.tellsYou'), text: () => L('shared.storeItems.otto.sendsTheDaysSummaryInThe') }
  ],
  featured: true
}
