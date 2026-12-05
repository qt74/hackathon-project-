export interface NavItem {
  href: string;
  key: string;
  icon: string;
}

export interface NavGroup {
  key: string;
  items: NavItem[];
}

/** The eighteen pages, grouped the way an owner thinks about them. */
export const NAV: NavGroup[] = [
  {
    key: 'nav.group.command',
    items: [
      { href: '/command', key: 'nav.command', icon: 'grid' },
      { href: '/org', key: 'nav.org', icon: 'network' },
      { href: '/agents', key: 'nav.agents', icon: 'users' },
      { href: '/performance', key: 'nav.performance', icon: 'chart' },
    ],
  },
  {
    key: 'nav.group.growth',
    items: [
      { href: '/competitors', key: 'nav.competitors', icon: 'target' },
      { href: '/content', key: 'nav.content', icon: 'sparkle' },
      { href: '/campaigns', key: 'nav.campaigns', icon: 'megaphone' },
      { href: '/sales', key: 'nav.sales', icon: 'cart' },
    ],
  },
  {
    key: 'nav.group.operate',
    items: [
      { href: '/operations', key: 'nav.operations', icon: 'box' },
      { href: '/finance', key: 'nav.finance', icon: 'coins' },
      { href: '/improvement', key: 'nav.improvement', icon: 'arrow-up' },
      { href: '/workflows', key: 'nav.workflows', icon: 'flow' },
    ],
  },
  {
    key: 'nav.group.govern',
    items: [
      { href: '/approvals', key: 'nav.approvals', icon: 'check' },
      { href: '/memory', key: 'nav.memory', icon: 'book' },
      { href: '/integrations', key: 'nav.integrations', icon: 'plug' },
      { href: '/reports', key: 'nav.reports', icon: 'file' },
      { href: '/activity', key: 'nav.activity', icon: 'pulse' },
      { href: '/settings', key: 'nav.settings', icon: 'gear' },
    ],
  },
];
