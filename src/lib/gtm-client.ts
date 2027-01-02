export const GTM_ID = 'GTM-TGXD56HD';

let loaded = false;

/**
 * Injects the GTM container script — called only once statistics or marketing consent is
 * granted (PRIV-4: GTM previously loaded unconditionally on every visit, signaling Google's
 * Consent Mode instead of gating the request itself, so Google received a request from every
 * visitor regardless of consent). Idempotent: consent can grant twice in a session (e.g. accept
 * all, then reopen settings and save again) without re-injecting the script tag.
 */
export function loadGtm(): void {
  if (loaded) return;
  loaded = true;
  const w = window as unknown as { dataLayer?: unknown[] };
  w.dataLayer = w.dataLayer || [];
  w.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(script);
}
