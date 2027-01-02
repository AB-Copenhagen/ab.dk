#!/usr/bin/env node
/**
 * One-off backfill: re-derive `description` for every article whose
 * current value was produced by the pre-fix `htmlToPlain()` in
 * migrate-wp.mjs (BUG-9) — adjacent WP paragraphs run together with no
 * space ("kl. 19.00.Efter at have...") and a hard mid-word/mid-sentence
 * truncation. migrate-wp.mjs itself was already fixed for any future
 * migration run; this repairs the ~182 rows it already wrote before that
 * fix, by re-fetching each article's original WordPress source and
 * re-deriving `description` with the corrected logic.
 *
 * Safety: a row is only overwritten when re-running the OLD (buggy) logic
 * against the freshly-fetched WP source reproduces exactly what's
 * currently stored in Strapi — i.e. we can positively confirm this row is
 * still the untouched migration artifact, not something an editor has
 * since hand-edited (AGENTS.md doesn't document editors doing this for
 * articles, but there's no reason to risk it). Anything else is left
 * alone and logged for manual review.
 *
 * Usage:
 *   STRAPI_TOKEN=<token> node strapi/scripts/backfill-article-descriptions.mjs
 *
 * Options (env vars):
 *   STRAPI_URL    default http://127.0.0.1:1337
 *   WP_URL        default https://ab.dk
 *   LOCALE        da|en (default: both, run sequentially)
 *   DRY_RUN=1     print what would change without writing to Strapi
 */

const STRAPI = process.env.STRAPI_URL ?? 'http://127.0.0.1:1337';
const WP_BASE = process.env.WP_URL ?? 'https://ab.dk';
const TOKEN = process.env.STRAPI_TOKEN;
const DRY_RUN = process.env.DRY_RUN === '1';
const LOCALES = process.env.LOCALE ? [process.env.LOCALE] : ['da', 'en'];
const MAX_LEN = 300; // matches migrate-wp.mjs's htmlToPlain() default

if (!TOKEN && !DRY_RUN) {
  console.error(
    'Set STRAPI_TOKEN. Get it: Strapi admin → Settings → API Tokens → Create (Full Access)'
  );
  process.exit(1);
}

const authHeader = { Authorization: `Bearer ${TOKEN}` };

async function withRetry(fn, label, attempts = 5, baseDelayMs = 4000) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const delay = baseDelayMs * (i + 1);
      console.warn(
        `  ⚠ ${label} failed (attempt ${i + 1}/${attempts}): ${e.message}. Retrying in ${delay}ms...`
      );
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

function decodeEntities(str) {
  // &amp; is decoded last, not first: decoding it first would turn a
  // legitimately double-escaped "&amp;lt;" (i.e. literal text meant to read
  // as "&lt;") into "&lt;", which every later rule here would then decode a
  // second time into a literal "<" — turning safe, escaped-twice source text
  // into a real tag character (CodeQL js/double-escaping).
  return str
    .replace(/&#8217;/g, '\u2019')
    .replace(/&#8216;/g, '\u2018')
    .replace(/&#8220;/g, '\u201c')
    .replace(/&#8221;/g, '\u201d')
    .replace(/&#8211;/g, '\u2013')
    .replace(/&#8230;/g, '\u2026')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

// A single regex pass over "<[^>]+>" can be incomplete: stripping one tag
// can expose a new one (e.g. "<<script>script>" → "<script>" after one pass)
// — CodeQL's js/incomplete-multi-character-sanitization. Looping to a fixed
// point closes that gap without changing behavior on the real WP HTML this
// actually runs against, which never contains adversarially nested tags.
// `replacement` is '' for htmlToPlainBuggy (reproducing the historical bug
// exactly — no space left behind) and ' ' for htmlToPlainFixed (the actual
// fix for that bug).
function stripTags(html, replacement) {
  let prev;
  let next = html;
  do {
    prev = next;
    next = prev.replace(/<[^>]+>/g, replacement);
  } while (next !== prev);
  return next;
}

// The pre-fix version from migrate-wp.mjs, kept here only to recognize an
// untouched migration artifact — never used to derive a value we write.
function htmlToPlainBuggy(html, max = MAX_LEN) {
  if (!html) return '';
  const plain = decodeEntities(
    stripTags(html.replace(/<br\s*\/?>/gi, ' '), '')
      .replace(/\[&hellip;\]/g, '\u2026')
      .trim()
  );
  return plain.length > max ? plain.slice(0, max - 1) + '\u2026' : plain;
}

// The current, fixed version (kept in sync with migrate-wp.mjs's htmlToPlain()).
function htmlToPlainFixed(html, max = MAX_LEN) {
  if (!html) return '';
  const plain = decodeEntities(
    stripTags(html, ' ')
      .replace(/\[&hellip;\]/g, '\u2026')
      .replace(/\s+/g, ' ')
      .trim()
  );
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const trimmed = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd();
  return `${trimmed}\u2026`;
}

// ── WordPress ──────────────────────────────────────────────────────────────

function wpBaseFor(locale) {
  // Danish is WPML's unprefixed default language (/wp-json/...), English (and
  // any other secondary locale) is served under a /{locale}/ prefix — same
  // convention as backfill-original-published-at.mjs.
  return WP_BASE + (locale === 'da' ? '' : `/${locale}`) + '/wp-json/wp/v2';
}

async function wpGetSourceBySlug(locale, slug) {
  const url = new URL(`${wpBaseFor(locale)}/posts`);
  url.searchParams.set('slug', slug);
  url.searchParams.set('_fields', 'excerpt,content');
  const [post] = await withRetry(async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`WP post ${slug} → ${res.status}`);
    return res.json();
  }, `WP post ${slug}`);
  if (!post) return null;
  return post.excerpt?.rendered ?? post.content?.rendered ?? '';
}

const OTHER_LOCALE = { da: 'en', en: 'da' };

// Some articles were stamped with the *other* locale's WP slug during the
// original migration (see backfill-original-published-at.mjs) — same fallback.
async function wpGetSourceBySlugAnyLocale(locale, slug) {
  const direct = await wpGetSourceBySlug(locale, slug);
  if (direct) return direct;
  return wpGetSourceBySlug(OTHER_LOCALE[locale], slug);
}

// ── Strapi ─────────────────────────────────────────────────────────────────

async function* strapiListArticles(locale, pageSize = 50) {
  let page = 1;
  while (true) {
    const url = new URL(`${STRAPI}/api/articles`);
    url.searchParams.set('locale', locale);
    url.searchParams.set('sort[0]', 'id:asc');
    url.searchParams.set('pagination[page]', String(page));
    url.searchParams.set('pagination[pageSize]', String(pageSize));
    url.searchParams.set('fields[0]', 'slug');
    url.searchParams.set('fields[1]', 'description');
    const json = await withRetry(async () => {
      const res = await fetch(url, { headers: authHeader });
      if (!res.ok) throw new Error(`Strapi articles page ${page} → ${res.status}`);
      return res.json();
    }, `Strapi articles page ${page} (${locale})`);
    if (!json.data?.length) return;
    yield* json.data;
    if (page >= (json.meta?.pagination?.pageCount ?? 1)) return;
    page++;
  }
}

async function strapiSetDescription(documentId, locale, description) {
  if (DRY_RUN) return;
  await withRetry(async () => {
    const res = await fetch(`${STRAPI}/api/articles/${documentId}?locale=${locale}`, {
      method: 'PUT',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: { description } }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`update ${documentId} → ${res.status}: ${JSON.stringify(body)}`);
    return body;
  }, `update ${documentId}`);
}

// ── Main ───────────────────────────────────────────────────────────────────

async function backfillLocale(locale) {
  console.log(`\n=== Locale: ${locale} ===`);
  let checked = 0,
    updated = 0,
    noDescription = 0,
    noWpMatch = 0,
    notMigrationArtifact = 0,
    alreadyCorrect = 0,
    failed = 0;

  // List-then-write, same reason as backfill-original-published-at.mjs: each
  // write reassigns the article's internal id via Strapi's draft/publish
  // versioning, which would shift offset-based pagination mid-run.
  const articles = [];
  for await (const article of strapiListArticles(locale)) {
    articles.push(article);
  }
  console.log(`  Listed ${articles.length} articles.`);

  for (const article of articles) {
    checked++;
    if (!article.description) {
      noDescription++;
      continue;
    }
    try {
      const wpSource = await wpGetSourceBySlugAnyLocale(locale, article.slug);
      if (!wpSource) {
        noWpMatch++;
        console.warn(`  ⚠ no WP match, left as-is: ${article.slug}`);
        continue;
      }

      const expectedBuggy = htmlToPlainBuggy(wpSource);
      if (expectedBuggy !== article.description) {
        // Either never affected by the bug, or hand-edited since — don't
        // touch it either way.
        notMigrationArtifact++;
        continue;
      }

      const corrected = htmlToPlainFixed(wpSource);
      if (corrected === article.description) {
        alreadyCorrect++;
        continue;
      }

      if (DRY_RUN) {
        console.log(`  [DRY] ${article.slug}`);
        console.log(`    old: ${article.description}`);
        console.log(`    new: ${corrected}`);
      } else {
        await strapiSetDescription(article.documentId, locale, corrected);
      }
      updated++;
    } catch (e) {
      failed++;
      console.warn(`  ✗ ${article.slug}: ${e.message}`);
    }
    if (checked % 25 === 0) {
      process.stdout.write(
        `  ...${checked} checked (${updated} updated, ${alreadyCorrect} already correct, ${notMigrationArtifact} not a migration artifact, ${noWpMatch} unmatched, ${noDescription} no description, ${failed} failed)\n`
      );
    }
  }

  console.log(
    `  Done: ${checked} checked, ${updated} updated, ${alreadyCorrect} already correct, ${notMigrationArtifact} not a migration artifact, ${noWpMatch} unmatched, ${noDescription} no description, ${failed} failed.`
  );
}

async function main() {
  console.log(DRY_RUN ? '=== DRY RUN ===' : '=== Backfill article descriptions (BUG-9) ===');
  console.log(`Strapi: ${STRAPI}  |  WP: ${WP_BASE}  |  Locales: ${LOCALES.join(', ')}`);
  for (const locale of LOCALES) {
    await backfillLocale(locale);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
