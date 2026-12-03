import type { APIContext } from 'astro';
import sharp from 'sharp';

import crestDataUri from '../../../../public/images/ab-crest-subtract.svg?inline';
import monogramDataUri from '../../../../public/images/logo-behind-player.svg?inline';
import { OG_COLORS, dataUriToBuffer, fetchWasabiBytes } from '@/lib/og-image';

export const prerender = false;

const CANVAS_W = 1200;
const CANVAS_H = 630;

// Only same-origin player photo paths are allowed — this endpoint takes
// `photo` from the client, so it must not become an open SSRF proxy. Matched
// against the /api/media/ proxy's URL shape even though the photo is fetched
// directly from Wasabi below (not through that proxy) — keeps the accepted
// shape identical regardless of which fetch strategy serves it.
const SAFE_PHOTO_PATH =
  /^\/api\/media\/players\/[a-z0-9-]+\.(png|jpg|jpeg|webp)$/;

export async function GET({ url }: APIContext) {
  const photoPath = url.searchParams.get('photo');

  if (!photoPath || !SAFE_PHOTO_PATH.test(photoPath)) {
    return new Response('Invalid photo path', { status: 400 });
  }

  try {
    // photoPath is /api/media/{key} — strip the proxy prefix and fetch the
    // same Wasabi object directly, rather than self-fetching over HTTP.
    const wasabiKey = photoPath.replace(/^\/api\/media\//, '');
    const photoBuffer = await fetchWasabiBytes(wasabiKey);

    const photoMeta = await sharp(photoBuffer).metadata();
    const photoAspect = (photoMeta.width ?? 1) / (photoMeta.height ?? 1);
    const photoHeight = CANVAS_H;
    const photoWidth = Math.round(photoHeight * photoAspect);
    const photoX = Math.round((CANVAS_W - photoWidth) / 2);

    const monogramWidth = 360;
    const monogramHeight = Math.round(monogramWidth * (422 / 411));
    const monogramX = Math.round(0.16 * CANVAS_W - monogramWidth / 2);
    const monogramY = Math.round(CANVAS_H / 2 - monogramHeight / 2);

    const crestSize = 340;
    const crestX = Math.round(CANVAS_W * 0.99 - crestSize);
    const crestY = Math.round(CANVAS_H / 2 - crestSize / 2);

    // Background is just a gradient rect — rasterizing this tiny standalone SVG
    // is cheap. The photo/monogram/crest are composited as raster layers below
    // instead of being base64-embedded as <image href="data:..."> into a larger
    // SVG string that sharp would then have to re-parse in full.
    const background = `
      <svg width="${CANVAS_W}" height="${CANVAS_H}" viewBox="0 0 ${CANVAS_W} ${CANVAS_H}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#002A1A"/>
            <stop offset="42%" stop-color="${OG_COLORS.green}"/>
            <stop offset="100%" stop-color="#00C018"/>
          </linearGradient>
        </defs>
        <rect width="${CANVAS_W}" height="${CANVAS_H}" fill="url(#bg)"/>
      </svg>
    `;

    const [rawPhotoLayer, monogramLayer, crestLayer] = await Promise.all([
      sharp(photoBuffer).resize(photoWidth, photoHeight).png().toBuffer(),
      sharp(dataUriToBuffer(monogramDataUri))
        .resize(monogramWidth, monogramHeight)
        .png()
        .toBuffer(),
      // SVG opacity="0.45" has no sharp equivalent on composite() — scaling the
      // alpha band directly after rasterizing reproduces the same "over"
      // compositing result without touching the straight (non-premultiplied)
      // RGB values.
      sharp(dataUriToBuffer(crestDataUri))
        .resize(crestSize, crestSize)
        .ensureAlpha()
        .linear([1, 1, 1, 0.45], [0, 0, 0, 0])
        .png()
        .toBuffer(),
    ]);

    // sharp's composite() requires an overlay no larger than the base canvas —
    // unlike the previous <image> embedding, which let the SVG viewBox silently
    // clip any overflow. A sufficiently wide (landscape) photo would otherwise
    // throw here, so crop it to the canvas width ourselves first.
    let photoLayer = rawPhotoLayer;
    let photoLeft = photoX;
    if (photoWidth > CANVAS_W) {
      photoLayer = await sharp(rawPhotoLayer)
        .extract({
          left: Math.round((photoWidth - CANVAS_W) / 2),
          top: 0,
          width: CANVAS_W,
          height: CANVAS_H,
        })
        .png()
        .toBuffer();
      photoLeft = 0;
    }

    const png = await sharp(Buffer.from(background))
      .composite([
        { input: monogramLayer, left: monogramX, top: monogramY },
        { input: crestLayer, left: crestX, top: crestY },
        { input: photoLayer, left: photoLeft, top: 0 },
      ])
      .png()
      .toBuffer();

    return new Response(new Uint8Array(png), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      },
    });
  } catch {
    return new Response('Failed to generate image', { status: 502 });
  }
}
