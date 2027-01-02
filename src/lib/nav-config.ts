export interface PreHeaderItem {
  label: string;
  href: string;
  highlight?: boolean;
  external?: boolean;
}

export interface NavLeaf {
  label: string;
  href: string;
  /** Extra path prefixes that should also count as active — e.g. detail pages living under a different URL segment than the listing page. */
  activePrefixes?: string[];
  /** True for off-site links (e.g. the Shopify store): href is used as-is (no enPrefix), opens in a new tab, and is never treated as the active nav item. */
  external?: boolean;
}

export interface NavItemSimple extends NavLeaf {
  children?: undefined;
}

export interface NavItemDropdown extends NavLeaf {
  children: NavLeaf[];
}

export type NavItem = NavItemSimple | NavItemDropdown;

export function isDropdown(item: NavItem): item is NavItemDropdown {
  return Array.isArray(item.children) && item.children.length > 0;
}

/** True when pathname matches this nav href (or one of its activePrefixes) exactly or as a sub-path. */
export function isNavLeafActive(
  currentPath: string,
  href: string,
  enPrefix = '',
  activePrefixes: string[] = []
): boolean {
  const matches = (h: string) => {
    const full = enPrefix + h;
    return currentPath === full || currentPath.startsWith(`${full}/`);
  };
  return matches(href) || activePrefixes.some(matches);
}

/** True when pathname matches the item or any of its dropdown children. */
export function isNavItemActive(
  currentPath: string,
  item: NavItem,
  enPrefix = ''
): boolean {
  if (isNavLeafActive(currentPath, item.href, enPrefix, item.activePrefixes))
    return true;

  if (item.children?.length) {
    return item.children.some((child) =>
      isNavLeafActive(currentPath, child.href, enPrefix, child.activePrefixes)
    );
  }

  return false;
}

export interface NavConfig {
  preHeader: { left: PreHeaderItem[] };
  primary: NavItem[];
  login: string;
  myAccount: string;
  logout: string;
  openMenu: string;
  closeMenu: string;
  mainNav: string;
}

const da: NavConfig = {
  preHeader: {
    left: [
      { label: 'Bliv MyAB-medlem', href: '/myab', highlight: true },
      { label: 'Billetter', href: 'https://billet.ab.dk/', external: true },
    ],
  },
  primary: [
    {
      label: 'Kampe',
      href: '/kampe',
      children: [
        { label: 'Kampe', href: '/kampe', activePrefixes: ['/kamp'] },
        { label: 'Kampdag', href: '/kampdag' },
        { label: 'Stadion', href: '/om/stadion' },
      ],
    },
    {
      label: 'Truppen',
      href: '/truppen',
      children: [
        {
          label: 'Truppen',
          href: '/truppen',
          activePrefixes: ['/spiller', '/stab'],
        },
        { label: 'AB Akademiet', href: '/akademiet' },
      ],
    },
    {
      label: 'Nyheder',
      href: '/nyheder',
      children: [
        { label: 'Nyheder', href: '/nyheder' },
        { label: 'ABTV', href: '/abtv' },
      ],
    },
    {
      label: 'Billetter',
      href: '/billetter',
      children: [
        { label: 'Billetter', href: '/billetter' },
        { label: 'MyAB', href: '/myab' },
        { label: 'Gæsteoplevelser', href: '/hospitality' },
      ],
    },
    {
      label: 'Fællesskab',
      href: '/faellesskab',
      children: [
        { label: 'Arrangementer', href: '/events' },
        { label: 'Locals by Locals', href: '/locals-by-locals' },
        { label: 'AB i udlandet', href: '/ab-i-udlandet' },
      ],
    },
    { label: 'Partnere', href: '/partnere' },
    {
      label: 'Klub',
      href: '/om/historik',
      children: [
        { label: 'Historik', href: '/om/historik' },
        { label: 'Ledelse', href: '/om/ledelse' },
        { label: 'Medier & Presse', href: '/medier' },
        { label: 'Kontakt', href: '/kontakt' },
      ],
    },
    { label: 'Shop', href: 'https://shop.ab.dk', external: true },
  ],
  login: 'Log ind på MyAB',
  myAccount: 'Min konto',
  logout: 'Log ud',
  openMenu: 'Åbn menu',
  closeMenu: 'Luk menu',
  mainNav: 'Hovedmenu',
};

const en: NavConfig = {
  preHeader: {
    left: [
      { label: 'Join MyAB', href: '/en/myab', highlight: true },
      { label: 'Tickets', href: 'https://billet.ab.dk/', external: true },
    ],
  },
  primary: [
    {
      label: 'Matches',
      href: '/matches',
      children: [
        { label: 'Matches', href: '/matches', activePrefixes: ['/match'] },
        { label: 'Matchday', href: '/matchday' },
        { label: 'Stadium', href: '/about/stadium' },
      ],
    },
    {
      label: 'Squad',
      href: '/squad',
      children: [
        {
          label: 'Squad',
          href: '/squad',
          activePrefixes: ['/player', '/staff'],
        },
        { label: 'AB Academy', href: '/academy' },
      ],
    },
    {
      label: 'News',
      href: '/news',
      children: [
        { label: 'News', href: '/news' },
        { label: 'ABTV', href: '/abtv' },
      ],
    },
    {
      label: 'Tickets',
      href: '/tickets',
      children: [
        { label: 'Tickets', href: '/tickets' },
        { label: 'MyAB', href: '/myab' },
        { label: 'Hospitality', href: '/hospitality' },
      ],
    },
    {
      label: 'Community',
      href: '/community',
      children: [
        { label: 'Events', href: '/events' },
        { label: 'Locals by Locals', href: '/locals-by-locals' },
        { label: 'AB Abroad', href: '/ab-abroad' },
      ],
    },
    { label: 'Partners', href: '/partners' },
    {
      label: 'Club',
      href: '/about/history',
      children: [
        { label: 'History', href: '/about/history' },
        { label: 'Leadership', href: '/about/leadership' },
        { label: 'Media & Press', href: '/media' },
        { label: 'Contact', href: '/contact' },
      ],
    },
    { label: 'Shop', href: 'https://shop.ab.dk', external: true },
  ],
  login: 'MyAB login',
  myAccount: 'My Account',
  logout: 'Logout',
  openMenu: 'Open menu',
  closeMenu: 'Close menu',
  mainNav: 'Main navigation',
};

const configs: Record<string, NavConfig> = { da, en };

export function getNavConfig(locale: string): NavConfig {
  return configs[locale] ?? da;
}
