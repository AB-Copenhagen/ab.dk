import { CacheManager, FileCacheDriver } from '@datum-cloud/strapi-revalidate';

// Tolerates a domain value that accidentally includes a URL scheme and/or
// trailing slash (e.g. https://shop.ab.dk/, copied straight from a browser
// address bar) — confirmed live that this silently breaks the URL built
// below (https://https://... resolves nowhere, as "https" isn't a real host)
// with no indication why, since fetch() failures here are swallowed below.
const domain = (import.meta.env.SHOPIFY_DOMAIN as string | undefined)
  ?.replace(/^https?:\/\//, '')
  .replace(/\/+$/, '');
const accessToken = import.meta.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN as
  string | undefined;

// The public-facing shop domain — always this, regardless of what
// SHOPIFY_DOMAIN is set to. SHOPIFY_DOMAIN is dual-purposed (see
// .env.example): when the Admin API's client_credentials flow is in use, it
// has to be the store's permanent *.myshopify.com handle, not this vanity
// domain, which made product links built from `domain` resolve to that raw
// myshopify.com URL in production instead of shop.ab.dk (see the BUG-6 audit
// issue). Matches the hardcoded literal already used for the same domain
// elsewhere (src/lib/nav-config.ts, src/lib/redirects.ts).
const PUBLIC_SHOP_DOMAIN = 'shop.ab.dk';

const API_VERSION = '2024-01';

// /tmp is writable on Vercel serverless; project dir is not.
const CACHE_DIR = '/tmp/shopify-cache';
const cache = new CacheManager({
  primary: new FileCacheDriver({ dir: CACHE_DIR }),
  fallback: new FileCacheDriver({ dir: `${CACHE_DIR}-fallback` }),
  defaultTtl: 60 * 5,
});

export interface ShopifyProduct {
  id: string;
  title: string;
  handle: string;
  price: string;
  compareAtPrice: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
  url: string;
}

interface GqlResponse<T> {
  data: T;
  errors?: { message: string }[];
}

async function storefrontCacheKey(
  query: string,
  variables?: Record<string, unknown>
): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify({ query, variables }));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `shopify-${hash}`;
}

async function storefront<T>(
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  if (!domain || !accessToken)
    throw new Error('Shopify env vars not configured');

  const key = await storefrontCacheKey(query, variables);
  const result = await cache.getWithFallback<T>(
    key,
    async () => {
      try {
        const res = await fetch(
          `https://${domain}/api/${API_VERSION}/graphql.json`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Shopify-Storefront-Access-Token': accessToken,
            },
            body: JSON.stringify({ query, variables }),
          }
        );
        if (!res.ok) {
          console.error(
            `[shopify] storefront GraphQL request -> ${res.status} ${res.statusText}`
          );
          return null;
        }
        const json = (await res.json()) as GqlResponse<T>;
        if (json.errors?.length) {
          console.error('[shopify] storefront GraphQL errors', json.errors);
          return null;
        }
        return json.data;
      } catch (err) {
        console.error('[shopify] storefront GraphQL request threw', err);
        return null;
      }
    },
    { tags: ['shopify'] }
  );

  if (result === null)
    throw new Error(
      'Shopify API error: request failed, no cached data available'
    );
  return result;
}

const COLLECTION_BY_ID_QUERY = `
  query CollectionProducts($id: ID!, $first: Int!) {
    collection(id: $id) {
      products(first: $first) {
        edges {
          node {
            id
            title
            handle
            priceRange {
              minVariantPrice { amount currencyCode }
            }
            compareAtPriceRange {
              maxVariantPrice { amount currencyCode }
            }
            images(first: 1) {
              edges {
                node { url altText }
              }
            }
          }
        }
      }
    }
  }
`;

const COLLECTION_BY_HANDLE_QUERY = `
  query CollectionProducts($handle: String!, $first: Int!) {
    collection(handle: $handle) {
      products(first: $first) {
        edges {
          node {
            id
            title
            handle
            priceRange {
              minVariantPrice { amount currencyCode }
            }
            compareAtPriceRange {
              maxVariantPrice { amount currencyCode }
            }
            images(first: 1) {
              edges {
                node { url altText }
              }
            }
          }
        }
      }
    }
  }
`;

function formatPrice(amount: string, currencyCode: string): string {
  return `${currencyCode} ${Math.round(parseFloat(amount))}`;
}

type CollectionData = {
  collection: {
    products: {
      edges: {
        node: {
          id: string;
          title: string;
          handle: string;
          priceRange: {
            minVariantPrice: { amount: string; currencyCode: string };
          };
          compareAtPriceRange: {
            maxVariantPrice: { amount: string; currencyCode: string };
          };
          images: {
            edges: { node: { url: string; altText: string | null } }[];
          };
        };
      }[];
    };
  } | null;
};

export async function fetchCollectionProducts(
  collectionRef: string,
  limit = 3
): Promise<ShopifyProduct[]> {
  const byId = /^\d+$/.test(collectionRef);
  const query = byId ? COLLECTION_BY_ID_QUERY : COLLECTION_BY_HANDLE_QUERY;
  const variables = byId
    ? { id: `gid://shopify/Collection/${collectionRef}`, first: limit }
    : { handle: collectionRef, first: limit };

  const data = await storefront<CollectionData>(query, variables);
  if (!data.collection) return [];

  return data.collection.products.edges.map(({ node }) => {
    const img = node.images.edges[0]?.node;
    const price = node.priceRange.minVariantPrice;
    const compareAt = node.compareAtPriceRange.maxVariantPrice;
    const hasCompare = parseFloat(compareAt.amount) > parseFloat(price.amount);

    return {
      id: node.id,
      title: node.title,
      handle: node.handle,
      price: formatPrice(price.amount, price.currencyCode),
      compareAtPrice: hasCompare
        ? formatPrice(compareAt.amount, compareAt.currencyCode)
        : null,
      imageUrl: img?.url ?? null,
      imageAlt: img?.altText ?? node.title,
      url: `https://${PUBLIC_SHOP_DOMAIN}/products/${node.handle}`,
    };
  });
}
