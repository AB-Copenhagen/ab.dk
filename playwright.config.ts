import { defineConfig, devices } from '@playwright/test';

/**
 * CI runs against `astro dev` (not `astro preview`/the Vercel adapter build)
 * so pages hit the same live SI API / Strapi CMS data the team already
 * develops against locally — this app has no mocking layer, and `astro
 * preview` doesn't reflect the Vercel Functions runtime anyway. A page whose
 * content depends on live data (e.g. no finished matches during a winter
 * break) is a real state to handle in the test, not a environment problem.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:1889',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:1889',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
