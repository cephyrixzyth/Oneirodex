import { describe, expect, it } from 'vitest'

import {
  FORMER_PAGE_NAMES,
  buildAdminCommands,
  filterAdminCommands,
  scoreCommand,
  type AdminCommand,
} from './adminCommands'
import { ADMIN_NAV, HUB_LINKS, findHubLink } from './navConfig'
import { SERVER_SETTING_GROUPS, SERVER_SETTING_HOMES } from './ServerSettingsPanel'
import { FEATURE_PREFERENCES, FEATURE_PREFERENCE_HOMES } from './FeaturePreferencesPanel'

/**
 * The palette's value depends entirely on being complete (GT-A7).
 *
 * A search box that silently omits a destination is worse than no search box:
 * the operator concludes the page does not exist. These assert the index is
 * derived from navConfig rather than drifting from it.
 */

describe('buildAdminCommands', () => {
  const commands = buildAdminCommands()
  const hrefs = new Set(commands.map((c) => c.href))

  it('indexes every top-nav section', () => {
    for (const link of ADMIN_NAV) {
      expect(hrefs.has(link.path)).toBe(true)
    }
  })

  it('indexes every stacked panel, so a former page is still one search away', () => {
    for (const links of Object.values(HUB_LINKS)) {
      for (const link of links) {
        for (const panel of link.panels || []) {
          expect(
            commands.some((c) => c.href === panel.href && c.label === panel.label),
            panel.label,
          ).toBe(true)
        }
      }
    }
  })

  it('indexes every hub link', () => {
    for (const links of Object.values(HUB_LINKS)) {
      for (const link of links) {
        expect(hrefs.has(link.href)).toBe(true)
      }
    }
  })

  it('gives every entry a section heading and a stable id', () => {
    const ids = new Set()
    for (const command of commands) {
      expect(command.section).toBeTruthy()
      expect(command.label).toBeTruthy()
      expect(ids.has(command.id)).toBe(false)
      ids.add(command.id)
    }
  })
})

describe('filterAdminCommands', () => {
  const commands = buildAdminCommands()

  it('returns everything for an empty query', () => {
    expect(filterAdminCommands(commands, '   ')).toHaveLength(commands.length)
  })

  it('finds SMTP by the word an operator actually types', () => {
    // The whole reason KEYWORDS exists: nothing in the label says "email".
    const labels = filterAdminCommands(commands, 'email').map((c) => c.label)
    expect(labels.some((l) => /smtp/i.test(l))).toBe(true)
  })

  it.each([
    ['themes', /theme/i],
    ['logs', /health/i],
    ['invites', /invite/i],
    ['moonlight', /remote play/i],
    ['prowlarr', /arr|acquire/i],
    ['no-intro', /reference set/i],
    ['nostalgist', /emulator/i],
  ])('finds a destination for %s', (query, expected) => {
    const results = filterAdminCommands(commands, query)
    expect(results.length).toBeGreaterThan(0)
    expect(results.some((c) => expected.test(c.label))).toBe(true)
  })

  it('ranks an exact label above a substring match', () => {
    const results = filterAdminCommands(commands, 'whitelist')
    expect(results[0].label).toBe('Whitelist')
  })

  it('returns nothing for a query that matches nothing', () => {
    expect(filterAdminCommands(commands, 'zzzznotathing')).toEqual([])
  })
})

describe('scoreCommand', () => {
  const command: AdminCommand = {
    id: 'smtp',
    href: '/admin/settings#smtp',
    label: 'SMTP',
    section: 'Integrations',
    blurb: 'Outbound mail.',
    keywords: 'email mail',
  }

  it('scores exact above prefix above keyword', () => {
    // scoreCommand reads label / section / blurb / keywords only; id and href are routing.
    expect(scoreCommand(command, 'smtp')).toBeGreaterThan(scoreCommand(command, 'mail'))
    expect(scoreCommand(command, 'email')).toBeGreaterThan(0)
    expect(scoreCommand(command, 'nope')).toBe(-1)
  })
})

describe('findability after the regroup', () => {
  const commands = buildAdminCommands()
  const top = (query: string) => filterAdminCommands(commands, query)[0]

  it('finds every server switch and household preference by its own label', () => {
    for (const group of SERVER_SETTING_GROUPS) {
      for (const field of group.fields) {
        expect(top(field.label)?.href, field.label).toBe(SERVER_SETTING_HOMES[group.id])
      }
    }
    for (const [key, label] of Object.entries(FEATURE_PREFERENCES)) {
      expect(top(label)?.href, label).toBe(
        FEATURE_PREFERENCE_HOMES[key as keyof typeof FEATURE_PREFERENCES],
      )
    }
  })

  it('finds every pre-regroup page by its old name, on a page the rail owns', () => {
    for (const { label, href } of FORMER_PAGE_NAMES) {
      const hit = top(label)
      expect(hit, label).toBeTruthy()
      const [path, query = ''] = hit.href.split('#')[0].split('?')
      expect(findHubLink(path, query ? `?${query}` : ''), `${label} → ${href}`).not.toBeNull()
    }
  })

  it.each([
    ['challenge solver', '/admin/arr#challenge-solver'],
    ['flaresolverr', '/admin/arr'],
    ['household voice', '/admin/chat_emoji#community'],
    ['meta quest', '/admin/igdb_settings#artwork'],
    ['show version', '/admin/themes'],
    ['play status', '/admin/detail_layout'],
  ])('"%s" leads to %s', (query, href) => {
    expect(top(query)?.href).toBe(href)
  })
})
