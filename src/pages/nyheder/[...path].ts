import type { APIRoute } from 'astro';

import { fetchCollectionType } from '@/lib/strapi/client';
import { isPlausibleContentSlug } from '@/lib/utils';

export const prerender = false;

// Old WordPress permalinks nested posts under a category segment
// (/nyheder/{category}/{postname}/) before the new site flattened article
// URLs to /nyheder/{slug}. Those category-prefixed URLs are still indexed by
// search engines and occasionally bookmarked, so this recovers them by
// looking up the final segment as a real article slug.
//
// Deliberately a real Astro route, not an entry in src/lib/redirects.ts's
// static redirects map — a `/nyheder/[...path]` entry there caused a
// production outage before (Vercel's redirect matcher also matched zero
// extra segments, turning the rule into an infinite /nyheder -> /nyheder
// self-redirect; see the comment above `legacyRedirects` in redirects.ts).
// Astro's file-based router doesn't share that failure mode: the sibling
// nyheder.astro (0 segments) and nyheder/[slug].astro (1 segment) are both
// more specific routes Astro matches first, so this route only ever
// receives requests with 2+ path segments.
export const GET: APIRoute = async (context) => {
  const segments = (context.params.path ?? '').split('/').filter(Boolean);
  const candidateSlug = segments.at(-1);

  // Belt-and-braces against the exact self-redirect this route exists to
  // avoid: `astro dev`'s Vite-based router doesn't always honor the same
  // route-priority ordering as the production build's manifest (confirmed by
  // inspecting dist/server/entry.mjs's routes array, where [slug].astro
  // correctly precedes this route) — under `astro dev` a single-segment
  // request can land here instead of /nyheder/[slug].astro, and a real
  // article slug would then 301 a URL back to itself, forever. Production is
  // unaffected, but this guard makes correctness explicit rather than
  // implicit in route-manifest ordering the dev server doesn't reliably match.
  if (segments.length < 2) return context.rewrite('/404');

  if (isPlausibleContentSlug(candidateSlug)) {
    const [article] = await fetchCollectionType<{ slug: string }[]>(
      'articles',
      {
        locale: 'da',
        filters: { slug: { $eq: candidateSlug } },
        fields: ['slug'],
      }
    ).catch(() => [] as { slug: string }[]);
    if (article) return context.redirect(`/nyheder/${candidateSlug}`, 301);
  }

  return context.rewrite('/404');
};
