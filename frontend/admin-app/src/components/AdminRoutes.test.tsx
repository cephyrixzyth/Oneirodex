import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { AdminRoutes } from './AdminRoutes'

/**
 * PR-4 (c): the explicit route table must render, for every path, the same page
 * the old `resolveAdminPage` → `renderAdminKind` switch returned. This is the
 * "no URL changed" guard — one row per branch of the old switch.
 */

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

function mountAt(path: any) {
  // Pages fire data fetches on mount; a generic empty-OK stub keeps them from
  // throwing while we assert on the synchronous <h1>.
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

function LocationProbe() {
  const location = useLocation()
  return (
    <output data-testid="current-location">
      {location.pathname}
      {location.search}
      {location.state?.linkSuccess || ''}
    </output>
  )
}

const CASES = [
  ['/admin', 'Health'],
  ['/admin/dashboard', 'Health'],
  ['/admin/support', 'Support inbox'],
  ['/admin/help', 'Admin help'],
  ['/admin/invites', 'Access'],
  ['/admin/whitelist', 'Access'],
  ['/admin/manage_invites', 'Access'],
  ['/admin/settings', 'Server'],
  ['/admin/storage', 'Downloads'],
  ['/admin/smtp_settings', 'Mail & SSO'],
  ['/admin/integrations/oidc', 'Mail & SSO'],
  ['/admin/scan_match', 'Rules'],
  ['/admin/reference_sets', 'Rules'],
  ['/admin/edit_filters', 'Rules'],
  ['/admin/remote_play', 'Remote play'],
  ['/admin/native_ports', 'Native ports'],
  ['/admin/quality_profiles', 'Downloads'],
  ['/admin/noctiflux', 'Downloads'],
  ['/admin/announcements', 'Messages'],
  ['/admin/newsletter', 'Messages'],
  ['/admin/integrations', 'Metadata'],
  ['/admin/igdb_settings', 'Metadata'],
  ['/admin/chat_emoji', 'Community'],
  ['/admin/achievements', 'Achievements'],
  // The old Scanning page is the scan drawer on the Libraries table now.
  ['/admin/scan-controls', 'Libraries'],
  ['/add_game_manual', 'Identify game'],
  ['/game_edit/123e4567-e89b-12d3-a456-426614174000', 'Edit game entry'],
  ['/edit_game_images/123e4567-e89b-12d3-a456-426614174000', 'Library · Artwork Edit Images'],
  ['/admin/unmatched', 'Unmatched folders'],
  ['/admin/themes/readme', 'Creating Your Own Theme'],
  ['/admin/art_studio', 'Cover Art Studio'],
  ['/admin/images', 'Art & images'],
  ['/admin/extensions', 'Rules'],
  ['/admin/ops', 'Health'],
  ['/admin/ops/history', 'Health'],
  // libraries family — preserve the legacy direct-add entry point
  ['/libraries', 'Libraries'],
  ['/admin/library/add', 'Create library'],
  ['/admin/library/edit/123e4567-e89b-12d3-a456-426614174000', 'Edit library'],
  ['/libraries/legacy', 'Libraries & scans'],
  ['/admin/library/tools', 'Libraries & scans'],
  ['/scan_management?active_tab=auto', 'Libraries'],
  ['/scan_management?active_tab=tools', 'Libraries'],
  ['/scan_management?active_tab=manual', 'Manual identify'],
  ['/scan_manual_folder', 'Manual identify'],
  ['/scan_management?active_tab=unmatched', 'Unmatched folders'],
  ['/scan_management?active_tab=scan_filters', 'Rules'],
  ['/scan_management?active_tab=file_extensions', 'Rules'],
  ['/admin/ai', 'Plugins & AI'],
  ['/admin/arr', 'Downloads'],
  ['/admin/detail_layout', 'Detail layout'], // React body since H-D.5; same h1 as the card
  // unknown admin path -> the old switch default
  ['/admin/something-unrouted', 'Admin'],
]

describe('AdminRoutes path -> page', () => {
  test.each(CASES)('%s renders "%s"', (path, heading) => {
    mountAt(path)
    expect(screen.getByRole('heading', { name: heading, level: 1 })).toBeInTheDocument()
  })

  test('a combined page folds its former pages into panels, not tabs', () => {
    mountAt('/admin/extensions')
    expect(screen.getByRole('heading', { name: 'Rules', level: 1 })).toBeInTheDocument()
    const toggle = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })
    // The old URL opens its own panel; the others stay folded to one line.
    expect(toggle('File extensions')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('heading', { name: 'File Extensions', level: 2 })).toBeInTheDocument()
    for (const name of ['Scan filters', 'Scan / match policy', 'ROM reference sets']) {
      expect(toggle(name)).toHaveAttribute('aria-expanded', 'false')
    }
    // Opening another panel closes the first: one open at a time.
    fireEvent.click(toggle('Scan filters'))
    expect(toggle('Scan filters')).toHaveAttribute('aria-expanded', 'true')
    expect(toggle('File extensions')).toHaveAttribute('aria-expanded', 'false')
    expect(
      screen.getByRole('heading', { name: 'Game scanning filters', level: 2 }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  })

  test('the old Scanning page opens the scan drawer on the Libraries table', () => {
    render(
      <MemoryRouter initialEntries={['/scan_management?active_tab=auto&library_uuid=lib-1']}>
        <AdminRoutes />
        <LocationProbe />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('current-location')).toHaveTextContent('/libraries?scan=lib-1')
  })

  test('manual identify is its own Review view without the scan options', () => {
    mountAt('/scan_management?active_tab=manual')
    expect(screen.getByRole('heading', { name: 'Manual identify', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Manual identify', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'List games to identify' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Automatic scan' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start scan' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Repeat schedule')).not.toBeInTheDocument()
  })

  test('legacy scan jobs deep link opens the dedicated full-history page', async () => {
    mountAt('/scan_management?active_tab=jobs#scan-jobs')
    expect(await screen.findByRole('heading', { name: 'Scan jobs', level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Automatic scan' })).not.toBeInTheDocument()
  })

  test('scan jobs stays in the scan management route', async () => {
    render(
      <MemoryRouter initialEntries={['/scan_management?active_tab=jobs']}>
        <AdminRoutes />
        <LocationProbe />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Scan jobs', level: 1 })).toBeInTheDocument()
    expect(screen.getByTestId('current-location')).toHaveTextContent(
      '/scan_management?active_tab=jobs',
    )
    expect(screen.queryByRole('heading', { name: 'Automatic scan' })).not.toBeInTheDocument()
  })

  test('/admin/scan-jobs remains a compatibility redirect', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => [],
      text: async () => '',
    })) as unknown as typeof globalThis.fetch
    render(
      <MemoryRouter initialEntries={['/admin/scan-jobs']}>
        <AdminRoutes />
        <LocationProbe />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Scan jobs', level: 1 })).toBeInTheDocument()
    expect(screen.getByTestId('current-location')).toHaveTextContent(
      '/scan_management?active_tab=jobs',
    )
    expect(screen.queryByRole('heading', { name: 'Automatic scan' })).not.toBeInTheDocument()
  })

  test('/admin/library/add opens the create form directly', () => {
    mountAt('/admin/library/add')
    expect(screen.getByRole('heading', { name: 'Add one library', level: 2 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to libraries' })).toHaveAttribute(
      'href',
      '/libraries',
    )
    expect(screen.getByRole('button', { name: 'Create library' })).toBeInTheDocument()
  })

  test('catch-all lede matches the old switch default', () => {
    mountAt('/admin/nope')
    expect(screen.getByText('Pick a section from the rail on the left.')).toBeInTheDocument()
  })

  test('scan-management unmatched route keeps its URL and uses the paginated scan table', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => [],
      text: async () => '',
    })) as unknown as typeof globalThis.fetch
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/scan_management',
            search: '?active_tab=unmatched',
            state: { linkSuccess: 'link completed' },
          },
        ]}
      >
        <AdminRoutes />
        <LocationProbe />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Unmatched folders' })).toBeInTheDocument()
    expect(screen.getByTestId('current-location')).toHaveTextContent(
      '/scan_management?active_tab=unmatched',
    )
    expect(await screen.findByText('link completed')).toBeInTheDocument()
    expect(screen.queryByText('Dupe glance')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Unmatched folder filters and results')).toBeInTheDocument()
  })

  test('legacy unmatched URL redirects into the single scan-management page', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => [],
      text: async () => '',
    })) as unknown as typeof globalThis.fetch
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/admin/unmatched',
            state: { linkSuccess: 'linked through the legacy URL' },
          },
        ]}
      >
        <AdminRoutes />
        <LocationProbe />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Unmatched folders' })).toBeInTheDocument()
    expect(screen.getByTestId('current-location')).toHaveTextContent(
      '/scan_management?active_tab=unmatched',
    )
    expect(screen.queryByText('Dupe glance')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Unmatched folder filters and results')).toBeInTheDocument()
    expect(await screen.findByText('linked through the legacy URL')).toBeInTheDocument()
  })

  test('Admin Help opens the operator guide and keeps internal navigation in the admin shell', () => {
    mountAt('/admin/help')
    expect(screen.getByRole('heading', { name: 'Oneirodex Administrator Guide' })).toBeVisible()
    expect(screen.queryByText(/Confirm that the worker is idle/)).toBeNull()
    const maintenance = screen.getByRole('button', {
      name: 'System maintenance and troubleshooting',
    })
    fireEvent.click(maintenance)
    expect(maintenance).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/Confirm that the worker is idle/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'member help guide' })).toHaveAttribute('href', '/help')
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByText(/Confirm that the worker is idle/)).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: 'Open libraries and scans' }))
    expect(screen.getByRole('heading', { name: 'Libraries', level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Libraries and scans/i })).toBeNull()
  })
})
