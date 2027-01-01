import type { APIContext, MiddlewareNext } from 'astro';
import { defineMiddleware } from 'astro:middleware';

import { isSearchIndexingBlocked } from '@/lib/config/seo';
import {
  REFRESH_COOKIE_MAX_AGE,
  SESSION_COOKIE_MAX_AGE,
  UI_TIER_COOKIE,
  descope,
  sessionCookieOptions,
  uiTierCookieOptions,
} from '@/lib/descope-server';
import {
  htmlPageToMarkdown,
  prefersMarkdown,
} from '@/lib/markdown-negotiation';
import { normalizeTier } from '@/lib/membership';
import { PREVIEW_COOKIE, runWithPreview } from '@/lib/preview-context';

export const onRequest = defineMiddleware(async (context, next) => {
  // Prerendered pages have no live request/cookies to check — and touching
  // context.cookies here would itself access Astro.request.headers, which Astro
  // warns about on prerendered routes.
  const isPreview =
    !context.isPrerendered &&
    context.cookies.get(PREVIEW_COOKIE)?.value === '1';

  return runWithPreview(isPreview, () => handleRequest(context, next));
});

async function handleRequest(context: APIContext, next: MiddlewareNext) {
  // Locale resolution — stored in locals for use in layouts
  const locale = context.url.pathname.startsWith('/en') ? 'en' : 'da';
  context.locals.locale = locale;

  // Every URL serves its own canonical locale's content, always — no redirect
  // and no cookie-based override, based on Accept-Language or otherwise (see
  // LocaleSuggestionBanner.astro for the dismissible, click-to-switch
  // alternative). That gives up routing a visitor to their preferred
  // language on their very first hit, in exchange for correctness that holds
  // regardless of cookies, headers, or CDN cache state: Googlebot (or anyone
  // else) always sees the canonical Danish content at a Danish URL, a cached
  // response is safe to serve to any visitor, and the locale only changes
  // when someone actually clicks a language link.

  // Descope session validation for auth-gated routes
  const GATED_PATHS = [
    '/konto/profil',
    '/en/account/profile',
    '/myab/billetter',
    '/en/myab/tickets',
    '/myab/ordrer',
    '/en/myab/orders',
  ];
  const isGated = GATED_PATHS.some(
    (p) =>
      context.url.pathname === p || context.url.pathname.startsWith(`${p}/`)
  );

  const loginUrl = locale === 'en' ? '/en/account' : '/konto';
  // Clear the DS/DSR cookies whenever we bounce back to login — the login page only
  // checks cookie *presence* to decide whether to skip straight to the profile page, so
  // stale or invalid cookies left in place here would otherwise create a redirect loop
  // between the two.
  const redirectToLogin = () => {
    context.cookies.delete('DS', { path: '/' });
    context.cookies.delete('DSR', { path: '/' });
    context.cookies.delete(UI_TIER_COOKIE, { path: '/' });
    return context.redirect(
      `${loginUrl}?redirect=${encodeURIComponent(context.url.pathname)}`
    );
  };

  const sessionToken =
    context.cookies.get('DS')?.value ??
    context.request.headers.get('authorization')?.replace('Bearer ', '');
  const refreshToken = context.cookies.get('DSR')?.value;

  if (!sessionToken || !descope) {
    // No session at all is the normal anonymous-visitor case everywhere except
    // GATED_PATHS, which require one to render at all. A stray UI_TIER_COOKIE
    // here (e.g. DS was cleared some other way) would otherwise keep showing
    // a logged-in nav with no real session behind it.
    if (isGated) return redirectToLogin();
    if (context.cookies.has(UI_TIER_COOKIE)) {
      context.cookies.delete(UI_TIER_COOKIE, { path: '/' });
    }
  } else {
    try {
      // The session JWT is short-lived by design — validateAndRefreshSession
      // transparently mints a new one from the refresh token once it expires,
      // instead of forcing a fresh login on every visit past that window. Run
      // on every page (not just GATED_PATHS) so <MemberGate> content checks
      // work site-wide, not just on the pages that require a session to
      // render at all. The nav's account dropdown/tier badge used to read
      // this too, but no longer do — see UI_TIER_COOKIE's doc comment.
      const authInfo = await descope.validateAndRefreshSession(
        sessionToken,
        refreshToken
      );
      const claims = authInfo.token;
      context.locals.user = {
        userId: String(claims.sub ?? ''),
        name: typeof claims.name === 'string' ? claims.name : undefined,
        email: typeof claims.email === 'string' ? claims.email : undefined,
        picture:
          typeof claims.picture === 'string' ? claims.picture : undefined,
        // Mirrored from EventBilletten via the webhook — see src/lib/membership.ts
        // for how an unset/unrecognized value here falls back to 'free'.
        currentTier:
          typeof claims.currentTier === 'string'
            ? claims.currentTier
            : undefined,
        eventbillettenUuid:
          typeof claims.eventbillettenUuid === 'string'
            ? claims.eventbillettenUuid
            : undefined,
      };

      if (authInfo.jwt !== sessionToken) {
        context.cookies.set(
          'DS',
          authInfo.jwt,
          sessionCookieOptions(SESSION_COOKIE_MAX_AGE)
        );
      }
      if (authInfo.refreshJwt && authInfo.refreshJwt !== refreshToken) {
        context.cookies.set(
          'DSR',
          authInfo.refreshJwt,
          sessionCookieOptions(REFRESH_COOKIE_MAX_AGE)
        );
      }
      // Only on an actual JWT rotation (already-guarded, infrequent) or a
      // gated page (never CDN-cached anyway) — not on every authenticated
      // request, which would add a Set-Cookie to cacheable pages and defeat
      // their CDN caching.
      if (authInfo.jwt !== sessionToken || isGated) {
        context.cookies.set(
          UI_TIER_COOKIE,
          normalizeTier(context.locals.user.currentTier),
          uiTierCookieOptions(SESSION_COOKIE_MAX_AGE)
        );
      }
    } catch {
      // Invalid or expired session with no usable refresh token. On a gated
      // path this must force re-authentication; elsewhere, fall through as
      // an anonymous visitor rather than bouncing every page on a stale cookie.
      if (isGated) return redirectToLogin();
      context.cookies.delete('DS', { path: '/' });
      context.cookies.delete('DSR', { path: '/' });
      context.cookies.delete(UI_TIER_COOKIE, { path: '/' });
    }
  }

  let response = await next();

  const isHtmlResponse = (
    response.headers.get('content-type') ?? ''
  ).startsWith('text/html');

  if (isHtmlResponse) {
    // Tells caches/CDNs this response varies by Accept, whether or not this
    // particular request asked for markdown — otherwise a markdown variant
    // (or the HTML one) could get served from cache to a client asking for
    // the other. https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/
    const existingVary = response.headers.get('vary');
    const varyValues = new Set(
      (existingVary ?? '')
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
    );
    varyValues.add('Accept');
    varyValues.add('Accept-Encoding');
    response = new Response(response.body, response);
    response.headers.set('Vary', [...varyValues].join(', '));

    // Prerendered routes are served as static files directly from Vercel's
    // CDN in production — this middleware (and the live request it needs to
    // read Accept from) never runs for them at all, so markdown negotiation
    // is only possible for SSR (prerender = false) routes. As of the agent
    // data-feed work, every page in src/pages is SSR for exactly this reason
    // (see git history for the PR that flipped the remaining static pages) —
    // if a new page is added with `prerender = true`, it silently loses
    // markdown negotiation.
    if (
      !context.isPrerendered &&
      prefersMarkdown(context.request.headers.get('accept'))
    ) {
      const html = await response.clone().text();
      const markdown = htmlPageToMarkdown(html);
      const markdownResponse = new Response(markdown, response);
      markdownResponse.headers.set(
        'Content-Type',
        'text/markdown; charset=utf-8'
      );
      markdownResponse.headers.set(
        'x-markdown-tokens',
        String(Math.ceil(markdown.length / 4))
      );
      response = markdownResponse;
    }
  }

  if (isSearchIndexingBlocked()) {
    const blocked = new Response(response.body, response);
    blocked.headers.set(
      'X-Robots-Tag',
      'noindex, nofollow, noarchive, nosnippet'
    );
    return blocked;
  }

  return response;
}
