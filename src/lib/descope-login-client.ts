import '@descope/web-component';

/**
 * Resolves a post-login redirect target to always stay on this origin.
 * Parses the candidate against location.origin and only accepts it if the
 * resolved URL's origin still matches — an absolute (https://evil.example),
 * protocol-relative (//evil.example) or javascript: target all resolve to a
 * different (or no) origin and fall back instead. Kept local and inlined at
 * the call site (rather than reusing the cross-module isSafeRelativePath()
 * string-prefix check from @/lib/utils) so the sanitizer is visible to
 * static analysis in the same function as the location.href sink it guards.
 */
function resolveSafeRedirectTarget(
  raw: string | null,
  fallback: string
): string {
  if (!raw) return fallback;
  try {
    const resolved = new URL(raw, location.origin);
    return resolved.origin === location.origin
      ? `${resolved.pathname}${resolved.search}${resolved.hash}`
      : fallback;
  } catch {
    return fallback;
  }
}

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
    if (!sessionJwt) return;

    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionToken: sessionJwt,
        refreshToken: refreshJwt,
      }),
    });
    if (!res.ok) return;

    const redirectParam = new URLSearchParams(location.search).get('redirect');
    location.href = resolveSafeRedirectTarget(
      redirectParam,
      defaultRedirect ?? '/'
    );
  }) as EventListener);

  container.appendChild(el);
}
