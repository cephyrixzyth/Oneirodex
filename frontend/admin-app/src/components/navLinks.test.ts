import { describe, expect, test } from 'vitest'

import {
  ADMIN_NAV,
  HUB_LINKS,
  findHubLink,
  panelForPath,
  panelSlug,
  railDestinations,
  resolveNavSection,
} from './navConfig'
import { integrationsHome } from '../pages/IntegrationsPage'

/**
 * Admin regroup V1: seven rail sections, each folding out its pages like Users.
 * Nothing else navigates — no top-bar tabs, no tabs inside a page — so the
 * rail rows must own every admin URL, old ones included.
 */
describe('rail shape', () => {
  test('seven sections, in order', () => {
    expect(ADMIN_NAV.map((section) => section.label)).toEqual([
      'Dashboard',
      'Libraries',
      'Members',
      'Experience',
      'Play',
      'Connections',
      'System',
    ])
  })

  // Five pages per section, except Experience, which carries Art studio as a
  // sixth row so artwork generation is visible in the rail.
  const MAX_PAGES: Partial<Record<string, number>> = { experience: 6 }

  test('every section has between one and five pages (Experience six)', () => {
    for (const section of ADMIN_NAV) {
      const pages = railDestinations(section.id)
      expect(pages.length, section.id).toBeGreaterThan(0)
      expect(pages.length, section.id).toBeLessThanOrEqual(MAX_PAGES[section.id] ?? 5)
    }
  })

  test('the Admin help row opens the operator guide', () => {
    const help = railDestinations('dashboard').find((page) => page.label === 'Admin help')
    expect(help?.href).toBe('/admin/help')
    // An old /admin/help bookmark still highlights the Help row.
    expect(findHubLink('/admin/help')?.link).toBe(help)
  })

  test('a section opens on its first page', () => {
    for (const section of ADMIN_NAV) {
      expect(section.path, section.id).toBe(HUB_LINKS[section.id][0].href.split('?')[0])
    }
  })

  test('no page is listed twice', () => {
    const hrefs = Object.values(HUB_LINKS).flatMap((links) => links.map((link) => link.href))
    expect(hrefs.filter((href, i) => hrefs.indexOf(href) !== i)).toEqual([])
  })
})

describe('every URL lands on exactly one rail row', () => {
  test('each page and each stacked panel resolves to its own row', () => {
    for (const [sectionId, links] of Object.entries(HUB_LINKS)) {
      for (const link of links) {
        for (const href of [link.href, ...(link.panels || []).map((panel) => panel.href)]) {
          const [path, search = ''] = href.split('#')[0].split('?')
          const hit = findHubLink(path, search ? `?${search}` : '')
          expect(hit?.sectionId, href).toBe(sectionId)
          expect(hit?.link.label, href).toBe(link.label)
        }
      }
    }
  })

  test.each([
    ['/admin', '', 'dashboard', 'Health'],
    ['/admin/ops', '', 'dashboard', 'Health'],
    ['/admin/ops/history', '', 'dashboard', 'Health'],
    ['/libraries', '', 'libraries', 'Libraries'],
    ['/admin/library/edit/abc', '', 'libraries', 'Libraries'],
    ['/scan_management', '', 'libraries', 'Libraries'],
    ['/scan_management', '?active_tab=tools', 'libraries', 'Libraries'],
    ['/scan_management', '?active_tab=jobs', 'libraries', 'Activity'],
    ['/admin/scan-jobs', '', 'libraries', 'Activity'],
    ['/scan_management', '?active_tab=manual', 'libraries', 'Unmatched'],
    ['/admin/unmatched', '', 'libraries', 'Unmatched'],
    ['/scan_management', '?active_tab=image_queue', 'libraries', 'Artwork'],
    ['/admin/extensions', '', 'libraries', 'Rules'],
    ['/admin/reference_sets', '', 'libraries', 'Rules'],
    ['/scan_management', '?active_tab=file_extensions', 'libraries', 'Rules'],
    ['/admin/whitelist', '', 'members', 'Access'],
    ['/admin/manage_invites', '', 'members', 'Access'],
    ['/admin/art_studio', '', 'experience', 'Cover Art Studio'],
    ['/admin/themes/readme', '', 'experience', 'Look'],
    ['/admin/newsletter/42', '', 'experience', 'Messages'],
    ['/admin/content/anything', '', 'experience', 'Home'],
    ['/admin/achievements', '', 'play', 'Achievements'],
    ['/admin/integrations', '', 'connections', 'Metadata'],
    ['/admin/integrations/oidc', '', 'connections', 'Mail & SSO'],
    ['/admin/storage', '', 'connections', 'Downloads'],
    ['/admin/ai', '', 'connections', 'Plugins & AI'],
    ['/admin/settings', '', 'system', 'Server'],
    ['/admin/features', '', 'system', 'Modules'],
  ])('%s%s is %s › %s', (pathname, search, sectionId, label) => {
    const hit = findHubLink(pathname, search)
    expect(hit?.sectionId).toBe(sectionId)
    expect(hit?.link.label).toBe(label)
  })

  test('raw hrefs resolve by their own query and fragment', () => {
    expect(resolveNavSection('/scan_management?active_tab=jobs')).toBe('libraries')
    expect(resolveNavSection('/admin/integrations#oidc')).toBe('connections')
    expect(resolveNavSection('/nowhere')).toBeNull()
  })
})

describe('stacked panels', () => {
  const rules = HUB_LINKS.libraries.find((link) => link.label === 'Rules')

  test('an old URL names the panel to scroll to', () => {
    expect(panelForPath(rules, '/admin/extensions')).toBe('file-extensions')
    expect(panelForPath(rules, '/admin/reference_sets')).toBe('rom-reference-sets')
    const community = HUB_LINKS.members.find((link) => link.label === 'Community')
    expect(panelForPath(community, '/admin/chat_emoji', '#community')).toBe('community-chat')
  })

  test('panel ids are stable slugs', () => {
    expect(panelSlug({ href: '', label: 'Scan / match policy' })).toBe('scan-match-policy')
  })
})

describe('retired Integrations hub links', () => {
  test.each([
    ['', '/admin/igdb_settings'],
    ['#artwork', '/admin/igdb_settings#artwork'],
    // The Meta Quest store search switch is on Metadata, not Stores.
    ['#meta_quest', '/admin/igdb_settings#artwork'],
    ['#indexers', '/admin/arr'],
    ['#community', '/admin/chat_emoji#community'],
    ['#oidc', '/admin/integrations/oidc'],
  ])('%s lands on %s', (hash, home) => {
    expect(integrationsHome(hash)).toBe(home)
    // …and the destination is a real rail row.
    expect(findHubLink(home.split('#')[0])).not.toBeNull()
  })
})

describe('rail rows under an expanded section', () => {
  test('never repeat the section heading right above them', () => {
    for (const section of ADMIN_NAV) {
      for (const page of railDestinations(section.id)) {
        expect(page.railLabel || page.label).not.toBe(section.label)
      }
    }
  })
})
