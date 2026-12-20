import { getLocales } from 'expo-localization';
import catalog from '../generated/strings.json';
import { L } from '../core/L';

/**
 * The app's words, the iPhone's: the text in the code is the Portuguese, and it's the key of the
 * iPhone's catalog (Tucano/Localizable.xcstrings), whose English is the translation. What only
 * Android says is in android-strings.json ({"português": "English"}) and strings/*.json;
 * `npm run strings` (scripts/generate.mjs) reads them all into src/generated/strings.json.
 *
 * A key is written exactly as the catalog has it, with Swift's placeholders: `%@` for a text,
 * `%lld` for a whole number (`t("há %lld min", n)`).
 */

interface Entry { readonly one?: string; readonly other: string }

const english: Record<string, Entry> = (catalog as { en: Record<string, Entry> }).en;
const portuguesePlurals: Record<string, Entry> = (catalog as { ptPlurals: Record<string, Entry> }).ptPlurals;

type Language = 'en' | 'pt';

let override: Language | null = null;
let device: { language: string; tag: string; decimal: string } | null = null;

function phone(): { language: string; tag: string; decimal: string } {
  if (device) return device;
  try {
    const l = getLocales()[0];
    device = { language: (l?.languageCode ?? 'en').toLowerCase(), tag: l?.languageTag ?? 'en-US', decimal: l?.decimalSeparator ?? '.' };
  } catch {
    device = { language: 'en', tag: 'en-US', decimal: '.' };
  }
  return device;
}

/** Swift's placeholders: %@ for a text, %lld/%ld/%d for a whole number, %lf/%f/%.Nf, positions kept. */
const spec = /%(\d+\$)?(lld|ld|lu|llu|@|lf|d|f|\.\d+f|%)/g;

function format(template: string, args: readonly unknown[]): string {
  if (args.length === 0) return template.replace(/%%/g, '%');
  try {
    let next = 0;
    const decimal = phone().decimal;
    return template.replace(spec, (_m, pos: string | undefined, kind: string) => {
      if (kind === '%') return '%';
      const index = pos ? parseInt(pos, 10) - 1 : next++;
      if (index < 0 || index >= args.length) throw new Error('missing argument');
      const arg = args[index];
      if (kind === '@') return arg == null ? 'null' : String(arg);
      if (typeof arg !== 'number' && typeof arg !== 'bigint') throw new Error('not a number');
      if (kind === 'lld' || kind === 'ld' || kind === 'd' || kind === 'lu' || kind === 'llu') {
        return typeof arg === 'bigint' ? arg.toString() : String(Math.trunc(arg));
      }
      const digits = kind.startsWith('.') ? parseInt(kind.slice(1), 10) : 6;
      return Number(arg).toFixed(digits).replace('.', decimal);
    });
  } catch {
    // As String.format failing: the template as it is.
    return template;
  }
}

function pick(entry: Entry | undefined, key: string, count: number): string {
  if (entry == null) return key;
  if (count === 1 && entry.one != null) return entry.one;
  return entry.other;
}

export const L10n = {
  /** English, unless the phone (or the app's own language) is in Portuguese. */
  get isEnglish(): boolean {
    const language = override ?? phone().language;
    return language !== 'pt';
  },

  /**
   * The locale dates and times are written in (Kotlin's `Locale.getDefault()`): the phone's, or,
   * when the app's own language differs from it, that language's.
   */
  get locale(): string {
    const p = phone();
    if (override == null || override === p.language) return p.tag;
    return override === 'pt' ? 'pt-BR' : 'en-US';
  },

  /** The app's own language over the phone's: 'pt', 'en', or null to follow the phone again. */
  setLanguage(language: Language | null): void {
    override = language;
  },

  /** Reads the phone's language again (after it changed in the system settings). */
  refresh(): void {
    device = null;
  },

  /** The key's words in the app's language, with its placeholders filled. */
  text(key: string, args: readonly unknown[]): string {
    const template = this.isEnglish ? english[key]?.other ?? key : key;
    return format(template, args);
  },

  /** A sentence with a count, in its singular or plural form ("1 reply", "3 replies"). */
  plural(key: string, count: number, args: readonly unknown[]): string {
    const entry = this.isEnglish ? english[key] : portuguesePlurals[key];
    return format(pick(entry, key, count), [count, ...args]);
  },

  /** The form picked by `count`, filled with `args` as given (the count among them, where the sentence has it). */
  pluralWith(key: string, count: number, args: readonly unknown[]): string {
    const entry = this.isEnglish ? english[key] : portuguesePlurals[key];
    return format(pick(entry, key, count), args);
  },
};

/** The app's words: `t("Conversas")`, `t("há %lld min", n)`, `t("Conversar com %@", a.name)`. */
export function t(key: string, ...args: unknown[]): string {
  return L10n.text(key, args);
}

/** With a count that picks the form: `tp("%lld respostas", n)` (the count is the first placeholder). */
export function tp(key: string, count: number, ...args: unknown[]): string {
  return L10n.plural(key, Math.trunc(count), args);
}

/** The count somewhere else in the sentence: `tpAt("%@ · %lld ferramentas", n, word, n)`, the args in order. */
export function tpAt(key: string, count: number, ...args: unknown[]): string {
  return L10n.pluralWith(key, Math.trunc(count), args);
}

/** What the core says (an answer's "Outra coisa"), in the app's language: App.tsx calls it once, at start. */
export function installCoreTranslation(): void {
  L.translate = (text: string) => L10n.text(text, []);
}

// Hooked as soon as the words load, so nothing the core says comes out before it (App.tsx may call it again).
installCoreTranslation();
