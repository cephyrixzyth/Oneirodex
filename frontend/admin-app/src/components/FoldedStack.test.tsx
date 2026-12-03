import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { StackedPage } from './Page'
import { HUB_LINKS, panelSlug } from './navConfig'
import { PANEL_SUMMARIES } from './panelSummaries'
import { getJson } from '../api/adminApi'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn() }))
vi.mock('./AdminPageActions', () => ({ AdminPageActions: () => null }))

beforeEach(() => window.localStorage.clear())
afterEach(() => vi.resetAllMocks())

const panels = [
  { id: 'scan-filters', label: 'Scan filters', element: <p>filters form</p> },
  { id: 'file-extensions', label: 'File extensions', element: <p>extensions form</p> },
]
const toggle = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) })

test('a folded header shows the panel state as chips', async () => {
  vi.mocked(getJson).mockImplementation(async (url: string) =>
    url === '/api/admin/scan-filters' ? { filters: [{}, {}, {}] } : [{}, {}],
  )
  render(<StackedPage title="Rules" panels={panels} />)
  expect(await screen.findByText('3 filters')).toBeInTheDocument()
  expect(await screen.findByText('2 extensions')).toBeInTheDocument()
  expect(screen.getByText('Folders and files a scan skips before matching')).toBeInTheDocument()
})

test('the page remembers the open panel, and a chip failure is silent', async () => {
  vi.mocked(getJson).mockRejectedValue(new Error('offline'))
  const { unmount } = render(<StackedPage title="Rules" panels={panels} />)
  expect(toggle('Scan filters')).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(toggle('File extensions'))
  expect(screen.getByText('extensions form')).toBeVisible()
  unmount()
  render(<StackedPage title="Rules" panels={panels} />)
  expect(toggle('File extensions')).toHaveAttribute('aria-expanded', 'true')
  expect(toggle('Scan filters')).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('3 filters')).toBeNull()
})

test('an old URL opens its own panel over the remembered one', () => {
  vi.mocked(getJson).mockResolvedValue({})
  window.localStorage.setItem('od-admin-open-panel:Rules', 'scan-filters')
  render(<StackedPage title="Rules" panels={panels} focus="file-extensions" />)
  expect(toggle('File extensions')).toHaveAttribute('aria-expanded', 'true')
})

test('a folded panel keeps its form after closing, so drafts survive', () => {
  vi.mocked(getJson).mockResolvedValue({})
  render(<StackedPage title="Rules" panels={panels} />)
  fireEvent.click(toggle('Scan filters'))
  expect(toggle('Scan filters')).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('filters form')).not.toBeVisible()
})

test('every folding panel has a header summary', () => {
  // Search-only aliases render inside another panel, so they never fold.
  const aliases = new Set(['Invite quotas', 'Challenge solver'])
  const stackedRows = [
    'Rules',
    'Access',
    'Community',
    'Messages',
    'Metadata',
    'Downloads',
    'Mail & SSO',
    'Plugins & AI',
  ]
  for (const links of Object.values(HUB_LINKS)) {
    for (const link of links) {
      if (!stackedRows.includes(link.label)) continue
      for (const panel of link.panels || []) {
        if (aliases.has(panel.label)) continue
        expect(
          PANEL_SUMMARIES[panelSlug(panel)]?.blurb,
          `${link.label} › ${panel.label}`,
        ).toBeTruthy()
      }
    }
  }
})
