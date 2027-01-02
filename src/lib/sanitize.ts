import sanitizeHtml from 'sanitize-html';

/**
 * Sanitizes legacy string-based article bodies before `dangerouslySetInnerHTML`
 * (see src/components/islands/ArticleContent.tsx). Strapi rich-text content is
 * written by trusted editors, but sanitizing defends against a compromised or
 * malicious editor account planting a stored-XSS payload that would otherwise
 * execute for every site visitor.
 */
export function sanitizeArticleHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat([
      'img',
      'h1',
      'h2',
      'h3',
    ]),
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      img: ['src', 'alt', 'width', 'height', 'loading'],
      a: ['href', 'target', 'rel'],
    },
    allowedSchemes: ['http', 'https'],
    transformTags: {
      a: sanitizeHtml.simpleTransform(
        'a',
        { rel: 'noopener noreferrer' },
        true
      ),
      // The article page itself renders the title as the page's one <h1> —
      // a legacy editor's h1/h2 in the stored HTML was a subsection heading,
      // not a second page title. Shift down a level so the hierarchy stays
      // correct, same fix as the heading level shift in ArticleContent.tsx's
      // Strapi Blocks renderer.
      h1: 'h2',
      h2: 'h3',
    },
  });
}

// Mirrors vercel.json's CSP frame-src allowlist — a social embed snippet
// should only ever need an iframe from the platform it's actually embedding.
const EMBED_IFRAME_HOSTNAMES = [
  'www.youtube.com',
  'www.youtube-nocookie.com',
  'www.instagram.com',
  'platform.twitter.com',
  'twitter.com',
  'x.com',
  'www.facebook.com',
  'www.tiktok.com',
];

/**
 * Sanitizes CMS-authored social-embed snippets (Match Content `socialEmbeds`,
 * free-text Instagram/Twitter/YouTube/Facebook/TikTok embed codes — see
 * src/pages/kamp/[slug].astro and src/pages/en/match/[slug].astro). Any Strapi
 * editor can write this field, so it's sanitized the same as article bodies:
 * `<iframe>` is only kept when it points at the embed platform it claims to
 * be, everything else (including `on*` handlers) is stripped.
 *
 * No `<script>` tag is ever allowed through, at any src (PRIV-1): platforms'
 * own loader scripts (instagram embed.js, twitter widgets.js, etc.) are the
 * thing that actually fires third-party requests from an otherwise-inert
 * blockquote/div snippet, so they're loaded client-side only after marketing
 * consent — see ConsentGatedEmbed.astro, which wraps this function's output.
 * Likewise every `<iframe src>` is rewritten to `data-src` so it cannot start
 * loading before that same consent gate reveals it.
 */
export function sanitizeEmbedHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ['iframe', 'blockquote', 'div', 'p', 'a', 'span', 'br', 'img'],
    allowedAttributes: {
      '*': ['class', 'style', 'id', 'data-*'],
      iframe: [
        'data-src',
        'width',
        'height',
        'frameborder',
        'allow',
        'allowfullscreen',
        'scrolling',
        'title',
      ],
      blockquote: ['cite'],
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
    },
    allowedSchemes: ['https'],
    allowProtocolRelative: true,
    allowedIframeHostnames: EMBED_IFRAME_HOSTNAMES,
    transformTags: {
      a: sanitizeHtml.simpleTransform(
        'a',
        { rel: 'noopener noreferrer' },
        true
      ),
      // sanitize-html's allowedIframeHostnames checks the `src` attribute
      // directly, so the src→data-src rename has to happen after that check
      // — done here via a transform rather than in allowedAttributes, which
      // would just drop `src` with nothing checking its hostname first.
      iframe: (tagName, attribs) => {
        const { src, ...rest } = attribs;
        return { tagName, attribs: { ...rest, 'data-src': src } };
      },
    },
  });
}
