import type { APIContext, MiddlewareNext } from 'astro';
import { defineMiddleware } from 'astro:middleware';

import { isSearchIndexingBlocked } from '@/lib/config/seo';
import {
  REFRESH_COOKIE_MAX_AGE,
  SESSION_COOKIE_MAX_AGE,
  descope,
  sessionCookieOptions,
} from '@/lib/descope-server';
import {
  LOCALE_COOKIE,
  type Locale,
  LOCALE_COOKIE_MAX_AGE as ONE_YEAR_SECONDS,
  isSameSiteNavigation,
  prefersDanish,
  switchLocalePath,
} from '@/lib/i18n';
import {
  htmlPageToMarkdown,
  prefersMarkdown,
} from '@/lib/markdown-negotiation';
import { PREVIEW_COOKIE, runWithPreview } from '@/lib/preview-context';

// Crawlers must always see the canonical content at the URL they request, never
// bounced based on Accept-Language — otherwise indexing ends up reflecting the
// bot's language instead of the page's.
const BOT_USER_AGENT_PATTERN =
  /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegrambot|discordbot|slackbot|pinterestbot|ia_archiver|bingpreview/i;

// Machine-readable endpoints (RSS, sitemap, robots, the PostHog ingest proxy) — these have
// no locale cookie/redirect semantics of their own, but a browser opening one directly
// still sends `Accept: text/html`, so they'd otherwise be caught by the
// text/html check below and get 302'd to a locale-switched URL (e.g. bare
// /feed → /en/feed) that has nothing to do with the visitor's actual intent.
const NON_LOCALE_ROUTE_PATTERN =
  /^\/(feed|en\/feed|rss\/[^/]+|sitemap\.xml|robots\.txt|(en\/)?wp-json\/.*|ingest\/.*)$/;

// Article detail pages have independent, per-locale slugs (DA/EN articles are
// mostly unrelated Strapi entries — see src/pages/nyheder/[slug].astro), so
// the generic path-prefix swap below (/nyheder/<slug> -> /en/news/<slug>)
// guesses a slug that usually doesn't exist on the other locale and 404s.
// These pages resolve the real translation slug themselves and redirect via
// resolveArticleLocaleRedirect() instead — skip them here.
const ARTICLE_DETAIL_PATTERN = /^\/(en\/news|nyheder)\/[^/]+\/?$/;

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

  // First-visit language auto-detection. Scoped to actual page navigations — real
  // browsers send `Accept: text/html…`, which feeds/sitemap/API routes don't — and
  // skipped for crawlers (see BOT_USER_AGENT_PATTERN above) and prerendered routes
  // (request headers aren't meaningful at build time, and static pages can't redirect).
  const isPageRequest =
    !context.isPrerendered &&
    !context.url.pathname.startsWith('/api/') &&
    !NON_LOCALE_ROUTE_PATTERN.test(context.url.pathname) &&
    (context.request.headers.get('accept') ?? '').includes('text/html');
  const isBot =
    isPageRequest &&
    BOT_USER_AGENT_PATTERN.test(
      context.request.headers.get('user-agent') ?? ''
    );

  const isArticleDetail = ARTICLE_DETAIL_PATTERN.test(context.url.pathname);

  if (isPageRequest && !isBot) {
    const cookieLocale = context.cookies.get(LOCALE_COOKIE)?.value;

    if (!cookieLocale) {
      // First visit ever, no stored preference — auto-detect from Accept-Language.
      if (locale === 'da' && !isArticleDetail) {
        const acceptLanguage =
          context.request.headers.get('accept-language') ?? '';
        if (!prefersDanish(acceptLanguage)) {
          context.cookies.set(LOCALE_COOKIE, 'en', {
            path: '/',
            maxAge: ONE_YEAR_SECONDS,
          });
          const targetPath = switchLocalePath(context.url.pathname, 'en');
          return context.redirect(`${targetPath}${context.url.search}`, 302);
        }
      }
    } else if (
      cookieLocale !== locale &&
      !isArticleDetail &&
      !isSameSiteNavigation(context)
    ) {
      // Returning visitor landing fresh (bookmark, typed URL, external link) on
      // a page whose implied locale doesn't match their stored preference —
      // honor the stored preference instead of silently reverting it. Danish
      // has no URL prefix, so every unprefixed page looks identical to a bare
      // first-visit; without this, re-visiting the bare domain after choosing
      // English would fall through to the sync below and silently overwrite
      // the cookie back to 'da'. In-site navigations (LangSwitch, internal
      // links) are excluded so an explicit manual switch always wins.
      const targetPath = switchLocalePath(
        context.url.pathname,
        cookieLocale as Locale
      );
      return context.redirect(`${targetPath}${context.url.search}`, 302);
    }

    // Keeps the cookie in sync with whatever locale is actually being served — this
    // is what makes a manual switch via LangSwitch stick, overriding whatever the
    // stored preference previously was. Skipped when it already matches: writing
    // Set-Cookie on every request defeats CDN caching of the s-maxage headers pages
    // set below, even on requests where the cookie wouldn't actually change.
    if (cookieLocale !== locale) {
      context.cookies.set(LOCALE_COOKIE, locale, {
        path: '/',
        maxAge: ONE_YEAR_SECONDS,
      });
    }
  }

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
    // GATED_PATHS, which require one to render at all.
    if (isGated) return redirectToLogin();
  } else {
    try {
      // The session JWT is short-lived by design — validateAndRefreshSession
      // transparently mints a new one from the refresh token once it expires,
      // instead of forcing a fresh login on every visit past that window. Run
      // on every page (not just GATED_PATHS) so the nav's account dropdown,
      // tier badge, and <MemberGate> content checks work site-wide, not just
      // on the pages that require a session to render at all.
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
    } catch {
      // Invalid or expired session with no usable refresh token. On a gated
      // path this must force re-authentication; elsewhere, fall through as
      // an anonymous visitor rather than bouncing every page on a stale cookie.
      if (isGated) return redirectToLogin();
      context.cookies.delete('DS', { path: '/' });
      context.cookies.delete('DSR', { path: '/' });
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
