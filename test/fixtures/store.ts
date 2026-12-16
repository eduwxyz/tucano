// A catalog for the tests: the fourteen items written while the Loja was built, kept here so the Loja
// keeps being tested end to end while the catalog the app ships (src/shared/store.ts) is empty.
// A test puts it in place of the real one with
//   vi.mock('../src/shared/store', async (original) => ({ ...(await original()), ...fixtureStore() }))
// storeItem and storeItems come along because the real ones read the real, empty STORE.
import type { StoreItem } from '../../src/shared/store'
import { advocacia } from './store-items/advocacia'
import { agenciaDeMarketing } from './store-items/agencia-de-marketing'
import { autonomoMei } from './store-items/autonomo-mei'
import { contabilidade } from './store-items/contabilidade'
import { duda } from './store-items/duda'
import { gil } from './store-items/gil'
import { imobiliaria } from './store-items/imobiliaria'
import { iris } from './store-items/iris'
import { leo } from './store-items/leo'
import { lojaOnline } from './store-items/loja-online'
import { mel } from './store-items/mel'
import { nina } from './store-items/nina'
import { teo } from './store-items/teo'
import { tom } from './store-items/tom'

// In the order STORE had them: eight agents, then six teams.
export const FIXTURE_STORE: readonly StoreItem[] = [duda, teo, gil, nina, iris, mel, tom, leo, contabilidade, advocacia, lojaOnline, imobiliaria, agenciaDeMarketing, autonomoMei]

export const fixtureStore = (): { STORE: readonly StoreItem[]; storeItem: (id: string) => StoreItem | undefined; storeItems: (kind: StoreItem['kind']) => StoreItem[] } => ({
  STORE: FIXTURE_STORE,
  storeItem: (id) => FIXTURE_STORE.find((i) => i.id === id),
  storeItems: (kind) => FIXTURE_STORE.filter((i) => i.kind === kind)
})
