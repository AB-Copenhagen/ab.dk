import '@descope/web-component';

import { isSafeRelativePath } from '@/lib/utils';

/**
 * Mounts the Descope login flow into #descope-container (created inline in
 * konto.astro/en/account.astro). Reads its config from that element's data
 * attributes instead of Astro's define:vars, since define:vars only works on
 * an is:inline script — this one needs to be a real, bundled module so it can
 * import @descope/web-component from npm rather than unpkg.com (see PRIV-9:
 * the previous unpkg.com import floated within a major version, letting new
 * code reach the login page with no review, and sent the visitor's IP to a
 * third party on every login).
 */
export function mountDescopeLogin(): void {
  const container = document.getElementById('descope-container');
  if (!container) return;

  const { projectId, locale, redirect: defaultRedirect } = container.dataset;
  if (!projectId) return;

  const el = document.createElement('descope-wc');
  el.setAttribute('project-id', projectId);
  el.setAttribute('flow-id', 'si-app');
  el.setAttribute('theme', 'light');
  el.setAttribute('locale', locale ?? 'en-US');

  el.addEventListener('success', (async (e: Event) => {
    const detail = (e as CustomEvent).detail;
    const sessionJwt = detail?.sessionJwt;
    const refreshJwt = detail?.refreshJwt;
    const redirectParam = new URLSearchParams(location.search).get('redirect');
    const target =
      redirectParam && isSafeRelativePath(redirectParam)
        ? redirectParam
        : (defaultRedirect ?? '/');
    if (!sessionJwt) return;

    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: sessionJwt,
        refreshToken: refreshJwt,
      }),
    });
    if (res.ok) location.href = target;
  }) as EventListener);

  container.appendChild(el);
}
