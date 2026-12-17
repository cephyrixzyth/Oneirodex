/**
 * Admin navigation (regroup V1, 2026-12).
 *
 * Two levels only: the left rail lists seven sections, and each section folds
 * out its pages exactly like Users always did (caret heading, icon rows, the
 * whole rail still collapses to icons). The top bar carries the page title and
 * the page's own actions — never tabs. No page has tabs or sub-menus inside it:
 * a page that used to be several pages stacks them as titled panels
 * (StackedPage).
 */
export interface AdminNavSection {
  id: AdminSectionId
  path: string
  label: string
  icon: string
}

export type AdminSectionId =
  'dashboard' | 'libraries' | 'members' | 'experience' | 'play' | 'connections' | 'system'

export const ADMIN_NAV: AdminNavSection[] = [
  { id: 'dashboard', path: '/admin/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { id: 'libraries', path: '/libraries', label: 'Libraries', icon: 'libraries' },
  { id: 'members', path: '/admin/users', label: 'Members', icon: 'users' },
  { id: 'experience', path: '/admin/discovery_sections', label: 'Experience', icon: 'themes' },
  { id: 'play', path: '/admin/emulator_profiles', label: 'Play', icon: 'emulators' },
  { id: 'connections', path: '/admin/igdb_settings', label: 'Connections', icon: 'plugins' },
  { id: 'system', path: '/admin/new_server_settings', label: 'System', icon: 'system' },
]

/** A panel stacked inside a page, reachable by its old URL and by search. */
export interface HubPanel {
  href: string
  label: string
}

/** One rail page row. */
export interface HubLink {
  href: string
  label: string
  /**
   * Shorter rail text when `label` would repeat the section heading right
   * above it (Libraries › Libraries). Page titles keep `label`.
   */
  railLabel?: string
  icon: string
  /** Former pages now stacked inside this one (command palette + ownership). */
  panels?: HubPanel[]
  /**
   * Other URLs that render inside this row (ownership + highlight only, not
   * listed anywhere). A trailing `/*` also owns everything under that path.
   */
  match?: string[]
}

export const HUB_LINKS: Record<AdminSectionId, HubLink[]> = {
  dashboard: [
    {
      href: '/admin/dashboard',
      label: 'Health',
      icon: 'dashboard',
      match: ['/admin', '/admin/ops', '/admin/ops/*'],
    },
    { href: '/admin/statistics', label: 'Stats', icon: 'chart' },
    { href: '/admin/help', label: 'Admin help', icon: 'help' },
  ],
  libraries: [
    {
      href: '/libraries',
      label: 'Libraries',
      railLabel: 'All libraries',
      icon: 'libraries',
      panels: [
        { href: '/admin/library/add', label: 'Add one library' },
        { href: '/libraries#propose-leaf', label: 'Add many — scan a folder for libraries' },
        { href: '/libraries#import-leaf', label: 'Add many — import CSV / JSON' },
      ],
      match: ['/libraries/*', '/admin/library/*', '/scan_management', '/admin/scan-controls'],
    },
    {
      href: '/scan_management?active_tab=jobs',
      label: 'Activity',
      icon: 'activity',
      match: ['/admin/scan-jobs'],
    },
    {
      href: '/scan_management?active_tab=unmatched',
      label: 'Unmatched',
      icon: 'unmatched',
      panels: [
        { href: '/scan_management?active_tab=manual', label: 'Manual identify' },
        { href: '/scan_management?active_tab=mismatches', label: 'Suspected mismatches' },
        { href: '/scan_management?active_tab=organize_updates', label: 'Organize updates' },
      ],
      match: ['/admin/unmatched', '/scan_manual_folder', '/add_game_manual'],
    },
    {
      href: '/admin/images',
      label: 'Artwork',
      icon: 'art',
      match: ['/scan_management?active_tab=image_queue'],
    },
    {
      href: '/admin/edit_filters',
      label: 'Rules',
      icon: 'filter',
      panels: [
        { href: '/admin/edit_filters', label: 'Scan filters' },
        { href: '/admin/extensions', label: 'File extensions' },
        { href: '/admin/scan_match', label: 'Scan / match policy' },
        { href: '/admin/reference_sets', label: 'ROM reference sets' },
      ],
      match: [
        '/admin/filters/*',
        '/scan_management?active_tab=scan_filters',
        '/scan_management?active_tab=file_extensions',
      ],
    },
  ],
  members: [
    { href: '/admin/users', label: 'People', icon: 'users', match: ['/admin/users/*'] },
    {
      href: '/admin/invites',
      label: 'Access',
      icon: 'mail',
      panels: [
        { href: '/admin/invites', label: 'Invites' },
        { href: '/admin/manage_invites', label: 'Invite quotas' },
        { href: '/admin/whitelist', label: 'Whitelist' },
      ],
    },
    { href: '/admin/support', label: 'Support', icon: 'chat' },
    { href: '/admin/manage-downloads', label: 'Requests', icon: 'acquire' },
    {
      href: '/admin/chat_emoji',
      label: 'Community',
      icon: 'friends',
      panels: [
        { href: '/admin/chat_emoji', label: 'Chat emoji' },
        { href: '/admin/chat_emoji#community', label: 'Community chat' },
      ],
    },
  ],
  experience: [
    {
      href: '/admin/discovery_sections',
      label: 'Home',
      icon: 'content',
      match: ['/admin/content/*'],
    },
    { href: '/admin/detail_layout', label: 'Game page', icon: 'layout' },
    {
      href: '/admin/themes',
      label: 'Look',
      icon: 'themes',
      panels: [{ href: '/admin/themes', label: 'Themes' }],
      match: ['/admin/themes/*'],
    },
    {
      // Artwork generation (cover studio, stock packs, system marks). Its own
      // row so it can be found from the rail; it was folded under Look once
      // and went missing behind the theme list.
      href: '/admin/art_studio',
      label: 'Cover Art Studio',
      icon: 'art',
      panels: [
        { href: '/admin/art_studio#studio', label: 'Cover generator' },
        { href: '/admin/art_studio#stock', label: 'Backup & stock covers' },
        { href: '/admin/art_studio#marks', label: 'System marks' },
      ],
    },
    { href: '/admin/attract_mode_settings', label: 'Attract', icon: 'attract' },
    {
      href: '/admin/announcements',
      label: 'Messages',
      icon: 'news',
      panels: [
        { href: '/admin/announcements', label: 'Announcements' },
        { href: '/admin/newsletter', label: 'Newsletter' },
      ],
      match: ['/admin/newsletter/*'],
    },
  ],
  play: [
    { href: '/admin/emulator_profiles', label: 'Emulators', icon: 'emulators' },
    { href: '/admin/achievements', label: 'Achievements', icon: 'favorites' },
    { href: '/admin/remote_play', label: 'Remote play', icon: 'remote' },
    { href: '/admin/native_ports', label: 'Native ports', icon: 'emulators' },
  ],
  connections: [
    {
      href: '/admin/igdb_settings',
      label: 'Metadata',
      icon: 'metadata',
      panels: [
        { href: '/admin/igdb_settings', label: 'IGDB' },
        { href: '/admin/igdb_settings#artwork', label: 'Artwork & secondary' },
        { href: '/admin/igdb_settings#providers', label: 'Provider status' },
      ],
      match: ['/admin/integrations'],
    },
    { href: '/admin/ownership', label: 'Stores', icon: 'stores' },
    {
      href: '/admin/arr',
      label: 'Downloads',
      icon: 'acquire',
      panels: [
        { href: '/admin/arr', label: 'Arr module and indexers' },
        // Rendered inside the Arr panel; listed so search and old links find it.
        { href: '/admin/arr#challenge-solver', label: 'Challenge solver' },
        { href: '/admin/quality_profiles', label: 'Quality profiles' },
        { href: '/admin/storage', label: 'Storage / hardlinks' },
        { href: '/admin/noctiflux', label: 'Noctiflux' },
      ],
    },
    {
      href: '/admin/smtp_settings',
      label: 'Mail & SSO',
      icon: 'identity',
      panels: [
        { href: '/admin/smtp_settings', label: 'SMTP' },
        { href: '/admin/integrations/oidc', label: 'OIDC / SSO' },
      ],
    },
    {
      href: '/admin/plugins',
      label: 'Plugins & AI',
      icon: 'ai',
      panels: [
        { href: '/admin/plugins', label: 'Plugins & exports' },
        { href: '/admin/ai', label: 'AI assist' },
      ],
    },
  ],
  system: [
    {
      href: '/admin/new_server_settings',
      label: 'Server',
      icon: 'server',
      match: ['/admin/settings'],
    },
    { href: '/admin/features', label: 'Modules', icon: 'tools' },
    {
      href: '/admin/system/danger',
      label: 'Danger zone',
      icon: 'danger',
      match: ['/admin/system/danger/*'],
    },
  ],
}

function splitHref(href: string) {
  const [beforeHash] = href.split('#')
  const [rawPath, query = ''] = beforeHash.split('?')
  const prefix = rawPath.endsWith('/*')
  const path = (prefix ? rawPath.slice(0, -2) : rawPath).replace(/\/+$/, '') || '/'
  return { path, tab: new URLSearchParams(query).get('active_tab'), prefix }
}

function cleanPath(pathname: string) {
  return (pathname || '/').split('#')[0].split('?')[0].replace(/\/+$/, '') || '/'
}

/**
 * The rail row a location renders in, with its section — or null when no row
 * owns it. Three passes, most specific first: a matching `active_tab`, then an
 * exact path, then a `/*` prefix.
 */
export function findHubLink(
  pathname: string,
  search = '',
): { sectionId: AdminSectionId; link: HubLink } | null {
  const path = cleanPath(pathname)
  const tab = new URLSearchParams(search).get('active_tab')
  const rows = (Object.entries(HUB_LINKS) as [AdminSectionId, HubLink[]][]).flatMap(
    ([sectionId, links]) =>
      links.map((link) => ({
        sectionId,
        link,
        hrefs: [link.href, ...(link.panels || []).map((p) => p.href), ...(link.match || [])].map(
          splitHref,
        ),
      })),
  )
  const pick = (test: (h: ReturnType<typeof splitHref>) => boolean) => {
    const row = rows.find((r) => r.hrefs.some(test))
    return row ? { sectionId: row.sectionId, link: row.link } : null
  }
  return (
    (tab ? pick((h) => !h.prefix && h.path === path && h.tab === tab) : null) ||
    pick((h) => !h.prefix && h.path === path && h.tab === null) ||
    pick((h) => h.prefix && path.startsWith(`${h.path}/`)) ||
    null
  )
}

/**
 * Which top-level section a pathname belongs to (W27-A5). Derived from the
 * rail rows, so a page listed in a section cannot forget to register itself.
 * Callers pass raw hrefs too, so the query is read from the href when present.
 */
export function resolveNavSection(pathname: string, search = ''): AdminSectionId | null {
  const raw = pathname || '/'
  const query = search || (raw.includes('?') ? `?${raw.split('?')[1].split('#')[0]}` : '')
  return findHubLink(raw, query)?.sectionId || null
}

/** A section's rail rows. */
export function railDestinations(sectionId: string): HubLink[] {
  return HUB_LINKS[sectionId as AdminSectionId] || []
}

/** Which stacked panel an old URL names, for StackedPage `focus`. */
export function panelForPath(link: HubLink | undefined, pathname: string, hash = '') {
  if (!link?.panels) return undefined
  const path = cleanPath(pathname)
  const frag = hash.replace(/^#/, '')
  const hit =
    (frag && link.panels.find((p) => p.href === `${path}#${frag}`)) ||
    link.panels.find((p) => splitHref(p.href).path === path && !p.href.includes('#'))
  return hit ? panelSlug(hit) : undefined
}

/** Stable id for a stacked panel, from its label. */
export function panelSlug(panel: HubPanel) {
  return panel.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
