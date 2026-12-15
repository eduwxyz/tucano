// The fixtures keep both languages inline, as the Loja's items were written before the catalogs in locales/
// (they are test data, not text the app ships): Portuguese when the app speaks it, English otherwise.
import { locale } from '../../../src/shared/lang'

export const L = (pt: string, en: string): string => (locale().startsWith('pt') ? pt : en)
