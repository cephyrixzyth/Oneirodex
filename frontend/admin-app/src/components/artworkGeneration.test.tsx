import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { AdminRoutes } from './AdminRoutes'
import { buildAdminCommands, filterAdminCommands } from './adminCommands'
import { HUB_LINKS } from './navConfig'

/**
 * Artwork generation (Art studio) went missing once: the admin regroup folded
 * it under Experience › Look, below the whole theme list, and nobody could
 * find it. These pin it to its own rail row and to a working page, so a later
 * regroup cannot hide it again without a test failing.
 */

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

function mountAt(path: string) {
  globalThis.fetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({}),
    text: async () => '',
  })) as unknown as typeof globalThis.fetch
  render(
    <MemoryRouter initialEntries={[path]}>
      <AdminRoutes />
    </MemoryRouter>,
  )
}

describe('artwork generation stays reachable', () => {
  test('Art studio is its own rail row under Experience', () => {
    const row = HUB_LINKS.experience.find((link) => link.href === '/admin/art_studio')
    expect(row?.label).toBe('Cover Art Studio')
  })

  test('no other rail row swallows Art studio as a stacked panel', () => {
    for (const links of Object.values(HUB_LINKS)) {
      for (const link of links) {
        if (link.href === '/admin/art_studio') continue
        const nested = (link.panels || []).some((p) => p.href.startsWith('/admin/art_studio'))
        expect(nested, link.label).toBe(false)
      }
    }
  })

  test('/admin/art_studio opens the generator itself', () => {
    mountAt('/admin/art_studio')
    expect(screen.getByRole('heading', { name: 'Cover Art Studio', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Backup & stock', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'System marks', level: 2 })).toBeInTheDocument()
  })

  test.each(['artwork generation', 'generate cover', 'art studio'])(
    'searching "%s" finds Art studio',
    (query) => {
      const hits = filterAdminCommands(buildAdminCommands(), query)
      expect(hits.some((hit) => hit.href.startsWith('/admin/art_studio'))).toBe(true)
    },
  )
})
