import { CONSENT_COOKIE_NAME, hasConsent, parseConsent } from '@/lib/consent';
import type { ConsentCategory, ConsentState } from '@/lib/consent';

function readCookie(name: string): string | undefined {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? match[1] : undefined;
}

function deleteCookiesMatching(prefix: string): void {
  const names = document.cookie
    .split(';')
    .map((pair) => pair.split('=')[0]?.trim())
    .filter((name): name is string => !!name && name.startsWith(prefix));
  const host = location.hostname;
  // GA sets _ga*/_gid on the registrable domain (often with a leading dot), not always the
  // exact host — clearing with no domain attribute only reaches a cookie set on this exact
  // host, so also try the bare and dot-prefixed apex.
  const domains = [undefined, host, `.${host}`];
  for (const name of names) {
    for (const domain of domains) {
      document.cookie = `${name}=; path=/; max-age=0${domain ? `; domain=${domain}` : ''}`;
    }
  }
}

function deleteLocalStorageMatching(prefix: string): void {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(prefix)) localStorage.removeItem(key);
  }
}

/**
 * Deletes first-party analytics storage left behind by a category a visitor just withdrew
 * consent for (PRIV-6 — Google Consent Mode and PostHog's opt-out both stop *future* tracking,
 * but neither retroactively clears cookies/localStorage already written while consent was
 * granted). Reloads afterward since that's also the simplest way to drop the Vivenu embed
 * script injected for 'functional' consent — there's no corresponding "remove the script"
 * path, only "add it if not already present".
 */
export function clearWithdrawnConsentStorage(
  previous: ConsentState | null,
  next: ConsentState
): void {
  let downgraded = false;
  if (previous?.statistics && !next.statistics) {
    deleteCookiesMatching('_ga');
    deleteCookiesMatching('_gid');
    deleteCookiesMatching('ph_');
    deleteLocalStorageMatching('ph_');
    downgraded = true;
  }
  if (previous?.functional && !next.functional) {
    downgraded = true;
  }
  if (previous?.marketing && !next.marketing) {
    downgraded = true;
  }
  if (downgraded) location.reload();
}

export function getCurrentConsent(): ConsentState | null {
  return parseConsent(readCookie(CONSENT_COOKIE_NAME));
}

/**
 * Calls `onGranted` immediately if `category` is already consented, otherwise calls `onDenied`
 * (if given) right away — whether that's because the visitor explicitly declined, or because no
 * consent decision has been made yet — so callers can show a placeholder instead of hanging
 * indefinitely. Either callback may fire again later via the `ab:consent-updated` event fired by
 * the cookie banner once a decision is made or changed.
 */
export function onConsentChange(
  category: ConsentCategory,
  onGranted: () => void,
  onDenied?: () => void
): void {
  const current = getCurrentConsent();
  if (hasConsent(current, category)) {
    onGranted();
  } else if (onDenied) {
    onDenied();
  }

  window.addEventListener('ab:consent-updated', ((
    e: CustomEvent<ConsentState>
  ) => {
    if (hasConsent(e.detail, category)) {
      onGranted();
    } else if (onDenied) {
      onDenied();
    }
  }) as EventListener);
}
