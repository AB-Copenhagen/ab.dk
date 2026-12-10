import type { Locale } from '@/lib/i18n';
import type { MembershipTier } from '@/lib/membership';
import { fetchCollectionType } from '@/lib/strapi/client';

export interface PlanPitch {
  id: MembershipTier;
  name: string;
  price: string;
  priceSuffix?: string;
  pitch: string;
  highlights: string[];
  ctaLabel: string;
  ctaUrl: string;
  ctaTarget?: '_blank' | '_self' | '_parent' | '_top';
}

interface StrapiPlan {
  tier?: MembershipTier;
  name?: string;
  price?: number;
  sub_text?: string;
  perks?: { text?: string }[];
  CTA?: {
    text?: string;
    URL?: string;
    target?: '_blank' | '_self' | '_parent' | '_top';
  };
}

function formatPrice(
  cmsPrice: number | undefined,
  fallback: PlanPitch,
  locale: Locale
): Pick<PlanPitch, 'price' | 'priceSuffix'> {
  // The Free tier's price is always wording ("Gratis"/"Free"), never a number
  // — don't let a CMS-entered 0 render as "0 kr."
  if (fallback.id === 'free' || typeof cmsPrice !== 'number') {
    return { price: fallback.price, priceSuffix: fallback.priceSuffix };
  }
  return locale === 'da'
    ? { price: `${cmsPrice} kr.`, priceSuffix: '/md.' }
    : { price: `DKK ${cmsPrice}`, priceSuffix: '/mo' };
}

/**
 * Overlays published Strapi `plans` rows onto hardcoded tier copy, one row
 * per `tier` (free/plus/premium) — same "CMS row, else static fallback"
 * precedence as player/staff overrides (see AGENTS.md's "Managing player
 * overrides"). A tier with no matching published row, or Strapi being
 * unreachable, just keeps the fallback copy passed in rather than going
 * blank — this page must still read like a finished pitch before AB's team
 * has entered real pricing.
 */
export async function withPlanOverrides(
  defaults: PlanPitch[],
  locale: Locale
): Promise<PlanPitch[]> {
  const rawPlans = await fetchCollectionType<StrapiPlan[]>('plans', {
    locale,
    populate: ['perks', 'CTA'],
  }).catch(() => []);

  const byTier = new Map(
    rawPlans
      .filter(
        (plan): plan is StrapiPlan & { tier: MembershipTier } => !!plan.tier
      )
      .map((plan) => [plan.tier, plan])
  );

  return defaults.map((fallback) => {
    const cms = byTier.get(fallback.id);
    if (!cms) return fallback;
    const highlights = (cms.perks ?? [])
      .map((perk) => perk.text)
      .filter((text): text is string => !!text);

    return {
      ...fallback,
      name: cms.name ?? fallback.name,
      ...formatPrice(cms.price, fallback, locale),
      pitch: cms.sub_text ?? fallback.pitch,
      highlights: highlights.length > 0 ? highlights : fallback.highlights,
      ctaLabel: cms.CTA?.text ?? fallback.ctaLabel,
      ctaUrl: cms.CTA?.URL ?? fallback.ctaUrl,
      ctaTarget: cms.CTA?.target ?? fallback.ctaTarget,
    };
  });
}
