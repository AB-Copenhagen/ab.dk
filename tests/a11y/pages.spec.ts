import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';

/**
 * A11Y-11 (#396) + TEST-1 item 4 (#397): axe scan on every main template,
 * in both languages. Findings are reported (and fail this test file) but
 * the CI job itself runs with `continue-on-error: true` for now — this is
 * the first pass over a site that's never had automated a11y coverage, so
 * violations need triage before they can gate merges.
 */

interface PageCase {
  name: string;
  path: string;
}

const STATIC_PAGES: PageCase[] = [
  { name: 'Homepage (da)', path: '/' },
  { name: 'Matches (da)', path: '/kampe' },
  { name: 'Squad (da)', path: '/truppen' },
  { name: 'MyAB (da)', path: '/myab' },
  { name: 'Contact (da)', path: '/kontakt' },
  { name: 'Hospitality (da)', path: '/hospitality' },
  { name: 'Account/login (da)', path: '/konto' },
  { name: 'Homepage (en)', path: '/en' },
  { name: 'Matches (en)', path: '/en/matches' },
  { name: 'Squad (en)', path: '/en/squad' },
  { name: 'MyAB (en)', path: '/en/myab' },
  { name: 'Contact (en)', path: '/en/contact' },
  { name: 'Hospitality (en)', path: '/en/hospitality' },
  { name: 'Account/login (en)', path: '/en/account' },
];

interface DynamicPageCase {
  name: string;
  listingPath: string;
  hrefPattern: RegExp;
}

// Detail pages keyed off live SI/Strapi data with no stable, long-lived slug
// (a hardcoded match/article ID would eventually point at stale or
// nonexistent content) — discovered from their listing page at test time
// instead. See the `mobile-preview` skill's documented gotcha about match
// detail pages needing a real, live event ID.
const DYNAMIC_PAGES: DynamicPageCase[] = [
  {
    name: 'Match detail (da)',
    listingPath: '/kampe',
    hrefPattern: /^\/kamp\/[^/"]+$/,
  },
  {
    name: 'Player detail (da)',
    listingPath: '/truppen',
    hrefPattern: /^\/spiller\/[^/"]+$/,
  },
  {
    name: 'Article detail (da)',
    listingPath: '/nyheder',
    hrefPattern: /^\/nyheder\/[^/"]+$/,
  },
  {
    name: 'Match detail (en)',
    listingPath: '/en/matches',
    hrefPattern: /^\/en\/match\/[^/"]+$/,
  },
  {
    name: 'Player detail (en)',
    listingPath: '/en/squad',
    hrefPattern: /^\/en\/player\/[^/"]+$/,
  },
  {
    name: 'Article detail (en)',
    listingPath: '/en/news',
    hrefPattern: /^\/en\/news\/[^/"]+$/,
  },
];

async function findFirstHref(
  page: Page,
  listingPath: string,
  pattern: RegExp
): Promise<string | null> {
  await page.goto(listingPath);
  const hrefs = await page
    .locator('a[href]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
  return hrefs.find((href) => pattern.test(href)) ?? null;
}

function describeViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations']
): string {
  if (violations.length === 0) return 'No violations.';
  return violations
    .map(
      (v) =>
        `- [${v.impact ?? 'unknown'}] ${v.id}: ${v.help} (${v.nodes.length} node${v.nodes.length === 1 ? '' : 's'}) — ${v.helpUrl}`
    )
    .join('\n');
}

async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations, describeViolations(results.violations)).toEqual(
    []
  );
}

test.describe('Accessibility (axe) — static pages', () => {
  // Every case here is a fresh browser context with no cookies, so the
  // unaccepted cookie-consent dialog is part of what axe scans on each one —
  // no separate "cookie dialog" test needed.
  for (const { name, path } of STATIC_PAGES) {
    test(name, async ({ page }) => {
      await page.goto(path);
      await expectNoAxeViolations(page);
    });
  }
});

test.describe('Accessibility (axe) — dynamic detail pages', () => {
  for (const { name, listingPath, hrefPattern } of DYNAMIC_PAGES) {
    test(name, async ({ page }) => {
      const href = await findFirstHref(page, listingPath, hrefPattern);
      test.skip(
        !href,
        `No live "${name}" page found to test right now (e.g. no finished/upcoming matches during a winter break, or no published content of this type) — not a failure, just nothing to scan this run.`
      );
      const response = await page.goto(href!);
      test.skip(
        !response?.ok(),
        `"${href}" returned ${response?.status() ?? 'no response'} instead of 2xx — not a real page to scan this run.`
      );
      await expectNoAxeViolations(page);
    });
  }
});

test.describe('Accessibility (axe) — interactive states', () => {
  test('Mobile menu open (da)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page
      .getByRole('button', { name: 'Accepter alle' })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await page.click('#mobile-menu-open-btn');
    await page.locator('#mobile-menu-panel').waitFor({ state: 'visible' });
    await expectNoAxeViolations(page);
  });
});
