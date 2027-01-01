/**
 * Lets Vercel's CDN cache a Strapi-backed SSR response and serve repeat
 * requests for the same URL straight from the edge — without re-invoking the
 * function, and therefore without a live Strapi round trip — for up to
 * `maxAge` seconds, falling back to a stale copy for up to
 * `staleWhileRevalidate` more while a background request refreshes it.
 *
 * `max-age=0` keeps browsers from holding their own copy that can't be
 * invalidated by a Strapi publish; only the CDN layer (`s-maxage`) does.
 *
 * Safe to serve a cache hit to any visitor regardless of locale: the locale
 * middleware no longer branches response content on Accept-Language or a
 * stored cookie (see the LOC-1/LOC-2 audit issues) — every URL always
 * renders its own canonical locale, so there's no personalization for a
 * cached response to get wrong.
 */
export function setCdnCacheHeaders(
  headers: Headers,
  {
    maxAge = 60,
    staleWhileRevalidate = 300,
  }: { maxAge?: number; staleWhileRevalidate?: number } = {}
): void {
  headers.set(
    'Cache-Control',
    `public, max-age=0, s-maxage=${maxAge}, stale-while-revalidate=${staleWhileRevalidate}`
  );
}
