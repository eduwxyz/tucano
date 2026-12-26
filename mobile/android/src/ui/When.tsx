import { L10n, t } from './L10n';

/** The calendar day of a moment, in the phone's time zone, as a comparable number. */
function dayOf(d: Date): number {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

function shifted(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

function fmt(ms: number, options: Intl.DateTimeFormatOptions, fallback: () => string): string {
  try {
    return new Intl.DateTimeFormat(L10n.locale, options).format(new Date(ms));
  } catch {
    return fallback();
  }
}

/** The time of day, short, as the phone writes it ("14:05", "2:05 PM"). */
function time(ms: number): string {
  return fmt(ms, { hour: 'numeric', minute: '2-digit' }, () => {
    const d = new Date(ms);
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
}

/** Time, the way a person says it: "agora", "há 5 min", "ontem", "12 de out". */
export const When = {
  ago(ms: number): string {
    const s = (Date.now() - ms) / 1000;
    if (s < 60) return t('agora');
    if (s < 3600) return t('há %lld min', Math.trunc(s / 60));
    const d = dayOf(new Date(ms));
    if (d === dayOf(new Date())) return time(ms);
    if (d === dayOf(shifted(-1))) return t('ontem');
    const day = new Date(ms).getDate();
    const month = fmt(ms, { month: 'short' }, () => String(new Date(ms).getMonth() + 1));
    return L10n.isEnglish ? `${month} ${day}` : `${day} de ${month}`;
  },

  /** A day's name: "Hoje", "Ontem", "17 de dezembro" (with its year only when it isn't this one). */
  day(ms: number): string {
    const d = dayOf(new Date(ms));
    if (d >= dayOf(new Date())) return t('Hoje'); // (a server's clock a little ahead is still today)
    if (d === dayOf(shifted(-1))) return t('Ontem');
    const year = new Date(ms).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' as const };
    return fmt(ms, { day: 'numeric', month: 'long', ...year }, () => new Date(ms).toDateString());
  },

  ahead(ms: number): string {
    const d = dayOf(new Date(ms));
    if (d === dayOf(new Date())) return t('hoje, %@', time(ms));
    if (d === dayOf(shifted(1))) return t('amanhã, %@', time(ms));
    return fmt(ms, { weekday: 'long' }, () => '') + ' ' + time(ms);
  },

  duration(ms: number): string {
    const s = Math.trunc(ms / 1000);
    return s < 60 ? `${Math.max(s, 1)} s` : `${Math.trunc(s / 60)} min ${s % 60} s`;
  },

  date(ms: number): string {
    return fmt(ms, { dateStyle: 'medium' }, () => new Date(ms).toDateString());
  },
};
