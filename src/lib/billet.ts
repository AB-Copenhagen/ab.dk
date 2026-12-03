import {
  CacheManager,
  MemoryCacheDriver,
} from '@datum-cloud/strapi-revalidate';

import { VercelRuntimeCacheDriver } from '@/lib/vercel-cache-driver';

// billet.ab.dk's ticket listing changes slowly (a new event appears days before
// it's on sale), so a short TTL here trades a few minutes of staleness for
// avoiding a scrape-and-parse of their homepage on every match-related SSR
// request (homepage, kampe/matches listings, every match detail page).
const cache = new CacheManager({
  primary: new VercelRuntimeCacheDriver({ namespace: 'billet' }),
  fallback: new MemoryCacheDriver(),
  defaultTtl: 60 * 10,
});
const CACHE_KEY = 'billet-ticket-map';

function slugToOpponentKey(slug: string): string {
  return slug
    .replace(/^ab-(?:mod|vs)-/i, '')
    .replace(/-[a-z0-9]{6}$/i, '')
    .replace(/-/g, ' ')
    .toLowerCase();
}

function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9æøå]/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 3);
}

function opponentsMatch(billetKey: string, siName: string): boolean {
  const bt = tokenize(billetKey);
  const st = tokenize(siName);
  if (bt.length === 0 || st.length === 0) return false;
  return bt.some((b) =>
    st.some(
      (s) =>
        b === s ||
        (b.length >= 4 && s.includes(b)) ||
        (s.length >= 4 && b.includes(s))
    )
  );
}

async function scrapeBilletTicketMap(): Promise<Array<[string, string]>> {
  const res = await fetch('https://billet.ab.dk/', {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AB-Site/1.0)' },
    signal: AbortSignal.timeout(4000),
  });
  const html = await res.text();
  const map = new Map<string, string>();
  const re = /href="(\/event\/(ab-(?:mod|vs)-[^"]+))"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const path = m[1]!;
    const slug = m[2]!;
    const key = slugToOpponentKey(slug);
    if (key && !map.has(key)) map.set(key, `https://billet.ab.dk${path}`);
  }
  return Array.from(map.entries());
}

export async function fetchBilletTicketMap(): Promise<Map<string, string>> {
  // Must resolve to `null` (never throw) on failure — `CacheManager.getWithFallback`
  // only falls back to the last-known-good cached copy when the fetcher returns
  // `null`; a thrown error would otherwise skip the fallback and bubble up as an
  // empty result straight to the page.
  const fetcher = async () => {
    try {
      return await scrapeBilletTicketMap();
    } catch {
      // billet.ab.dk unavailable — fallback to generic URL
      return null;
    }
  };
  const entries = await cache.getWithFallback<Array<[string, string]>>(
    CACHE_KEY,
    fetcher,
    { ttl: 60 * 10 }
  );
  return new Map(entries ?? []);
}

export function findTicketUrl(
  billetMap: Map<string, string>,
  opponentName: string
): string | null {
  for (const [key, url] of billetMap) {
    if (opponentsMatch(key, opponentName)) return url;
  }
  return null;
}
