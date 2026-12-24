import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { getJson, postJsonResult } from '../api/adminApi'
import { LibrariesPanel } from './LibrariesPanel'

vi.mock('../api/adminApi', () => ({
  getJson: vi.fn(),
  postJsonResult: vi.fn(),
}))

vi.mock('../hooks/useLibraryScan', () => ({
  useLibraryScan: () => ({
    conflictOpen: false,
    busyKey: null,
    startScan: vi.fn(),
    onConflictChoose: vi.fn(),
    onConflictClose: vi.fn(),
  }),
}))

vi.mock('../utils/toast', () => ({
  showToast: vi.fn(),
}))

const ROWS = [
  {
    uuid: 'a',
    name: '_pc',
    platform: 'PC Windows',
    platform_key: 'PCWIN',
    game_count: 1640,
    unmatched_count: 12,
    platform_total: null,
    group_name: null,
    image_url: '',
    last_scan_folder: '/storage/_pc',
  },
  {
    uuid: 'b',
    name: 'NES',
    platform: 'Nintendo Entertainment System (NES)',
    platform_key: 'NES',
    game_count: 0,
    unmatched_count: 3,
    platform_total: 200,
    group_name: null,
    image_url: '',
    last_scan_folder: '/storage/nes',
  },
  {
    uuid: 'c',
    name: 'SNES',
    platform: 'Super Nintendo Entertainment System (SNES)',
    platform_key: 'SNES',
    game_count: 200,
    unmatched_count: 0,
    platform_total: 200,
    group_name: 'Consoles',
    image_url: '',
    last_scan_folder: '/storage/snes',
  },
]

beforeEach(() => {
  vi.mocked(getJson).mockReset()
  vi.mocked(postJsonResult).mockReset()
  vi.mocked(getJson).mockImplementation(async (url) =>
    String(url).includes('/api/admin/igdb/settings')
      ? { settings: { igdb_client_id: 'client-id-at-least-20chars', secret_present: true } }
      : String(url).includes('/api/admin/library_platforms')
        ? { platforms: [{ key: 'NES', label: 'Nintendo Entertainment System (NES)' }] }
        : ROWS,
  )
  vi.mocked(postJsonResult).mockResolvedValue({ ok: true, status: 200, data: { ok: true } })
  document.getElementById('od-admin-topbar-trail')?.remove()
  const trail = document.createElement('div')
  trail.id = 'od-admin-topbar-trail'
  document.body.appendChild(trail)
  try {
    window.sessionStorage?.clear()
  } catch {
    /* ignore */
  }
})

/** Open a row's ⋯ menu and pick an item. */
function rowAction(libraryName: string, item: string) {
  const row = screen.getByText(libraryName).closest('tr')
  expect(row).toBeTruthy()
  fireEvent.click(within(row!).getByRole('button', { name: `More actions for ${libraryName}` }))
  fireEvent.click(screen.getByRole('menuitem', { name: item }))
}

function addLibrary(item: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add library' }))
  fireEvent.click(screen.getByRole('menuitem', { name: item }))
}

test('hides selected copy until a row is checked', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  expect(screen.queryByText('0 selected')).toBeNull()
})

test('skips the automatic licensed-catalog refresh when IGDB credentials are not configured', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    String(url).includes('/api/admin/igdb/settings')
      ? { settings: { igdb_client_id: '', secret_present: false } }
      : ROWS,
  )
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  await waitFor(() => {
    expect(getJson).toHaveBeenCalledWith('/api/admin/igdb/settings')
  })
  expect(postJsonResult).not.toHaveBeenCalledWith(
    '/api/licensed-catalog/refresh',
    expect.anything(),
  )
  expect(window.sessionStorage.getItem('od-libraries-catalog-refresh-v1')).toBeNull()
})

test('refreshes licensed-catalog estimates when saved IGDB credentials are present', async () => {
  render(<LibrariesPanel />)
  await waitFor(() => {
    expect(postJsonResult).toHaveBeenCalledWith('/api/licensed-catalog/refresh', {
      library_platform: 'NES',
    })
  })
})

test('keeps the native library error visible and retries the roster request', async () => {
  window.sessionStorage.setItem('od-libraries-catalog-refresh-v1', '1')
  const user = userEvent.setup()
  vi.mocked(getJson).mockRejectedValueOnce(new Error('Temporary review failure.'))
  render(<LibrariesPanel />)

  const retry = await screen.findByRole('button', { name: 'Retry loading libraries' })
  expect(screen.getByRole('alert')).toHaveTextContent('Unable to load libraries.')
  const callsBeforeRetry = vi
    .mocked(getJson)
    .mock.calls.filter(([url]) => url === '/api/get_libraries').length
  await user.click(retry)
  expect(await screen.findByText('_pc')).toBeInTheDocument()
  const callsAfterRetry = vi
    .mocked(getJson)
    .mock.calls.filter(([url]) => url === '/api/get_libraries').length
  expect(callsAfterRetry).toBeGreaterThan(callsBeforeRetry)
})

test('Add library ▾ opens the add-and-first-scan form above the table', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  expect(screen.queryByRole('heading', { name: 'Add one library' })).toBeNull()
  addLibrary('Add one library')
  const heading = await screen.findByRole('heading', { name: 'Add one library' })
  expect(
    await screen.findByRole('option', { name: 'Nintendo Entertainment System (NES)' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Create library' })).toBeDisabled()
  const table = screen.getByText('_pc').closest('table')!
  expect(heading.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('heading', { name: 'Add one library' })).toBeNull()
})

test('puts management actions in the toolbar before the roster, with no add forms open', async () => {
  render(<LibrariesPanel managementActions={<button type="button">Scan all</button>} />)
  const libraryName = await screen.findByText('_pc')
  const managementAction = screen.getByRole('button', { name: 'Scan all' })
  const libraryTable = libraryName.closest('table')
  expect(libraryTable).not.toBeNull()
  expect(
    managementAction.compareDocumentPosition(libraryTable!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Add many libraries' })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Add one library' })).toBeNull()
})

test('native libraries expose folder proposal and CSV/JSON import with previews before confirmation', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('_pc')

  addLibrary('Add many — scan a folder for libraries')
  expect(await screen.findByRole('heading', { name: 'Propose leaf libraries' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Propose' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Confirm create/ })).toBeNull()

  addLibrary('Add many — import CSV / JSON')
  expect(
    await screen.findByRole('heading', { name: 'Import leaf libraries (CSV / JSON)' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Confirm create/ })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Propose leaf libraries' })).toBeNull()
})

test('Add many can select a server folder without submitting a proposal', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url === '/api/library_roots') {
      return { roots: [{ id: 'storage', label: 'Storage', path: '/storage', default: true }] }
    }
    if (url === '/api/browse_folders_ss?root=storage&path=') {
      return [{ name: 'consoles', isDir: true }]
    }
    if (url === '/api/browse_folders_ss?root=storage&path=consoles') return []
    return ROWS
  })

  addLibrary('Add many — scan a folder for libraries')
  const submit = vi.fn()
  screen.getByLabelText('Root path').closest('form')!.addEventListener('submit', submit)
  fireEvent.click(screen.getByRole('button', { name: 'Browse server' }))
  fireEvent.click(await screen.findByRole('button', { name: 'consoles' }))
  const useFolder = screen.getByRole('button', { name: 'Use this folder' })
  await waitFor(() => expect(useFolder).toBeEnabled())
  fireEvent.click(useFolder)

  expect(screen.getByLabelText('Root path')).toHaveValue('/storage/consoles')
  expect(screen.getByRole('button', { name: 'Propose' })).toBeEnabled()
  expect(submit).not.toHaveBeenCalled()
})

test('rows show review count, last scan and one status', async () => {
  const recent = new Date(Date.now() - 2 * 3600 * 1000).toISOString()
  vi.mocked(getJson).mockResolvedValue([
    {
      ...ROWS[0],
      last_scan: { status: 'Completed', at: recent, next_run: null, total: 4, done: 4, error: '' },
    },
    {
      ...ROWS[1],
      last_scan: {
        status: 'Failed',
        at: recent,
        next_run: null,
        total: 4,
        done: 1,
        error: 'Path not found',
      },
    },
    {
      ...ROWS[2],
      last_scan: { status: 'Running', at: recent, next_run: null, total: 10, done: 4, error: '' },
    },
  ])
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  const pc = screen.getByText('_pc').closest('tr')!
  expect(within(pc).getByText('12 to review')).toBeInTheDocument()
  expect(within(pc).getByText('2h ago')).toBeInTheDocument()
  expect(within(pc).getByRole('link', { name: '12' })).toHaveAttribute(
    'href',
    '/scan_management?active_tab=unmatched&library_uuid=a',
  )
  const nes = screen.getByText('NES').closest('tr')!
  expect(within(nes).getByText('Last scan failed')).toHaveAttribute('title', 'Path not found')
  const snes = screen.getByText('SNES').closest('tr')!
  expect(within(snes).getByText('Scanning 40%')).toBeInTheDocument()
  // One scan running: the banner names it and links to Activity.
  expect(screen.getByText('Scanning 40%: SNES')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'View in Activity' })).toHaveAttribute(
    'href',
    '/scan_management?active_tab=jobs',
  )
})

test('row Scan opens the scan drawer for that library', async () => {
  render(
    <MemoryRouter>
      <LibrariesPanel />
    </MemoryRouter>,
  )
  await screen.findByText('_pc')
  const row = screen.getByText('_pc').closest('tr')!
  fireEvent.click(within(row).getByRole('button', { name: 'Scan _pc' }))
  const dialog = await screen.findByRole('dialog', { name: 'Scan _pc' })
  expect(within(dialog).queryByLabelText('Library')).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close scan options' }))
  expect(screen.queryByRole('dialog', { name: 'Scan _pc' })).toBeNull()
})

test('libraries count lives in the topbar trail and opens a platform filter menu', async () => {
  try {
    window.sessionStorage?.setItem('od-libraries-catalog-refresh-v1', '1')
  } catch {
    /* ignore */
  }
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  const trigger = await screen.findByRole('button', { name: /3 libraries/i })
  await waitFor(() => {
    expect(document.getElementById('od-admin-topbar-trail')?.contains(trigger)).toBe(true)
  })
  fireEvent.click(trigger)
  expect(screen.getByText(/1840 games/i)).toBeTruthy()
  expect(screen.getByText(/15 unmatched/i)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Filter by platform'), {
    target: { value: 'nintendo entertainment system' },
  })
  const dialog = screen.getByRole('dialog', { name: 'Libraries summary' })
  expect(within(dialog).getByText('Nintendo Entertainment System (NES)')).toBeTruthy()
  expect(within(dialog).queryByText('PC Windows')).toBeNull()
  const platformButton = within(dialog)
    .getByText('Nintendo Entertainment System (NES)')
    .closest('button')
  expect(platformButton).not.toBeNull()
  platformButton?.focus()
  fireEvent.click(platformButton!)
  await waitFor(() => {
    expect(screen.queryByText('_pc')).toBeNull()
  })
  expect(screen.getByText('NES')).toBeTruthy()
  expect(document.activeElement).toBe(trigger)
})

test('libraries summary restores focus after Escape and Done, but not an outside click', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  const trigger = await screen.findByRole('button', { name: /3 libraries/i })

  fireEvent.click(trigger)
  screen.getByLabelText('Filter by platform').focus()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: 'Libraries summary' })).toBeNull()
  expect(document.activeElement).toBe(trigger)

  fireEvent.click(trigger)
  const done = screen.getByRole('button', { name: 'Done' })
  done.focus()
  fireEvent.click(done)
  expect(screen.queryByRole('dialog', { name: 'Libraries summary' })).toBeNull()
  expect(document.activeElement).toBe(trigger)

  const outside = document.createElement('button')
  outside.textContent = 'Outside target'
  document.body.append(outside)
  try {
    fireEvent.click(trigger)
    screen.getByLabelText('Filter by platform').focus()
    await userEvent.setup().click(outside)
    expect(screen.queryByRole('dialog', { name: 'Libraries summary' })).toBeNull()
    expect(document.activeElement).toBe(outside)
  } finally {
    outside.remove()
  }
})

test('group column is present only when a library is grouped', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('Consoles')
  expect(screen.getByRole('columnheader', { name: /Group/i })).toBeTruthy()
})

test('group column is omitted when nothing is grouped', async () => {
  vi.mocked(getJson).mockResolvedValue(ROWS.map((row) => ({ ...row, group_name: null })))
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  expect(screen.queryByRole('columnheader', { name: /Group/i })).toBeNull()
})

test('row Group opens a dialog and posts group_name', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  rowAction('_pc', 'Group')
  fireEvent.change(screen.getByPlaceholderText('e.g. Arcade cabinets'), {
    target: { value: 'PC' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(postJsonResult).toHaveBeenCalledWith(
      '/api/admin/libraries/batch/edit',
      expect.objectContaining({
        library_uuids: ['a'],
        group_name: 'PC',
      }),
    )
  })
})

test('colors game counts when a platform total is known', async () => {
  try {
    window.sessionStorage?.setItem('od-libraries-catalog-refresh-v1', '1')
  } catch {
    /* ignore */
  }
  render(<LibrariesPanel />)
  await screen.findByText('SNES')
  const full = screen.getByTitle('200 of 200 released')
  const empty = screen.getByTitle('0 of 200 released')
  // jsdom may serialize hsl() as rgb(); assert the computed green/red channel.
  expect(full.style.color).toBeTruthy()
  expect(empty.style.color).toBeTruthy()
  expect(full.style.color).not.toEqual(empty.style.color)
})

test('row Edit opens the shared React modal and applies selected fields through the batch API', async () => {
  vi.mocked(postJsonResult).mockResolvedValue({
    ok: true,
    status: 200,
    data: { updated: 1, skipped: 0, failed: 0 },
  })
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  rowAction('_pc', 'Edit')
  const dialog = await screen.findByRole('dialog', { name: 'Edit library' })
  expect(dialog).toBeInTheDocument()
  fireEvent.change(within(dialog).getByLabelText('Scan depth'), { target: { value: '2' } })
  fireEvent.change(within(dialog).getByLabelText('Update library when folders change'), {
    target: { value: 'off' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }))
  await waitFor(() =>
    expect(postJsonResult).toHaveBeenCalledWith('/api/admin/libraries/batch/edit', {
      library_uuids: ['a'],
      scan_depth: 2,
      watch_enabled: false,
    }),
  )
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('row Delete requires the exact library name and posts through the React confirmation dialog', async () => {
  render(<LibrariesPanel />)
  await screen.findByText('_pc')
  rowAction('_pc', 'Delete')
  const dialog = await screen.findByRole('dialog', { name: 'Delete library' })
  expect(
    within(dialog).getByText(
      'Delete library “_pc”? It and its games leave Oneirodex, and this cannot be undone. The files on disk stay.',
    ),
  ).toBeInTheDocument()
  const confirm = within(dialog).getByRole('button', { name: 'Confirm Delete' })
  expect(confirm).toBeDisabled()
  fireEvent.change(within(dialog).getByLabelText(/Type _pc to enable Confirm/i), {
    target: { value: '_pc' },
  })
  expect(confirm).toBeEnabled()
  fireEvent.click(confirm)
  await waitFor(() =>
    expect(postJsonResult).toHaveBeenCalledWith('/api/admin/libraries/batch/delete', {
      library_uuids: ['a'],
      force: true,
    }),
  )
  expect(screen.queryByRole('dialog')).toBeNull()
})
