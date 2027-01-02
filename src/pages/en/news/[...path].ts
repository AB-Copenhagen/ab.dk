import type { APIRoute } from 'astro';

import { fetchCollectionType } from '@/lib/strapi/client';
import { isPlausibleContentSlug } from '@/lib/utils';

export const prerender = false;

// English mirror of src/pages/nyheder/[...path].ts — see that file for why
// this is a real Astro route rather than a redirects.ts wildcard entry
// (prior production outage from a self-redirecting /en/news/[...path] rule).
export const GET: APIRoute = async (context) => {
  const segments = (context.params.path ?? '').split('/').filter(Boolean);
  const candidateSlug = segments.at(-1);

  // See src/pages/nyheder/[...path].ts for why this guard exists: `astro
  // dev`'s router can dispatch a single-segment request here instead of to
  // [slug].astro (production's build manifest has the correct priority), and
  // without this guard a real slug would 301 a URL back to itself forever.
  if (segments.length < 2) return context.rewrite('/en/404');

  if (isPlausibleContentSlug(candidateSlug)) {
    const [article] = await fetchCollectionType<{ slug: string }[]>(
      'articles',
      {
        locale: 'en',
        filters: { slug: { $eq: candidateSlug } },
        fields: ['slug'],
      }
    ).catch(() => [] as { slug: string }[]);
    if (article) return context.redirect(`/en/news/${candidateSlug}`, 301);
  }

  return context.rewrite('/en/404');
};
