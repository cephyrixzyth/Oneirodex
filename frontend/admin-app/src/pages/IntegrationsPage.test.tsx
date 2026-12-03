import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { getJson } from '../api/adminApi'
import { IntegrationsPage } from './IntegrationsPage'
import { ProviderInventoryPanel } from '../components/ProviderInventoryPanel'
vi.mock('../api/adminApi', () => ({ getJson: vi.fn() }))

function CurrentRoute() {
  const { pathname, hash } = useLocation()
  return (
    <output data-testid="current-route">
      {pathname}
      {hash}
    </output>
  )
}

function openOldHub(at: string) {
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/admin/integrations" element={<IntegrationsPage />} />
        <Route path="*" element={null} />
      </Routes>
      <CurrentRoute />
    </MemoryRouter>,
  )
  return screen.getByTestId('current-route')
}

test.each([
  ['/admin/integrations', '/admin/igdb_settings'],
  ['/admin/integrations#oidc', '/admin/integrations/oidc'],
  ['/admin/integrations#steamgriddb', '/admin/igdb_settings#artwork'],
  ['/admin/integrations#community', '/admin/chat_emoji#community'],
  ['/admin/integrations#notify', '/admin/igdb_settings#providers'],
])('the retired hub sends %s to %s', (from, to) => {
  expect(openOldHub(from)).toHaveTextContent(to)
})

test('internal provider links use router navigation; external ones stay external', async () => {
  vi.mocked(getJson).mockResolvedValue({
    integrations: [
      {
        id: 'internal-provider',
        name: 'Internal provider',
        category: 'metadata',
        settings_href: '/admin/igdb_settings',
      },
      {
        id: 'legacy-anchor',
        name: 'Legacy anchor provider',
        category: 'artwork',
        admin_href: '/admin/integrations#giantbomb',
      },
      {
        id: 'external-docs',
        name: 'External provider docs',
        category: 'metadata',
        admin_href: 'https://example.test/provider',
      },
    ],
    count: 3,
  })
  render(
    <MemoryRouter initialEntries={['/admin/igdb_settings#providers']}>
      <ProviderInventoryPanel />
      <CurrentRoute />
    </MemoryRouter>,
  )
  const currentRoute = screen.getByTestId('current-route')
  expect(await screen.findByRole('link', { name: 'Legacy anchor provider' })).toHaveAttribute(
    'href',
    '/admin/igdb_settings#artwork',
  )
  fireEvent.click(screen.getByRole('link', { name: /Internal provider/ }))
  await waitFor(() => expect(currentRoute).toHaveTextContent(/^\/admin\/igdb_settings$/))
  expect(screen.getByRole('link', { name: 'External provider docs' })).toHaveAttribute(
    'href',
    'https://example.test/provider',
  )
})

test('provider inventory offers Retry and displays refreshed rows', async () => {
  let inventoryCalls = 0
  vi.mocked(getJson).mockImplementation(async () => {
    inventoryCalls += 1
    if (inventoryCalls === 1) throw new Error('Offline')
    return {
      integrations: [
        { id: 'fixture', name: 'Review provider', category: 'metadata', status: 'available' },
      ],
      count: 1,
    }
  })
  render(
    <MemoryRouter>
      <ProviderInventoryPanel />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Retry provider inventory' }))
  expect(await screen.findByText('Review provider')).toBeInTheDocument()
  await waitFor(() => expect(inventoryCalls).toBe(2))
})
