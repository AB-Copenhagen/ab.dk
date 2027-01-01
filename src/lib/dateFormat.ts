export const AB_TIMEZONE = 'Europe/Copenhagen';

// `timeZoneName: 'short'` on every kickoff-time format below renders as "CET"
// or "CEST" (Intl resolves the correct one for the given date against
// AB_TIMEZONE) — every kick-off time is Danish local time, labelled as such,
// regardless of the visitor's own timezone or browser locale (see the LOC-5
// audit issue: times used to be silently re-rendered in the visitor's own
// timezone client-side, which disagreed between pages and was never labelled
// either way).
export const TIME_OPTS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
};
export const TIME_24H_OPTS: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZoneName: 'short',
};
export const TIME_12H_OPTS: Intl.DateTimeFormatOptions = {
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZoneName: 'short',
};
export const GRID_DATE_OPTS: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
};
export const DATE_SHORT_OPTS: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
};
export const DATE_TIME_SHORT_OPTS: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
};
export const DATE_LONG_YEAR_OPTS: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
};
export const DATE_WEEKDAY_MONTH_DAY_OPTS: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
};

/**
 * Match kickoff times are Danish local time — always rendered in
 * Europe/Copenhagen, labelled with the zone abbreviation (see TIME_OPTS
 * above), regardless of the visitor's own timezone.
 */
export function fmtDate(
  iso: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
  timeZone: string = AB_TIMEZONE
): string {
  return new Date(iso).toLocaleString(locale, { ...options, timeZone });
}

const ARTICLE_DATE_OPTS: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
};

// Module-level singletons, not constructed per call — this formats every
// article date on the news listing and article detail pages (da + en), and
// there are only ever these two locale variants.
const ARTICLE_DATE_FORMATTERS: Record<'da' | 'en', Intl.DateTimeFormat> = {
  da: new Intl.DateTimeFormat('da-DK', ARTICLE_DATE_OPTS),
  en: new Intl.DateTimeFormat('en-US', ARTICLE_DATE_OPTS),
};

/** Formats an article's publish date for display — shared by the news listing and article detail pages. */
export function formatArticleDate(iso: string, locale: 'da' | 'en'): string {
  try {
    return ARTICLE_DATE_FORMATTERS[locale].format(new Date(iso));
  } catch {
    return '';
  }
}
