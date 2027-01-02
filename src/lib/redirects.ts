/**
 * Legacy WordPress -> new-site redirects (see redirect-plan.md for the full audit).
 *
 * PERMANENT 308s — the mappings below were validated post-launch (every
 * destination confirmed to resolve to a real page) and are now stable, so this
 * passes on SEO equity to the new URLs. 308 (not 301) preserves the request
 * method, which matters for the WooCommerce-era POST destinations like
 * `/kasse` and `/cart` -> `https://shop.ab.dk`.
 *
 * The old bare-post-slug wildcard (`/:slug` -> `/nyheder/:slug`) from the plan is
 * deliberately NOT here: it's the same route shape as [slug].astro itself (both
 * single dynamic segments), so Astro can't prioritize one over the other — that
 * fallback is instead handled inside [slug].astro/en/[slug].astro when no CMS
 * page matches.
 *
 * Two entries stay TEMPORARY (302) instead: the "⚠" page-vs-post cases from
 * redirect-plan.md, where it's unconfirmed a matching Strapi article exists at
 * all. They land on the generic listing page either way, so nothing 404s, but
 * a 302 avoids telling search engines this mapping is final until that's checked.
 */

const PERMANENT_STATUS = 308;
const TEMPORARY_STATUS = 302;

const to = (destination: string) => ({ status: PERMANENT_STATUS, destination });
const toTemp = (destination: string) => ({
  status: TEMPORARY_STATUS,
  destination,
});

export const legacyRedirects = {
  // ── Danish ──────────────────────────────────────────────────────────────
  '/historie': to('/om/historik'),
  '/gladsaxe-stadion': to('/om/stadion'),
  // '/kontakt' needs no entry — the WP source path and the new site's path
  // are now identical.
  '/sponsorer': to('/partnere'),
  '/bliv-sponsor': to('/partnere'),
  // Old WP individual sponsor detail pages (singular, distinct from the
  // /sponsorer listing above) — partnere/[slug].astro already 302s an
  // unmatched slug back to /partnere itself, so a churned/renamed sponsor
  // falls back gracefully same as a still-current one lands on its real page.
  '/sponsor/[slug]': to('/partnere/[slug]'),
  // /hold was the page's own URL until it was renamed to /truppen (the more
  // accurate Danish term for "squad") — this isn't a legacy WP redirect like
  // its neighbors, but the same permanent-308 mechanism applies cleanly.
  '/hold': to('/truppen'),
  '/kampprogram': to('/kampe'),
  '/resultater': to('/kampe'),
  '/stillingen': to('/kampe'),
  '/persondatapolitik': to('/privatlivspolitik'),
  '/refund_returns': to('/returpolitik'),
  '/selskabslokaler': to('/hospitality'),
  '/fanzone': to('/kampdag'),
  '/kalender': to('/events'),
  '/forespoergsel-om-begivenhed': to('/hospitality'),
  '/spillernyheder': to('/nyheder'),
  '/kamprapporter': to('/nyheder'),
  '/myab/live-stream': to('/myab'),
  '/myab/info': to('/myab'),
  '/myab/register': to('/myab'),
  '/myab/profile': to('/konto/profil'),
  // Danish MyAB subpages never got redirects when the EN ones did (see the
  // English section below) — same old WP/MyAB auth+content subpages,
  // superseded by Descope + this page.
  '/myab/game-highlights': to('/myab'),
  '/myab/memberships': to('/myab'),
  '/myab/benefits': to('/myab'),
  '/myab/password': to('/myab'),
  '/myab/login': to('/myab'),
  '/myab/eksklusivt-indhold': to('/myab'),
  '/myab/tickets': to('/myab'),
  '/myab/competitions': to('/myab'),
  '/watch': to('/abtv'),
  '/sizzle': to('/abtv'),
  '/kontrolrapport': to('/om/stadion'),
  '/kasse': to('https://shop.ab.dk'),
  '/cart': to('https://shop.ab.dk'),
  '/current-jobs': to('/'),
  '/referral': to('/'),
  '/newsletter': to('/'),
  '/thank-you': to('/'),
  '/delete-profile': to('/slet-profil'),
  '/ab-squad-stories-frederik-lindgaard': to('/abtv'),
  '/imponerende-generalproeve-broendby-if-besejret-med-3-1': toTemp('/nyheder'),
  '/elementor-334': to('/'),
  '/category/[...path]': to('/nyheder'),
  '/author/[...path]': to('/nyheder'),
  '/tag/[...path]': toTemp('/nyheder'),
  '/spiller': toTemp('/truppen'),
  // Nested legacy WP paths (old taxonomy/category hierarchy).
  //
  // IMPORTANT: a wildcard (`[...path]`) source must NEVER redirect to a
  // destination that shares its own prefix — `/nyheder/[...path] -> /nyheder`
  // caused a production outage (infinite self-redirect: Vercel's wildcard
  // matching apparently also matches zero extra segments, so a bare request
  // to /nyheder matched its own rule and redirected to itself, forever). Same
  // bug hit /en/news/[...path] -> /en/news. Both are gone for good — there is
  // no safe way to redirect a prefix's *own* nested sub-paths back to itself
  // this way. The old /nyheder/mit-ab-historierne/* posts are accepted as
  // 404s rather than risk this a third time.
  //
  // A wildcard source can also break the build if pointed at a statically
  // prerendered destination (om/stadion, om/ledelse, faellesskab, and
  // partnere all are) — confirmed via an actual `npm run build` failure:
  // "getStaticPaths() function is required for dynamic routes", thrown
  // against the *destination* page. Exact-match sources (no wildcard) don't
  // have this problem — /gladsaxe-stadion and /kontrolrapport below already
  // redirect to the static /om/stadion just fine.
  '/kategori/[...path]': toTemp('/nyheder'), // Danish WP category-base variant of /category
  '/produkt-kategori/[...path]': toTemp('/products'),
  // Old WooCommerce shop pages (individual products, size/colour attribute
  // archives) — by far the largest single bucket in the Search Console 404
  // export. No 1:1 mapping to the current `products` Strapi collection (or
  // to Shopify handles on shop.ab.dk), so these land on the listing instead.
  '/produkt/[...path]': toTemp('/products'),
  '/product/[...path]': toTemp('/products'),
  '/stoerrelse/[...path]': toTemp('/products'),
  '/color/[...path]': toTemp('/products'),
  '/2-division/organisation': toTemp('/om/ledelse'), // exact match, static destination is fine here
  '/fanzone/[...path]': toTemp('/kampdag'),
  '/match/[...path]': toTemp('/kampe'), // old WP team-name-slug match pages, no ID mapping possible
  '/ab-tv': toTemp('/abtv'),
  // These would ideally land on /faellesskab and /om/ledelse respectively,
  // but both are statically prerendered — see the note above. Homepage is a
  // safe, non-misleading fallback instead.
  //
  // (No equivalent entry for old /partnere/* sub-paths — unlike faellesskab
  // and om/ledelse, /partnere has its own `[slug].astro` dynamic route, which
  // already 302s an unknown slug back to /partnere. A wildcard redirect here
  // would hit the exact same self-redirect bug as /nyheder above: `[...path]`
  // also matches zero extra segments, so it swallowed bare /partnere itself
  // and sent it to the homepage instead of rendering the partners page.)
  //
  // SEO-5: exact-match redirects for partner slugs unified to a name-based
  // canonical form (previously auto-generated placeholders like `partner-3`,
  // or mismatched between da/en for the same partner — see AGENTS.md's
  // Partner section). These are exact entries, not wildcards, so the
  // self-redirect bug above doesn't apply.
  '/partnere/partner': to('/partnere/capio-privathospital'),
  '/partnere/partner-1': to('/partnere/bryggeriet-kolster'),
  '/partnere/partner-2': to('/partnere/the-carbon-lab'),
  '/partnere/partner-3': to('/partnere/purple-social'),
  '/partnere/partner-4': to('/partnere/ejendomsmaeglerfirmaet-john-frandsen'),
  '/partnere/partner-5': to('/partnere/bagsvaerd-lakdrids'),
  '/partnere/2talRevision': to('/partnere/2tal-revision'),
  '/partnere/partner-6': to('/partnere/echo-you'),
  '/klubfaellesskabet/[...path]': toTemp('/'),
  '/nordicbet-liga/organisation/[...path]': toTemp('/'),
  // "Klubben" (the club) WP section — no clear 1:1 new-site destination for
  // its FAQ/admin/wall-of-fame sub-pages either, same homepage fallback.
  '/klubben/[...path]': toTemp('/'),

  // ── English ─────────────────────────────────────────────────────────────
  // English pages briefly mirrored the Danish path segments (/en/hold,
  // /en/kamp/[id], /en/spiller/[slug], etc.) before the 2026-07-05
  // "SEO-optimised English slugs" rename gave every EN page its own English
  // slug. Google had already indexed the pre-rename URLs, so these need
  // redirects same as any other renamed page — the dynamic ones forward
  // their captured segment to preserve the id/slug (a real match/player,
  // unlike the WP-era `/match/[...path]` and `/spiller` entries below, which
  // have no 1:1 mapping to fall back on).
  '/en/hold': to('/en/squad'),
  '/en/kampe': to('/en/matches'),
  '/en/nyheder': to('/en/news'),
  '/en/kamp/[slug]': to('/en/match/[slug]'),
  '/en/spiller/[slug]': to('/en/player/[slug]'),
  '/en/stab/[slug]': to('/en/staff/[slug]'),
  '/en/om/historik': to('/en/about/history'),
  '/en/om/stadion': to('/en/about/stadium'),
  '/en/konto': to('/en/account'),
  '/en/konto/profil': to('/en/account/profile'),
  '/en/history': to('/en/about/history'),
  '/en/gladsaxe-stadium': to('/en/about/stadium'),
  '/en/contact-us': to('/en/contact'),
  '/en/sponsors': to('/en/partners'),
  '/en/become-a-sponsor': to('/en/partners'),
  '/en/sponsor/[slug]': to('/en/partners/[slug]'),
  '/en/the-troops': to('/en/squad'),
  '/en/whats-new': to('/en/news'),
  '/en/match-day': to('/en/matchday'),
  '/en/match-program': to('/en/matches'),
  '/en/the-results': to('/en/matches'),
  '/en/2nd-division-standings': to('/en/matches'),
  '/en/fan-zone': to('/en/matchday'),
  '/en/calendar': to('/en/events'),
  '/en/book-events': to('/en/hospitality'),
  '/en/event-inquiry': to('/en/hospitality'),
  '/en/player-news': to('/en/news'),
  '/en/match-reports': to('/en/news'),
  '/en/myab/login': to('/en/myab'),
  '/en/myab/register': to('/en/myab'),
  '/en/myab/info': to('/en/myab'),
  '/en/myab/competitions': to('/en/myab'),
  '/en/myab/exclusive-content': to('/en/myab'),
  '/en/myab/game-highlights': to('/en/myab'),
  '/en/myab/password-reset': to('/en/myab'),
  '/en/myab/member-live-stream': to('/en/myab'),
  '/en/myab/benefits': to('/en/myab'),
  '/en/myab/profile': to('/en/account/profile'),
  '/en/my-account': to('/en/account/profile'),
  '/en/auth-login': to('/en/account'),
  '/en/auth-success': to('/en/account'),
  '/en/oauth-login': to('/en/account'),
  '/en/fan-party-stream': to('/en/abtv'),
  '/en/ab-sizzle': to('/en/abtv'),
  '/en/control-report': to('/en/about/stadium'),
  '/en/shop': to('https://shop.ab.dk'),
  '/en/current-jobs': to('/en'),
  '/en/referral': to('/en'),
  '/en/ab-newsletter': to('/en'),
  '/en/ab-squad-stories-frederik-lindgaard': to('/en/abtv'),
  '/en/impressive-dress-rehearsal-broendby-if-beaten-3-1': toTemp('/en/news'),
  '/en/welcome-to-ab-gladsaxe': to('/en'),
  '/en/category/[...path]': to('/en/news'),
  '/en/author/[...path]': to('/en/news'),
  '/en/whats-new/[...page]': to('/en/news'),
  '/en/tag/[...path]': toTemp('/en/news'),
  // Old WooCommerce shop pages — see the Danish section's note above; same
  // treatment. Both the singular-product and size-attribute WP paths used
  // the Danish words ("produkt", "stoerrelse") even under /en/, while the
  // colour attribute used the English word without the /en/ prefix — no
  // typo, that's genuinely how the old site's URLs were structured.
  '/en/produkt/[...path]': toTemp('/en/products'),
  '/en/stoerrelse/[...path]': toTemp('/en/products'),
  '/en/farve/[...path]': toTemp('/en/products'),
  '/en/product-category/[...path]': toTemp('/en/products'),
  // No wildcard entry for old /en/partners/* sub-paths — see the Danish
  // section's note: /en/partners has its own `[slug].astro` dynamic route,
  // and a wildcard redirect here would swallow bare /en/partners itself via
  // the same self-redirect bug documented above for /nyheder.
  //
  // SEO-5: same partner-slug unification as the Danish section above.
  '/en/partners/partner': to('/en/partners/nordsjaelland-sportsfysioterapi'),
  '/en/partners/partner-1': to('/en/partners/signatur-kitchen'),
  '/en/partners/partner-2': to('/en/partners/soundboks'),
  '/en/partners/partner-3': to('/en/partners/frisor-c'),
  '/en/partners/kolster-brewery': to('/en/partners/bryggeriet-kolster'),
  '/en/history-of-our-products': toTemp('/en/products'),
};

/**
 * Not legacy-WordPress — the on-site `/products` catalog (`products.astro`,
 * now deleted) depended on a Strapi `products` collection that was never
 * populated, so it always rendered "No products" while still being listed
 * in the sitemap with a description promising a new collection (see the
 * BUG-5 audit issue). Sends shoppers straight to the real storefront instead
 * of fixing a feed with no real content behind it.
 */
export const brokenPageRedirects = {
  '/products': to('https://shop.ab.dk'),
  '/en/products': to('https://shop.ab.dk'),
};
