import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { confirmAction } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { ScanUnmatchedPage } from './ScanUnmatchedPage'

// Several tests query roles across a 50-row table, which is slow in jsdom
// (about 13 s alone); the default 30 s limit fails them on a loaded machine.
vi.setConfig({ testTimeout: 90_000 })

vi.mock('@oneirodex/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@oneirodex/ui')>()
  return { ...actual, confirmAction: vi.fn(actual.confirmAction) }
})

vi.mock('../api/adminApi', () => ({
  csrfHeaders: vi.fn(() => ({ 'X-CSRFToken': 'test-csrf' })),
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

function resetScanTestState() {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
}

afterEach(resetScanTestState)

test('test teardown aborts in-flight scan reads before discarding their API mocks', async () => {
  let pendingSignal: AbortSignal | undefined
  let implementationAtAbort: unknown = null
  vi.mocked(getJson).mockImplementation(async (url, options) => {
    if (String(url).startsWith('/api/unmatched_folders?')) {
      pendingSignal = options?.signal
      pendingSignal?.addEventListener('abort', () => {
        implementationAtAbort = vi.mocked(getJson).getMockImplementation()
      })
      return new Promise(() => {})
    }
    return []
  })
  const requestImplementation = vi.mocked(getJson).getMockImplementation()

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )
  await waitFor(() => expect(pendingSignal).toBeInstanceOf(AbortSignal))
  expect(pendingSignal?.aborted).toBe(false)

  resetScanTestState()

  expect(pendingSignal?.aborted).toBe(true)
  expect(implementationAtAbort).toBe(requestImplementation)
  expect(document.body).toBeEmptyDOMElement()
})

test('renders a paginated scan table, carries link feedback, and requests the next page', async () => {
  const allRows = Array.from({ length: 51 }, (_, index) => ({
    id: `folder-${index}`,
    folder_path: `/storage/review/page-${index}`,
    status: 'Unmatched',
    ...(index === 0 ? { why_unmatched: 'Could not auto-match to IGDB' } : {}),
    library_uuid: 'library-1',
    library_name: 'Review Library',
    platform_name: 'PCWIN',
    rom_region: 'USA',
  }))
  vi.mocked(getJson).mockImplementation(async (url) => {
    const value = String(url)
    if (value === '/api/get_libraries') {
      return [{ uuid: 'library-1', name: 'Review Library', platform_name: 'PCWIN' }]
    }
    const params = new URL(value, 'http://oneirodex.test').searchParams
    const offset = Number(params.get('offset') || 0)
    if (params.get('paginate') === '0') return allRows
    return {
      items: [allRows[offset]],
      total: allRows.length,
      count: 1,
    }
  })
  const request = vi.fn(
    async () => ({ ok: true, json: async () => ({ message: 'Folder ignored.' }) }) as Response,
  )
  vi.stubGlobal('fetch', request)

  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/scan_management',
          search: '?active_tab=unmatched',
          state: { linkSuccess: "Linked existing game 'Review Game' to this folder." },
        },
      ]}
    >
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )

  expect(await screen.findByText('page-0')).toBeInTheDocument()
  expect(screen.getByText("Linked existing game 'Review Game' to this folder.")).toBeInTheDocument()
  expect(screen.queryByText('Dupe glance')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
  expect(screen.getByRole('menuitem', { name: 'Clear Unmatched' })).toBeInTheDocument()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.getByRole('searchbox', { name: 'Search unmatched folders' })).toBeInTheDocument()
  expect(screen.getByRole('searchbox', { name: 'Search unmatched folders' })).toHaveAttribute(
    'placeholder',
    'Search path, name, library, platform, or dupe title…',
  )
  expect(screen.queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Previous' })).not.toBeInTheDocument()
  expect(screen.getByText('Page size')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Export' }))
  expect(screen.getByRole('menuitem', { name: 'Export CSV' })).toHaveAttribute('href')
  expect(screen.getByRole('menuitem', { name: 'Export JSON' })).toHaveAttribute('href')
  fireEvent.keyDown(document, { key: 'Escape' })
  fireEvent.click(within(screen.getByRole('row', { name: /page-0/ })).getByText('Actions'))
  expect(screen.getByRole('menuitem', { name: 'Identify by ID or store' })).toHaveAttribute(
    'href',
    '/add_game_manual?full_disk_path=%2Fstorage%2Freview%2Fpage-0&library_uuid=library-1&name=page-0&from_unmatched=true',
  )
  fireEvent.click(screen.getByRole('menuitem', { name: 'Fix search' }))
  expect(screen.getByRole('dialog', { name: 'Fix search' })).toBeInTheDocument()
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Fix search' })).getByRole('button', {
      name: 'Cancel',
    }),
  )
  expect(getJson).toHaveBeenCalledWith(
    expect.stringContaining('paginate=1&limit=150&offset=0'),
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(screen.getByRole('group', { name: 'Layout filter' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Triage filter' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Why filter' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Kind filter' })).toBeInTheDocument()
  expect(
    within(screen.getByRole('group', { name: 'Why filter' })).getByRole('button', { name: 'All' }),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(
    within(screen.getByRole('group', { name: 'Kind filter' })).getByRole('button', { name: 'All' }),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('columnheader', { name: /Folder/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  const firstRow = screen.getByRole('row', { name: /page-0/ })
  expect(within(firstRow).getByText('On disk:')).toBeInTheDocument()
  expect(within(firstRow).getByText('Why unmatched?')).toBeInTheDocument()
  expect(firstRow).toHaveAttribute('data-status', 'Unmatched')
  expect(within(firstRow).getByText('Unmatched')).toHaveClass(
    'od-scan-unmatched__status-label--unmatched',
  )
  expect(within(firstRow).getByTitle('/storage/review/page-0')).toHaveTextContent('page-0')

  const actions = within(firstRow).getByText('Actions')
  fireEvent.click(actions)
  expect(screen.getByRole('menu')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ignore' }))
  expect(await screen.findByText('Folder ignored.')).toBeInTheDocument()
  expect(screen.queryByRole('menu')).toBeNull()
  expect(actions).toHaveFocus()

  fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '50' } })
  fireEvent.click(screen.getByRole('button', { name: 'ROM files library' }))
  expect(await screen.findByText('No folders for this filter.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Folder library' }))
  expect(await screen.findByText('page-0')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('checkbox', { name: 'Select folder /storage/review/page-0' }))
  expect(screen.getByRole('group', { name: 'Selected folder actions' })).toBeInTheDocument()
  vi.mocked(postJson).mockResolvedValue({ cleared: 1 })
  vi.mocked(confirmAction).mockResolvedValue(true)
  fireEvent.click(screen.getByRole('button', { name: 'Clear selected' }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/batch/clear', {
      ids: ['folder-0'],
    }),
  )
  expect(await screen.findByText('Cleared 1 selected entry.')).toBeInTheDocument()

  fireEvent.click(
    within(screen.getByRole('group', { name: 'Layout filter' })).getByRole('button', {
      name: 'All',
    }),
  )
  await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await waitFor(() =>
    expect(getJson).toHaveBeenCalledWith(
      expect.stringContaining('paginate=1&limit=50&offset=50'),
      expect.anything(),
    ),
  )
  expect(await screen.findByText('page-50')).toBeInTheDocument()
  expect(postJson).toHaveBeenCalledTimes(1)
})

test('Clear All confirms and uses singular feedback for one removed entry', async () => {
  const row = {
    id: 'folder-clear-all',
    folder_path: '/storage/review/clear-all',
    status: 'Unmatched',
  }
  let clearListReads = 0
  vi.mocked(getJson).mockImplementation(async (url) => {
    const value = String(url)
    if (value === '/api/get_libraries') return []
    if (value.includes('limit=100')) {
      clearListReads += 1
      return clearListReads === 1 ? { items: [row], total: 1, count: 1 } : { items: [] }
    }
    return { items: [row], total: 1, count: 1 }
  })
  vi.mocked(postJson).mockResolvedValue({ cleared: 1 })
  vi.mocked(confirmAction).mockResolvedValue(true)

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )

  expect(await screen.findByText('clear-all')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Tools' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear All' }))

  expect(confirmAction).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Clear all unmatched-folder entries?',
      body: 'This removes the database entries only; it does not delete files from storage.',
    }),
  )
  expect(
    await screen.findByText('Cleared 1 entry. Storage files were not changed.'),
  ).toBeInTheDocument()
  expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/batch/clear', {
    ids: ['folder-clear-all'],
  })
})

test('disk deletion requires confirmation before the destructive request', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    return {
      items: [
        { id: 'folder-delete', folder_path: '/storage/review/delete-me', status: 'Unmatched' },
      ],
      total: 1,
      count: 1,
    }
  })
  vi.mocked(postJson).mockResolvedValue({
    message: 'Item deleted successfully. Database entry removed.',
  })
  vi.mocked(confirmAction).mockResolvedValue(false)

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )

  await screen.findByText('delete-me')
  const row = screen.getByRole('row', { name: /delete-me/ })
  expect(within(row).getByRole('button', { name: 'Save' })).toHaveClass('od-scan-unmatched__save')
  const actions = within(row).getByText('Actions')
  expect(actions).toHaveClass('od-scan-unmatched__row-menu-summary')
  fireEvent.click(actions)
  expect(screen.getByRole('menu')).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(screen.queryByRole('menu')).toBeNull()
  expect(actions).toHaveFocus()
  fireEvent.click(actions)
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete from disk' }))
  await waitFor(() =>
    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Delete this folder from disk?',
        body: expect.arrayContaining(['/storage/review/delete-me']),
      }),
    ),
  )
  expect(postJson).not.toHaveBeenCalled()
})

test('computed filters paginate across every matching row and report the filtered total', async () => {
  const allRows = Array.from({ length: 51 }, (_, index) => ({
    id: `rom-${index}`,
    folder_path: `/storage/review/Game-${index}.nes`,
    status: 'Unmatched',
    library_name: 'Review Library',
    platform_name: 'NES',
  }))
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    const params = new URL(String(url), 'http://oneirodex.test').searchParams
    if (params.get('paginate') === '0') return allRows
    return { items: [allRows[0]], total: allRows.length, count: 1 }
  })

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )

  expect(await screen.findByText('Game-0.nes')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '50' } })
  fireEvent.click(screen.getByRole('button', { name: 'ROM files library' }))

  expect(await screen.findByText('Showing 1–50 of 51')).toBeInTheDocument()
  expect(screen.getByText('Game-0.nes')).toBeInTheDocument()
  expect(screen.queryByText('Game-50.nes')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))

  expect(await screen.findByText('Showing 51–51 of 51')).toBeInTheDocument()
  expect(screen.getByText('Game-50.nes')).toBeInTheDocument()
  expect(screen.queryByText('Game-0.nes')).not.toBeInTheDocument()
  expect(getJson).toHaveBeenCalledWith(
    expect.stringContaining('paginate=0'),
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
})

test('keeps selected rows across server pages and applies batch actions to every selection', async () => {
  const allRows = Array.from({ length: 51 }, (_, index) => ({
    id: `folder-${index}`,
    folder_path: `/storage/review/page-${String(index).padStart(2, '0')}`,
    status: 'Unmatched',
    library_name: 'Review Library',
    platform_name: 'PCWIN',
  }))
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    const params = new URL(String(url), 'http://oneirodex.test').searchParams
    const offset = Number(params.get('offset') || 0)
    const limit = Number(params.get('limit') || 150)
    return { items: allRows.slice(offset, offset + limit), total: allRows.length }
  })
  vi.mocked(postJson).mockResolvedValue({ marked: 2 })

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )

  fireEvent.click(
    await screen.findByRole('checkbox', { name: 'Select folder /storage/review/page-00' }),
  )
  fireEvent.change(screen.getByLabelText('Rows per page'), { target: { value: '50' } })
  await screen.findByText('page-00')
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  fireEvent.click(
    await screen.findByRole('checkbox', { name: 'Select folder /storage/review/page-50' }),
  )

  expect(screen.getByRole('group', { name: 'Selected folder actions' })).toHaveTextContent(
    '2 selected',
  )
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Selected folder actions' })).getByRole('button', {
      name: 'Mark Soft',
    }),
  )

  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/batch/mark_kind', {
      ids: ['folder-0', 'folder-50'],
      item_kind: 'experience',
    }),
  )
  expect(await screen.findByText('Marked 2 of 2 selected as experience.')).toBeInTheDocument()
})

test('saves the legacy soft search name without renaming the folder path', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    return {
      items: [
        {
          id: 'folder-name',
          folder_path: '/storage/review/Original Name',
          folder_name: 'Original Name',
          search_name: 'Old Search Name',
          status: 'Unmatched',
        },
      ],
      total: 1,
      count: 1,
    }
  })
  vi.mocked(postJson).mockResolvedValue({
    id: 'folder-name',
    folder_path: '/storage/review/Original Name',
    search_name: 'Corrected Search Name',
    disk_rename: false,
  })

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )
  const nameInput = await screen.findByRole('textbox', { name: 'Search name' })
  fireEvent.change(nameInput, { target: { value: 'Corrected Search Name' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/folder-name/name', {
      search_name: 'Corrected Search Name',
      display_name: 'Corrected Search Name',
    }),
  )
  expect(await screen.findByText(/folder on disk was not renamed/i)).toBeInTheDocument()
  expect(screen.getByText('Original Name')).toBeInTheDocument()
  fireEvent.click(within(screen.getByRole('row', { name: /Original Name/ })).getByText('Actions'))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Fix search' }))
  expect(screen.getByRole('dialog', { name: 'Fix search' })).toBeInTheDocument()
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Fix search' })).getByRole('button', {
      name: 'Cancel',
    }),
  )
})

test('saves the soft search name when Enter is pressed in its field', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    return {
      items: [
        {
          id: 'folder-enter',
          folder_path: '/storage/review/Enter Name',
          folder_name: 'Enter Name',
          search_name: 'Original Search Name',
          status: 'Unmatched',
        },
      ],
      total: 1,
      count: 1,
    }
  })
  vi.mocked(postJson).mockResolvedValue({
    id: 'folder-enter',
    folder_path: '/storage/review/Enter Name',
    search_name: 'Keyboard Search Name',
    disk_rename: false,
  })

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )
  const nameInput = await screen.findByRole('textbox', { name: 'Search name' })
  fireEvent.change(nameInput, { target: { value: 'Keyboard Search Name' } })
  fireEvent.keyDown(nameInput, { key: 'Enter', code: 'Enter' })

  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/folder-enter/name', {
      search_name: 'Keyboard Search Name',
      display_name: 'Keyboard Search Name',
    }),
  )
  expect(await screen.findByText(/folder on disk was not renamed/i)).toBeInTheDocument()
})

test('sends an ID typed into Fix search to Manual identify instead of saving it as a name', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    return {
      items: [
        {
          id: 'folder-id',
          folder_path: '/storage/review/Lantern Route',
          folder_name: 'Lantern Route',
          library_uuid: 'lib-1',
          status: 'Unmatched',
        },
      ],
      total: 1,
      count: 1,
    }
  })

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )
  const nameInput = await screen.findByRole('textbox', { name: 'Search name' })
  fireEvent.change(nameInput, { target: { value: 'steam:220' } })
  fireEvent.keyDown(nameInput, { key: 'Enter', code: 'Enter' })
  expect(await screen.findByText(/Steam app 220 is an ID, not a name/)).toBeInTheDocument()
  expect(postJson).not.toHaveBeenCalled()

  fireEvent.click(within(screen.getByRole('row', { name: /Lantern Route/ })).getByText('Actions'))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Fix search' }))
  const dialog = screen.getByRole('dialog', { name: 'Fix search' })
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search name' }), {
    target: { value: 'https://store.steampowered.com/app/220/' },
  })
  expect(within(dialog).queryByRole('button', { name: 'Save search name' })).toBeNull()
  const steamLink = within(dialog).getByRole('link', { name: 'Look up Steam app 220' })
  const steamHref = new URL(steamLink.getAttribute('href') || '', 'http://admin.test')
  expect(steamHref.pathname).toBe('/add_game_manual')
  expect(steamHref.searchParams.get('name')).toBe('steam:220')
  expect(steamHref.searchParams.get('auto_search')).toBe('1')
  expect(steamHref.searchParams.get('full_disk_path')).toBe('/storage/review/Lantern Route')
  expect(steamHref.searchParams.get('library_uuid')).toBe('lib-1')

  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search name' }), {
    target: { value: 'igdb:1942' },
  })
  const igdbHref = new URL(
    within(dialog).getByRole('link', { name: 'Look up IGDB ID 1942' }).getAttribute('href') || '',
    'http://admin.test',
  )
  expect(igdbHref.searchParams.get('igdb_id')).toBe('1942')
  expect(igdbHref.searchParams.get('load_igdb')).toBe('1')
  expect(igdbHref.searchParams.get('auto_search')).toBeNull()

  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search name' }), {
    target: { value: '1942' },
  })
  expect(within(dialog).getByRole('button', { name: 'Save search name' })).toBeInTheDocument()
  expect(postJson).not.toHaveBeenCalled()
})

test('bulk delete removes only duplicate folders that have a separate library copy', async () => {
  const rows = [
    {
      id: 'dupe-ok',
      folder_path: '/storage/snes/Quest (copy)',
      status: 'Duplicate',
      matched_game_uuid: 'game-1',
      matched_game: { uuid: 'game-1', name: 'Quest', path: '/storage/snes/Quest' },
    },
    {
      id: 'dupe-nested',
      folder_path: '/storage/snes/Other/disc 2',
      status: 'Duplicate',
      matched_game_uuid: 'game-2',
      matched_game: { uuid: 'game-2', name: 'Other', path: '/storage/snes/Other' },
    },
    { id: 'plain', folder_path: '/storage/snes/Unknown', status: 'Unmatched' },
  ]
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    return { items: rows, total: rows.length, count: rows.length }
  })
  vi.mocked(postJson).mockResolvedValue({ message: 'Item deleted successfully.' })

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )
  await screen.findByText('Quest (copy)')
  for (const row of rows) {
    fireEvent.click(screen.getByRole('checkbox', { name: `Select folder ${row.folder_path}` }))
  }
  fireEvent.click(screen.getByRole('button', { name: 'Delete duplicates from disk' }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('Delete 1 duplicate folder from disk?')
  expect(dialog).toHaveTextContent('1 selected entry will be skipped')
  expect(postJson).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete 1 folder' }))

  expect(
    await screen.findByText('Deleted 1 of 1 duplicate folders. Skipped 1.'),
  ).toBeInTheDocument()
  expect(postJson).toHaveBeenCalledTimes(1)
  expect(postJson).toHaveBeenCalledWith('/delete_folder', {
    folder_path: '/storage/snes/Quest (copy)',
    keep_game_uuid: 'game-1',
  })
})

test('shows what an unmatched folder searched for and what a duplicate matched', async () => {
  const rows = [
    {
      id: 'folder-a',
      folder_path: '/storage/review/Lantern Route',
      status: 'Unmatched',
      library_uuid: 'library-1',
      library_name: 'Review Library',
      platform_name: 'PCWIN',
      suggested_search_name: 'Lantern Route',
      match_candidates: [
        { name: 'Lantern Route Deluxe', igdb_id: 11, score: 0.62 },
        { name: 'Lantern', igdb_id: 12, score: 0.41 },
      ],
    },
    {
      id: 'folder-b',
      folder_path: '/storage/review/Moss Lantern (copy)',
      status: 'Duplicate',
      library_uuid: 'library-1',
      library_name: 'Review Library',
      platform_name: 'PCWIN',
      matched_game: { uuid: 'game-9', name: 'Moss Lantern', path: '/storage/games/Moss Lantern' },
    },
  ]
  vi.mocked(getJson).mockImplementation(async (url) => {
    const value = String(url)
    if (value === '/api/get_libraries')
      return [{ uuid: 'library-1', name: 'Review Library', platform_name: 'PCWIN' }]
    const params = new URL(value, 'http://oneirodex.test').searchParams
    if (params.get('paginate') === '0') return rows
    return { items: rows, total: rows.length, count: rows.length }
  })
  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )

  expect(await screen.findByText('Searched as: Lantern Route')).toBeInTheDocument()
  const useDeluxe = screen.getByRole('link', { name: 'Lantern Route Deluxe (62%)' })
  expect(useDeluxe.closest('small')).toHaveTextContent(
    'Closest catalog matches: Lantern Route Deluxe (62%), Lantern (41%)',
  )
  const href = new URL(useDeluxe.getAttribute('href') || '', 'http://oneirodex.test')
  expect(href.pathname).toBe('/add_game_manual')
  expect(href.searchParams.get('igdb_id')).toBe('11')
  expect(href.searchParams.get('load_igdb')).toBe('1')
  expect(href.searchParams.get('full_disk_path')).toBe('/storage/review/Lantern Route')
  expect(href.searchParams.get('from_unmatched')).toBe('true')
  const duplicateLink = screen.getByRole('link', { name: 'Moss Lantern' })
  expect(duplicateLink).toHaveAttribute('href', '/game_details/game-9')
  expect(duplicateLink.closest('small')).toHaveTextContent('Duplicate of: Moss Lantern')
})

test('identifies an unmatched folder in two clicks: Fix match, then a title', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    const value = String(url)
    if (value === '/api/get_libraries') return [{ uuid: 'library-1', name: 'PC' }]
    if (value.startsWith('/api/search_igdb_by_name'))
      return { results: [{ id: 1020, name: 'Grand Theft Auto V', platforms: ['PC'] }] }
    return {
      items: [
        {
          id: 'folder-gta',
          folder_path: '/storage/pc/GTA5',
          folder_name: 'GTA5',
          search_name: 'GTA 5',
          status: 'Unmatched',
          library_uuid: 'library-1',
          library_name: 'PC',
          match_candidates: [{ name: 'Grand Theft Auto IV', igdb_id: 731, score: 0.5 }],
        },
      ],
      total: 1,
      count: 1,
    }
  })
  vi.mocked(postJson).mockResolvedValue({ game_uuid: 'game-gta', name: 'Grand Theft Auto V' })

  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Fix match' }))
  const dialog = await screen.findByRole('dialog', { name: 'Fix match' })
  // The scan's own guess is listed first, then the fresh search.
  expect(within(dialog).getByRole('button', { name: /Grand Theft Auto IV.*Scan’s pick/ }))
  expect(getJson).toHaveBeenCalledWith('/api/search_igdb_by_name?name=GTA+5')
  fireEvent.click(await within(dialog).findByRole('button', { name: /Grand Theft Auto V\b/ }))

  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/admin/manual-identify/quick', {
      igdb_id: 1020,
      full_disk_path: '/storage/pc/GTA5',
      library_uuid: 'library-1',
    }),
  )
  expect(await screen.findByText(/Identified as Grand Theft Auto V/)).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: 'Fix match' })).not.toBeInTheDocument()
})

test('a duplicate row offers Resolve beside its menu', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    return {
      items: [
        {
          id: 'folder-dupe',
          folder_path: '/storage/pc/Copy',
          folder_name: 'Copy',
          status: 'Duplicate',
          library_uuid: 'library-1',
          matched_game: { uuid: 'game-1', name: 'Original', path: '/storage/pc/Original' },
        },
      ],
      total: 1,
      count: 1,
    }
  })
  render(
    <MemoryRouter initialEntries={['/scan_management?active_tab=unmatched']}>
      <ScanUnmatchedPage />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }))
  expect(await screen.findByRole('dialog', { name: 'Resolve duplicate' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Fix match' })).not.toBeInTheDocument()
})
