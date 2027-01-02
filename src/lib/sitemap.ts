import { getPlayerSlug } from '@/data/player-cms-data';
import { fetchABEvents } from '@/lib/si/client';
import { getSquadPlayers } from '@/lib/si/squad';
import {
  fetchAbtvVideos,
  fetchCollectionTypeWithMeta,
  fetchPartners,
  fetchStaffRoster,
} from '@/lib/strapi/client';
import { escapeHtml } from '@/lib/utils';

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
  alternates?: { hreflang: string; href: string }[];
}

// Wasabi object key the daily cron job (src/pages/api/cron/sitemap.ts) writes
// to, and /sitemap.xml reads from on the hot path.
export const SITEMAP_STORAGE_KEY = 'sitemap/sitemap.xml';

// da/en URL pairs for statically-routed pages (mirrors src/lib/i18n.ts's slug map).
const STATIC_ROUTES: [string, string][] = [
  ['/', '/en'],
  ['/kampe', '/en/matches'],
  ['/truppen', '/en/squad'],
  ['/nyheder', '/en/news'],
  ['/om/historik', '/en/about/history'],
  ['/om/stadion', '/en/about/stadium'],
  ['/om/ledelse', '/en/about/leadership'],
  ['/faellesskab', '/en/community'],
  ['/brand', '/en/brand'],
  ['/kontakt', '/en/contact'],
  ['/partnere', '/en/partners'],
  ['/hospitality', '/en/hospitality'],
  ['/locals-by-locals', '/en/locals-by-locals'],
  ['/medier', '/en/media'],
  ['/events', '/en/events'],
  ['/kampdag', '/en/matchday'],
  ['/myab', '/en/myab'],
  ['/abtv/browse', '/en/abtv/browse'],
  ['/privatlivspolitik', '/en/privacy-policy'],
  ['/returpolitik', '/en/refund-and-returns-policy'],
  ['/tilgaengelighed', '/en/accessibility'],
  ['/billetter', '/en/tickets'],
  ['/akademiet', '/en/academy'],
  ['/ab-i-udlandet', '/en/ab-abroad'],
  ['/hjaelp', '/en/help'],
];

// Strapi collections with no cross-locale relation model yet — a DA and EN
// row for the same real-world item aren't necessarily linked or matchable
// (unlike articles/partners below), so these get no hreflang alternates,
// same as before.
const GENERIC_STRAPI_COLLECTIONS: {
  name: string;
  daPath: (slug: string) => string;
  enPath: (slug: string) => string;
}[] = [
  { name: 'pages', daPath: (s) => `/${s}`, enPath: (s) => `/en/${s}` },
  {
    name: 'products',
    daPath: (s) => `/products/${s}`,
    enPath: (s) => `/en/products/${s}`,
  },
];

type SlugItem = { slug: string; updatedAt?: string };

// Strapi caps pageSize at 100 per request, so collections larger than that (e.g. articles)
// need every page fetched — otherwise the sitemap silently truncates after the first 100.
async function fetchAllPages<T>(
  collectionName: string,
  locale: 'da' | 'en',
  options: { fields: string[]; populate?: Record<string, unknown> }
): Promise<T[]> {
  const pageSize = 100;
  const items: T[] = [];
  let page = 1;
  let pageCount = 1;

  do {
    const result = await fetchCollectionTypeWithMeta<T[]>(collectionName, {
      locale,
      ...options,
      pagination: { page, pageSize },
    });
    if (result.data.length === 0) break;
    items.push(...result.data);
    pageCount = result.pagination.pageCount;
    page++;
  } while (page <= pageCount);

  return items;
}

function fetchAllSlugs(
  collectionName: string,
  locale: 'da' | 'en'
): Promise<SlugItem[]> {
  return fetchAllPages<SlugItem>(collectionName, locale, {
    fields: ['slug', 'updatedAt'],
  });
}

interface ArticleSlugItem extends SlugItem {
  originalPublishedAt?: string;
  localizations?: { slug: string }[];
}

function fetchAllArticles(locale: 'da' | 'en'): Promise<ArticleSlugItem[]> {
  return fetchAllPages<ArticleSlugItem>('articles', locale, {
    fields: ['slug', 'updatedAt', 'originalPublishedAt'],
    populate: { localizations: { fields: ['slug'] } },
  });
}

function altPair(
  daHref: string,
  enHref: string
): { hreflang: string; href: string }[] {
  return [
    { hreflang: 'da', href: daHref },
    { hreflang: 'en', href: enHref },
    { hreflang: 'x-default', href: daHref },
  ];
}

export async function buildSitemapEntries(
  site: string
): Promise<SitemapEntry[]> {
  const abs = (path: string) => `${site}${path}`;
  const entries: SitemapEntry[] = [];

  for (const [da, en] of STATIC_ROUTES) {
    const alternates = altPair(abs(da), abs(en));
    entries.push({ loc: abs(da), alternates });
    entries.push({ loc: abs(en), alternates });
  }

  for (const col of GENERIC_STRAPI_COLLECTIONS) {
    for (const locale of ['da', 'en'] as const) {
      const items = await fetchAllSlugs(col.name, locale);

      for (const item of items) {
        if (!item.slug) continue;
        const path =
          locale === 'da' ? col.daPath(item.slug) : col.enPath(item.slug);
        entries.push({ loc: abs(path), lastmod: item.updatedAt });
      }
    }
  }

  // Articles — real alternates via the same translation-matching the article
  // pages themselves use (src/pages/nyheder/[slug].astro): Strapi's
  // localizations relation when an editor linked the two locales, falling
  // back to a shared originalPublishedAt match for the many articles
  // published as independent, unlinked DA/EN entries. No alternates at all
  // (rather than a guessed, 404-prone path) when neither resolves — see the
  // SEO-1 audit issue. updatedAt still feeds lastmod either way.
  const [daArticles, enArticles] = await Promise.all([
    fetchAllArticles('da'),
    fetchAllArticles('en'),
  ]);
  const daSlugByPublishedAt = new Map(
    daArticles
      .filter((a) => a.originalPublishedAt)
      .map((a) => [a.originalPublishedAt, a.slug])
  );
  const enSlugByPublishedAt = new Map(
    enArticles
      .filter((a) => a.originalPublishedAt)
      .map((a) => [a.originalPublishedAt, a.slug])
  );
  for (const article of daArticles) {
    if (!article.slug) continue;
    const daPath = `/nyheder/${article.slug}`;
    const enSlug =
      article.localizations?.[0]?.slug ??
      (article.originalPublishedAt
        ? enSlugByPublishedAt.get(article.originalPublishedAt)
        : undefined);
    entries.push({
      loc: abs(daPath),
      lastmod: article.updatedAt,
      alternates: enSlug
        ? altPair(abs(daPath), abs(`/en/news/${enSlug}`))
        : undefined,
    });
  }
  for (const article of enArticles) {
    if (!article.slug) continue;
    const enPath = `/en/news/${article.slug}`;
    const daSlug =
      article.localizations?.[0]?.slug ??
      (article.originalPublishedAt
        ? daSlugByPublishedAt.get(article.originalPublishedAt)
        : undefined);
    entries.push({
      loc: abs(enPath),
      lastmod: article.updatedAt,
      alternates: daSlug
        ? altPair(abs(`/nyheder/${daSlug}`), abs(enPath))
        : undefined,
    });
  }

  // Matches — bare numeric event ID, identical slug in both locales.
  // allCompetitions: true — without it, this only requested the primary
  // league's seasonId, silently excluding cup fixtures tied to a different
  // competition/season (see the SEO-1 audit issue: /en/match/6298360, a cup
  // match, was missing).
  const events = await fetchABEvents({
    limit: 100,
    allCompetitions: true,
  }).catch(() => []);
  for (const event of events) {
    const daPath = `/kamp/${event.eventId}`;
    const enPath = `/en/match/${event.eventId}`;
    const alternates = altPair(abs(daPath), abs(enPath));
    entries.push({ loc: abs(daPath), alternates });
    entries.push({ loc: abs(enPath), alternates });
  }

  // Players — `{id}-{slugified name}`, identical slug in both locales.
  // getSquadPlayers (not the raw SI roster) so hideFromSquad players (departed,
  // retired) don't get a sitemap entry pointing at a redirecting URL.
  const players = await getSquadPlayers('da').catch(() => []);
  for (const player of players) {
    const slug = getPlayerSlug(player.id, player.name);
    const daPath = `/spiller/${slug}`;
    const enPath = `/en/player/${slug}`;
    const alternates = altPair(abs(daPath), abs(enPath));
    entries.push({ loc: abs(daPath), alternates });
    entries.push({ loc: abs(enPath), alternates });
  }

  // Staff — Strapi-driven roster (falls back to static COACHING_STAFF entries
  // internally for anyone not yet migrated); `slug` is a shared, non-localized
  // field (see AGENTS.md), so it's identical in both locales.
  const staffRoster = await fetchStaffRoster('da');
  for (const staff of staffRoster) {
    const daPath = `/stab/${staff.slug}`;
    const enPath = `/en/staff/${staff.slug}`;
    const alternates = altPair(abs(daPath), abs(enPath));
    entries.push({ loc: abs(daPath), alternates });
    entries.push({ loc: abs(enPath), alternates });
  }

  // Partners — each locale only links partners that actually have a row in
  // that locale (Strapi i18n requires an explicit per-locale entry; listing
  // a locale a partner hasn't been translated into yet would 302 for
  // crawlers). Real alternates via the same matching the partner pages
  // themselves use (src/pages/partnere/[slug].astro): Strapi's localizations
  // relation when linked, falling back to a shared-`name` match for the many
  // partners entered as independent DA/EN rows — never a guessed slug, which
  // usually doesn't exist on the other locale and 404s (see LOC-3/SEO-1).
  const [daPartners, enPartners] = await Promise.all([
    fetchPartners('da'),
    fetchPartners('en'),
  ]);
  const enPartnerSlugByDocId = new Map(
    enPartners.map((p) => [p.documentId, p.slug])
  );
  const enPartnerSlugByName = new Map(enPartners.map((p) => [p.name, p.slug]));
  const daPartnerSlugByDocId = new Map(
    daPartners.map((p) => [p.documentId, p.slug])
  );
  const daPartnerSlugByName = new Map(daPartners.map((p) => [p.name, p.slug]));

  for (const partner of daPartners) {
    const daPath = `/partnere/${partner.slug}`;
    const enSlug =
      partner.localizations?.[0]?.slug ??
      enPartnerSlugByDocId.get(partner.documentId) ??
      enPartnerSlugByName.get(partner.name);
    entries.push({
      loc: abs(daPath),
      alternates: enSlug
        ? altPair(abs(daPath), abs(`/en/partners/${enSlug}`))
        : undefined,
    });
  }
  for (const partner of enPartners) {
    const enPath = `/en/partners/${partner.slug}`;
    const daSlug =
      partner.localizations?.[0]?.slug ??
      daPartnerSlugByDocId.get(partner.documentId) ??
      daPartnerSlugByName.get(partner.name);
    entries.push({
      loc: abs(enPath),
      alternates: daSlug
        ? altPair(abs(`/partnere/${daSlug}`), abs(enPath))
        : undefined,
    });
  }

  // ABTV videos — `documentId`-keyed watch page, not localized (see
  // AGENTS.md), so the same ID addresses both locales. Only public
  // (requiredTier: free) videos: a gated video's real content isn't reachable
  // by an anonymous visitor (see VideoCard.astro), so it's left out of the
  // sitemap the same way it's already excluded from the browse page's own
  // ItemList/VideoObject structured data — advertising its URL to crawlers
  // would serve no one. uploadDate (when set) feeds lastmod.
  const abtvVideos = await fetchAbtvVideos();
  for (const video of abtvVideos) {
    if (video.requiredTier !== 'free') continue;
    const daPath = `/abtv/${video.documentId}`;
    const enPath = `/en/abtv/${video.documentId}`;
    const alternates = altPair(abs(daPath), abs(enPath));
    entries.push({ loc: abs(daPath), lastmod: video.uploadDate, alternates });
    entries.push({ loc: abs(enPath), lastmod: video.uploadDate, alternates });
  }

  return entries;
}

export function buildSitemapXml(entries: SitemapEntry[]): string {
  const urlEls = entries
    .map((entry) => {
      const alternates = (entry.alternates ?? [])
        .map(
          (a) =>
            `<xhtml:link rel="alternate" hreflang="${escapeHtml(a.hreflang)}" href="${escapeHtml(a.href)}" />`
        )
        .join('');
      const lastmod = entry.lastmod
        ? `<lastmod>${entry.lastmod.slice(0, 10)}</lastmod>`
        : '';
      return `<url><loc>${escapeHtml(entry.loc)}</loc>${lastmod}${alternates}</url>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urlEls}</urlset>`;
}
