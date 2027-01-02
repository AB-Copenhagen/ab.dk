#!/usr/bin/env node
/**
 * One-off backfill: re-derive `description` for every article whose
 * current value was produced by the pre-fix `htmlToPlain()` in
 * migrate-wp.mjs (BUG-9) — adjacent WP paragraphs run together with no
 * space ("kl. 19.00.Efter at have...") and a hard mid-word/mid-sentence
 * truncation. migrate-wp.mjs itself was already fixed for any future
 * migration run; this repairs the ~182 rows it already wrote before that
 * fix.
 *
 * Source of truth: the article's own `content` field (Strapi's Blocks
 * format), NOT a re-fetch from the original WordPress site — that site no
 * longer exists (or at least can't be relied on to still serve the exact
 * content a 2+ year old migration saw). `content` was migrated separately
 * via htmlToBlocks(), which stores one discrete block per source <p>/<h*>
 * element rather than flattening everything into a single string — so it
 * was never subject to the paragraph-joining bug `description` has, and is
 * a safe, self-contained, already-in-Strapi source of the real text.
 *
 * This does mean a `description` that WordPress built from a genuinely
 * separate, hand-written `excerpt.rendered` (rather than falling back to
 * `content.rendered`, which is what migrate-wp.mjs did whenever no excerpt
 * existed) can't be perfectly reconstructed — there's no way to recover
 * wording that only ever lived in that now-gone excerpt field. See the
 * "is this actually derived from `content`" check below: anything that
 * doesn't look like a prefix of the article's own body is left alone and
 * logged, not guessed at.
 *
 * Safety is a two-part check, and a row is only touched when BOTH hold:
 *
 *  1. The stored `description` actually exhibits the bug's narrow, visible
 *     symptom — sentence-ending punctuation (or a closing quote/paren)
 *     directly touching the next sentence's capital letter, with zero
 *     whitespace between ("kl. 19.00.Efter..."). Normal prose always has a
 *     space there; this is what two paragraphs concatenated with no
 *     separator actually looks like. An earlier version of this script
 *     skipped this check and instead treated ANY description that was a
 *     prefix of the article's own body as a bug artifact — but a
 *     deliberately short, hand-written description that simply quotes the
 *     article's own opening sentence(s) is *also* a prefix of the body, and
 *     that version ended up needlessly lengthening hundreds of
 *     already-correct descriptions in production before this was caught.
 *  2. Stripping all whitespace from `description` yields a string that is a
 *     literal prefix of the article's whitespace-stripped full body text
 *     (from `content`) — positive confirmation the stored text really is
 *     drawn from this article's own real, already-published body, not a
 *     distinct excerpt or something an editor has since hand-written.
 *
 * Anything that doesn't satisfy both is left alone and logged for manual
 * review, not guessed at.
 *
 * Usage:
 *   STRAPI_TOKEN=<token> node strapi/scripts/backfill-article-descriptions.mjs
 *
 * Options (env vars):
 *   STRAPI_URL    default http://127.0.0.1:1337
 *   LOCALE        da|en (default: both, run sequentially)
 *   DRY_RUN=1     print what would change without writing to Strapi
 */

const STRAPI = process.env.STRAPI_URL ?? 'http://127.0.0.1:1337';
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

// Defensive only — htmlToBlocks() already decoded named entities into real
// characters at migration time, so block text shouldn't contain raw entities,
// but this costs nothing if one slipped through.
function decodeEntities(str) {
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

// Strapi Blocks: an array of nodes, each either a leaf with `text` or a
// container with `children` (paragraphs, headings, list items, links, bold/
// italic marks, etc). Recursively collects each top-level block's own text
// as one array entry — never concatenated across blocks here, so the caller
// decides how blocks get joined (this is exactly the paragraph-joining bug
// from BUG-9, deliberately kept as a caller-level decision below).
function nodeText(node) {
  if (typeof node?.text === 'string') return node.text;
  if (Array.isArray(node?.children)) return node.children.map(nodeText).join('');
  return '';
}

function blocksToParts(blocks) {
  if (!Array.isArray(blocks)) return [];
  return blocks.map(nodeText).map((t) => decodeEntities(t).trim()).filter(Boolean);
}

// Full, untruncated plain text of the article body, with a real space
// between every block — used only to check whether a stored `description`
// is actually drawn from this text (see module doc comment), never directly
// written anywhere.
function blocksToFullText(blocks) {
  return blocksToParts(blocks).join(' ');
}

// The corrected derivation: same idea as migrate-wp.mjs's fixed
// htmlToPlain(), but from already-clean block text instead of raw HTML —
// there's no tag-stripping step here at all, so no HTML-sanitization class
// of issue applies.
function blocksToPlainFixed(blocks, max = MAX_LEN) {
  const plain = blocksToFullText(blocks).replace(/\s+/g, ' ').trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const trimmed = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd();
  return `${trimmed}\u2026`;
}

function stripWhitespace(s) {
  return s.replace(/\s+/g, '');
}

// The narrow, visible symptom of BUG-9 itself — see module doc comment.
// Deliberately doesn't match a bare lowercase letter directly followed by an
// uppercase one (e.g. "iPhone") — normal prose always has a space there, but
// so do a handful of real brand names, and false-firing on production data
// once already is reason enough to stay conservative and accept missing the
// rare true positive that doesn't end a paragraph in punctuation or a digit.
const JOIN_BUG_RE = /[0-9.!?…”"')][A-ZÆØÅ]/;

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
    url.searchParams.set('fields[2]', 'content');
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
    noContent = 0,
    noBugSignature = 0,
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
    if (!article.content?.length) {
      noContent++;
      console.warn(`  ⚠ no content blocks, left as-is: ${article.slug}`);
      continue;
    }
    if (!JOIN_BUG_RE.test(article.description)) {
      // Doesn't exhibit the bug's actual symptom — don't touch it just
      // because it happens to be a prefix of the article's own content.
      noBugSignature++;
      continue;
    }
    try {
      const fullText = blocksToFullText(article.content);
      const descNoWS = stripWhitespace(article.description.replace(/\u2026$/, ''));
      const fullNoWS = stripWhitespace(fullText);

      if (!fullNoWS.startsWith(descNoWS)) {
        // Not a prefix of the article's own body — either a genuinely
        // separate WP excerpt we can no longer recover, or hand-edited
        // since. Don't guess; leave it for manual review either way.
        notMigrationArtifact++;
        continue;
      }

      const corrected = blocksToPlainFixed(article.content);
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
        `  ...${checked} checked (${updated} updated, ${alreadyCorrect} already correct, ${noBugSignature} no bug signature, ${notMigrationArtifact} not a migration artifact, ${noContent} no content, ${noDescription} no description, ${failed} failed)\n`
      );
    }
  }

  console.log(
    `  Done: ${checked} checked, ${updated} updated, ${alreadyCorrect} already correct, ${noBugSignature} no bug signature, ${notMigrationArtifact} not a migration artifact, ${noContent} no content, ${noDescription} no description, ${failed} failed.`
  );
}

async function main() {
  console.log(DRY_RUN ? '=== DRY RUN ===' : '=== Backfill article descriptions (BUG-9) ===');
  console.log(`Strapi: ${STRAPI}  |  Locales: ${LOCALES.join(', ')}`);
  for (const locale of LOCALES) {
    await backfillLocale(locale);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
