export interface NavItem {
  href: string;
  key: string;
  icon: string;
}

export interface NavGroup {
  key: string;
  items: NavItem[];
}

/** The eighteen company pages, grouped the way an owner thinks about them. */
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

/** The personal workspace: the owner's own day, beside the company. */
export const PERSONAL_NAV: NavGroup[] = [
  {
    key: 'nav.group.today',
    items: [
      { href: '/me', key: 'nav.me.today', icon: 'grid' },
      { href: '/me/tasks', key: 'nav.me.tasks', icon: 'check' },
      { href: '/me/plan', key: 'nav.me.plan', icon: 'flow' },
    ],
  },
  {
    key: 'nav.group.life',
    items: [
      { href: '/me/study', key: 'nav.me.study', icon: 'book' },
      { href: '/me/money', key: 'nav.me.money', icon: 'coins' },
      { href: '/me/business', key: 'nav.me.business', icon: 'cart' },
    ],
  },
  {
    key: 'nav.group.yours',
    items: [
      { href: '/me/team', key: 'nav.me.team', icon: 'users' },
      { href: '/me/settings', key: 'nav.me.settings', icon: 'gear' },
    ],
  },
];

export type Workspace = 'company' | 'personal';

export function workspaceFor(path: string): Workspace {
  return path === '/me' || path.startsWith('/me/') ? 'personal' : 'company';
}
