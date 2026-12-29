import { tServer } from '@oneirodex/ui'
import { ADMIN_NAV, HUB_LINKS, findHubLink } from './navConfig'
import { SERVER_SETTING_GROUPS, SERVER_SETTING_HOMES } from './ServerSettingsPanel'
import { FEATURE_PREFERENCES, FEATURE_PREFERENCE_HOMES } from './FeaturePreferencesPanel'

/**
 * One flat, searchable index of every admin destination (GT-A7).
 *
 * The admin IA is not badly organised — UX-C1..C9 gave it seven sections,
 * grouped settings and per-section hubs. The gap is that none of it is
 * *searchable*: reaching SMTP settings requires knowing it lives under
 * Integrations rather than under Settings, and there are roughly sixty
 * destinations spread across sections, hubs and in-page tabs.
 *
 * Reorganising the menus again would not fix that — no tree puts "SMTP" in the
 * place every operator looks first. Search sidesteps the question entirely, and
 * the member app already proved the pattern with its ⌘K palette.
 *
 * Built entirely from navConfig rather than a parallel list, so a destination
 * added to a hub or a settings group becomes searchable with no extra step and
 * cannot silently fall out of the index.
 */

export interface AdminCommand {
  id: string
  href: string
  label: string
  section: string
  blurb?: string
  keywords: string
  /** Runs in place instead of opening a page. */
  action?: 'preferences' | 'menu-labels' | 'menu-hidden'
}

/** Things to do to the workspace itself, searchable beside the pages. */
const WORKSPACE_COMMANDS: AdminCommand[] = [
  {
    id: 'theme',
    href: '',
    label: 'Change theme',
    section: 'View',
    keywords: 'theme colors look icons preferences',
    action: 'preferences',
  },
  {
    id: 'menu-labels',
    href: '',
    label: 'Menu labels or icons',
    section: 'View · Ctrl+\\',
    keywords: 'collapse expand sidebar rail',
    action: 'menu-labels',
  },
  {
    id: 'menu-hidden',
    href: '',
    label: 'Hide or show the menu',
    section: 'View · Ctrl+Shift+\\',
    keywords: 'sidebar rail full width',
    action: 'menu-hidden',
  },
]

/**
 * Extra search terms for destinations whose label does not contain the word an
 * operator would actually type. Without these, searching "email" finds nothing
 * even though SMTP is exactly what was wanted.
 */
const KEYWORDS: Record<string, string> = {
  '/admin/smtp_settings': 'email mail outbound invite reset',
  '/admin/igdb_settings': 'metadata api credentials',
  '/admin/themes': 'colours colors appearance preset skin',
  '/admin/art_studio': 'artwork generation generate cover covers placeholder boxart stock marks',
  '/admin/dashboard': 'ops health status monitoring glance errors debugging log logs full-log',
  '/admin/new_server_settings': 'threads workers performance',
  '/admin/users': 'accounts members people',
  '/admin/whitelist': 'allowlist signup registration',
  '/admin/invites': 'invitation signup',
  '/admin/reference_sets': 'dat no-intro redump rom completeness',
  '/admin/emulator_profiles': 'webretro bios cores saves nostalgist nes',
  '/admin/remote_play': 'sunshine wolf moonlight streaming',
  '/admin/native_ports': 'recomp recompiled native port n64 pc',
  '/admin/plugins': 'export esde pegasus connector',
  '/admin/attract_mode_settings': 'idle screensaver trailer',
  '/admin/discovery_sections': 'shelves storefront curated',
  '/admin/statistics': 'stats metrics numbers',
  '/admin/support': 'issues reports inbox tickets',
  '/scan_management': 'scan jobs scanning folders',
  '/admin/storage': 'hardlink disk volume',
  '/admin/noctiflux': 'compress chd rvz convert unpack hellfiles file processing',
  '/admin/arr':
    'prowlarr jackett qbittorrent torrent indexer indexers torznab acquire flaresolverr cloudflare challenge solver',
  '/admin/chat_emoji': 'voice livekit lobby rooms community chat stoat matrix',
  '/admin/features':
    'modules process flags env malware clamav ambient lighting hyperion home assistant',
  '/admin/achievements': 'retroachievements cheevos',
  '/admin/ownership': 'stores steam gog epic psn xbox ownership sync',
  '/admin/images': 'image queue missing covers artwork picker',
}

/**
 * Names admin pages had before the regroup (admin regroup V1, 2026-12), each
 * pointing at where that page lives now. Operators search by the name they
 * remember; without these, "LiveKit voice" or "Ops glance" finds nothing.
 */
export const FORMER_PAGE_NAMES: Array<{ label: string; href: string }> = [
  { label: 'Ops glance', href: '/admin/dashboard' },
  { label: 'Statistics', href: '/admin/statistics' },
  { label: 'Admin help', href: '/admin/help' },
  { label: 'Downloads admin', href: '/admin/manage-downloads' },
  { label: 'Scan', href: '/libraries?scan=pick' },
  { label: 'Library tools', href: '/libraries' },
  { label: 'Scan jobs', href: '/scan_management?active_tab=jobs' },
  { label: 'Image queue', href: '/admin/images' },
  { label: 'Art & images', href: '/admin/art_studio' },
  { label: 'Server settings', href: '/admin/new_server_settings' },
  { label: 'Features', href: '/admin/features' },
  { label: 'Detail layout', href: '/admin/detail_layout' },
  { label: 'Discovery sections', href: '/admin/discovery_sections' },
  { label: 'Attract mode', href: '/admin/attract_mode_settings' },
  { label: 'Users & access', href: '/admin/users' },
  { label: 'Download requests', href: '/admin/manage-downloads' },
  { label: 'Unmatched folders', href: '/scan_management?active_tab=unmatched' },
  { label: 'Support inbox', href: '/admin/support' },
  { label: 'Store connections', href: '/admin/ownership' },
  { label: 'Meta / Quest', href: '/admin/igdb_settings#artwork' },
  { label: 'LiveKit voice', href: '/admin/chat_emoji#community' },
  { label: 'Arr module', href: '/admin/arr' },
  { label: 'Indexers', href: '/admin/arr' },
  { label: 'RetroAchievements', href: '/admin/achievements' },
]

/** "Connections · Metadata" for a href, from the rail row that owns it. */
function sectionFor(href: string): string {
  const [path, query = ''] = href.split('#')[0].split('?')
  const hit = findHubLink(path, query ? `?${query}` : '')
  if (!hit) return 'Admin'
  const section = ADMIN_NAV.find((item) => item.id === hit.sectionId)
  return `${tServer(section?.label || 'Admin')} · ${tServer(hit.link.label)}`
}

/** Normalise a href for dedupe: same page, different anchor, is one entry. */
function dedupeKey(href: string): string {
  return href.split('#')[0].split('?')[0]
}

export function buildAdminCommands(): AdminCommand[] {
  const seen = new Set<string>()
  const commands: AdminCommand[] = []

  function push({
    href,
    label,
    section,
    blurb,
  }: {
    href: string
    label: string
    section: string
    blurb?: string
  }) {
    if (!href || !label) return
    // Anchored links into a page already listed are kept only when they carry a
    // distinct label — otherwise the palette fills with near-duplicates.
    const key = `${dedupeKey(href)}::${label.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    commands.push({
      id: `${href}::${label}`,
      href,
      label,
      section,
      blurb,
      keywords: KEYWORDS[dedupeKey(href)] || '',
    })
  }

  for (const section of ADMIN_NAV) {
    push({ href: section.path, label: tServer(section.label), section: 'Sections' })
  }

  // Every rail page, then every panel stacked inside one — so a former page
  // ("Whitelist", "SMTP") is still one search away, and lands on its panel.
  for (const section of ADMIN_NAV) {
    for (const page of HUB_LINKS[section.id]) {
      push({ href: page.href, label: tServer(page.label), section: tServer(section.label) })
      for (const panel of page.panels || []) {
        push({
          href: panel.href,
          label: tServer(panel.label),
          section: `${tServer(section.label)} · ${tServer(page.label)}`,
        })
      }
    }
  }

  // Every server switch and household preference by its own label, on the
  // page that owns it — the switches moved off one long settings form, so
  // search is how an operator finds where "Show version" went.
  for (const group of SERVER_SETTING_GROUPS) {
    const href = SERVER_SETTING_HOMES[group.id]
    for (const field of group.fields) {
      push({ href, label: field.label, section: sectionFor(href), blurb: 'Setting' })
    }
  }
  for (const [key, label] of Object.entries(FEATURE_PREFERENCES)) {
    const href = FEATURE_PREFERENCE_HOMES[key as keyof typeof FEATURE_PREFERENCES]
    push({ href, label, section: sectionFor(href), blurb: 'Setting' })
  }

  for (const { label, href } of FORMER_PAGE_NAMES) {
    push({ href, label, section: sectionFor(href), blurb: `Former page, now ${sectionFor(href)}` })
  }

  return [...commands, ...WORKSPACE_COMMANDS]
}

/**
 * Rank commands against a query.
 *
 * Deliberately simple substring scoring rather than fuzzy matching: operators
 * type the name of the thing they want ("smtp", "logs", "themes"), and fuzzy
 * matching mostly buys false positives at this list size. Prefix beats
 * word-start beats substring beats keyword, so "user" puts Users above
 * "Manage users (classic)".
 */
export function scoreCommand(command: AdminCommand, query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 0

  const label = command.label.toLowerCase()
  if (label === q) return 100
  if (label.startsWith(q)) return 80
  if (new RegExp(`\\b${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(label)) return 60
  if (label.includes(q)) return 40
  if ((command.blurb || '').toLowerCase().includes(q)) return 20
  if (command.keywords.includes(q)) return 15
  if (command.section.toLowerCase().includes(q)) return 10
  const terms = q.split(/\s+/)
  const fields = [label, command.keywords, command.section, command.blurb || '']
    .join(' ')
    .toLowerCase()
  if (terms.length > 1 && terms.every((term) => fields.includes(term))) return 8
  return -1
}

export function filterAdminCommands(commands: AdminCommand[], query: string): AdminCommand[] {
  if (!query.trim()) return commands
  return commands
    .map((command) => ({ command, score: scoreCommand(command, query) }))
    .filter(({ score }) => score >= 0)
    .sort((a, b) => b.score - a.score || a.command.label.localeCompare(b.command.label))
    .map(({ command }) => command)
}
