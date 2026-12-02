import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ScanControlsPage } from './ScanControlsPage'
import { getJson, postJson } from '../api/adminApi'
import { confirmAction } from '@oneirodex/ui'
import { MemoryRouter } from 'react-router-dom'

const { scan, scanError, clearScanError, useLibraryScanMock } = vi.hoisted(() => ({
  scan: vi.fn(),
  scanError: { current: '' },
  clearScanError: vi.fn(() => {
    scanError.current = ''
  }),
  useLibraryScanMock: vi.fn(() => ({
    conflictOpen: false,
    scanning: false,
    scanError: scanError.current,
    clearScanError,
    startScan: scan,
    onConflictChoose: vi.fn(),
    onConflictClose: vi.fn(),
  })),
}))
vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))
vi.mock('@oneirodex/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@oneirodex/ui')>()
  return { ...actual, confirmAction: vi.fn() }
})
vi.mock('../hooks/useLibraryScan', () => ({
  useLibraryScan: useLibraryScanMock,
}))
afterEach(() => {
  vi.resetAllMocks()
})

function renderPage(path = '/admin/scan-controls') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ScanControlsPage />
    </MemoryRouter>,
  )
}

test('loads library and root choices and submits Auto Scan settings through the shared queue hook', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
      : {
          roots: [
            {
              id: 'games',
              label: 'Games',
              path: '/games',
              default: true,
              exists: true,
              read: true,
            },
          ],
        },
  )
  renderPage()
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.change(screen.getByLabelText('Folder inside scan location'), {
    target: { value: 'Nintendo' },
  })
  fireEvent.click(screen.getByLabelText('Download missing images'))
  fireEvent.change(screen.getByLabelText('Repeat schedule'), { target: { value: 'interval' } })
  fireEvent.change(screen.getByLabelText('Interval'), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Start and schedule scan' }))
  await waitFor(() =>
    expect(scan).toHaveBeenCalledWith({
      libraryUuid: 'lib-1',
      folder: 'Nintendo',
      settings: expect.objectContaining({
        use_library_root: true,
        library_root: 'games',
        scan_mode: 'auto',
        download_missing_images: true,
        recheck_matches: true,
        retry_unmatched: true,
        propose_only: false,
        schedule: 'interval',
        schedule_interval_value: 2,
        schedule_interval_unit: 'hours',
      }),
    }),
  )
})

test('keeps the legacy 10080 interval maximum for both hour and minute schedules', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
      : { roots: [] },
  )
  renderPage()
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.change(screen.getByLabelText('Repeat schedule'), { target: { value: 'interval' } })
  expect(screen.getByLabelText('Interval')).toHaveAttribute('max', '10080')
  fireEvent.change(screen.getByLabelText('Unit'), { target: { value: 'minutes' } })
  expect(screen.getByLabelText('Interval')).toHaveAttribute('max', '10080')
})

test('automatic scan workspace includes manual identification alongside scan controls', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries' ? [] : { roots: [] },
  )
  renderPage()
  expect(await screen.findByRole('heading', { name: 'Scan', level: 1 })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Automatic scan' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Manual identify' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Scan jobs' })).not.toBeInTheDocument()
  expect(screen.queryByRole('list', { name: 'Recent scan jobs' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Start scan' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'List games to identify' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'No libraries yet' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Create your first library' })).toHaveAttribute(
    'href',
    '/libraries',
  )
})

test('manual deep link scrolls after scan controls finish loading', async () => {
  let resolveLibraries!: (value: unknown) => void
  let resolveRoots!: (value: unknown) => void
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView
  const scrollIntoView = vi.fn()
  HTMLElement.prototype.scrollIntoView = scrollIntoView
  vi.mocked(getJson).mockImplementation((url) => {
    if (url === '/api/get_libraries') return new Promise((resolve) => (resolveLibraries = resolve))
    if (url === '/api/library_roots') return new Promise((resolve) => (resolveRoots = resolve))
    return Promise.resolve({ games: [] })
  })

  try {
    renderPage('/scan_management?active_tab=manual')
    expect(
      await screen.findByRole('heading', { name: 'Manual identify', level: 2 }),
    ).toBeInTheDocument()
    expect(scrollIntoView).not.toHaveBeenCalled()

    await act(async () => {
      resolveLibraries([])
      resolveRoots({ roots: [] })
    })

    await waitFor(() =>
      expect(scrollIntoView).toHaveBeenCalledWith({
        block: 'start',
        behavior: 'smooth',
      }),
    )
  } finally {
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView
  }
})

test('hides first-library onboarding once a library is available', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
      : { roots: [] },
  )
  renderPage()
  await screen.findByRole('option', { name: 'Nintendo' })
  expect(screen.queryByRole('heading', { name: 'No libraries yet' })).not.toBeInTheDocument()
})

test('explains why a configured scan location is unavailable', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
      : {
          roots: [
            {
              id: 'server',
              label: 'Server',
              path: '/storage',
              default: true,
              exists: false,
              read: false,
            },
          ],
        },
  )
  renderPage('/scan_management?active_tab=auto')
  expect(await screen.findByText('Not mounted right now: /storage')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Browse folders' })).toBeDisabled()
})

test('keeps scan start errors visible in the automatic scan form', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
      : {
          roots: [
            {
              id: 'games',
              label: 'Games',
              path: '/games',
              default: true,
              exists: true,
              read: true,
            },
          ],
        },
  )
  scanError.current = 'Invalid cron expression: cron must have 5 fields: minute hour dom month dow'
  vi.mocked(clearScanError).mockImplementation(() => {
    scanError.current = ''
  })
  renderPage()
  expect(useLibraryScanMock).toHaveBeenCalledWith({ persistentErrors: true })
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Invalid cron expression: cron must have 5 fields: minute hour dom month dow',
  )
  expect(screen.getByRole('button', { name: 'Start scan' })).toBeEnabled()
  fireEvent.change(screen.getByLabelText('Repeat schedule'), { target: { value: 'cron' } })
  expect(clearScanError).toHaveBeenCalled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each([
  ['/admin/scan-controls', 'Scan · Oneirodex Admin'],
  ['/scan_management?active_tab=manual', 'Manual identify · Oneirodex Admin'],
])('uses the page name as the browser title for %s', async (path, title) => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries' ? [] : { roots: [] },
  )
  renderPage(path)
  await waitFor(() => expect(document.title).toBe(title))
})

test('lists manual identify candidates without starting a scan and links to the native identify form', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url === '/api/admin/scan/manual-identify/session-preview') return { games: [] }
    if (url === '/api/get_libraries')
      return [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
    if (url === '/api/library_roots')
      return {
        roots: [
          { id: 'games', label: 'Games', path: '/games', default: true, exists: true, read: true },
        ],
      }
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.mocked(postJson).mockResolvedValue({
    action: 'preview',
    read_only: true,
    games: [{ name: 'Metroid', full_path: '/games/Metroid' }],
  })
  renderPage('/scan_management?active_tab=manual')
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.click(screen.getByRole('button', { name: 'List games to identify' }))
  const identify = await screen.findByRole('link', { name: 'Identify' })
  expect(
    screen
      .getByRole('table', { name: 'Games available for manual identification' })
      .querySelector('caption'),
  ).toHaveClass('od-scan-controls__manual-caption')
  expect(identify).toHaveAttribute(
    'href',
    '/add_game_manual?full_disk_path=%2Fgames%2FMetroid&library_uuid=lib-1',
  )
  expect(postJson).toHaveBeenCalledWith(
    '/api/library_tools/manual_identify/list',
    expect.objectContaining({
      library_uuid: 'lib-1',
      root: 'games',
      queue_policy: 'inspect',
    }),
  )
  expect(scan).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Folder inside scan location'), {
    target: { value: 'Other' },
  })
  expect(screen.queryByRole('link', { name: 'Identify' })).not.toBeInTheDocument()
})

test('restores candidates from the legacy manual-folder session after its redirect', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url === '/api/admin/scan/manual-identify/session-preview')
      return {
        games: [
          { name: 'Parity Sample Game', full_path: '/storage/ParityRoot/Parity Sample Game' },
        ],
        library_uuid: 'lib-legacy',
      }
    if (url === '/api/get_libraries')
      return [{ uuid: 'lib-legacy', name: 'Parity Library', last_scan_folder: '' }]
    if (url === '/api/library_roots') return { roots: [] }
    throw new Error(`Unexpected request: ${url}`)
  })
  renderPage('/scan_management?active_tab=manual')

  const identify = await screen.findByRole('link', { name: 'Identify' })
  expect(identify).toHaveAttribute(
    'href',
    '/add_game_manual?full_disk_path=%2Fstorage%2FParityRoot%2FParity+Sample+Game&library_uuid=lib-legacy',
  )
  expect(screen.getByText('Parity Sample Game')).toBeInTheDocument()
  expect(scan).not.toHaveBeenCalled()
})

test('shows legacy error wording and clears stale manual candidates without starting a scan', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/admin/scan/manual-identify/session-preview'
      ? {
          games: [{ name: 'Previous Folder Game', full_path: '/games/Previous Folder Game' }],
          library_uuid: 'lib-1',
        }
      : url === '/api/get_libraries'
        ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
        : {
            roots: [
              {
                id: 'games',
                label: 'Games',
                path: '/games',
                default: true,
                exists: true,
                read: true,
              },
            ],
          },
  )
  vi.mocked(postJson).mockRejectedValue(
    new Error('The selected folder does not exist or cannot be read'),
  )
  renderPage('/scan_management?active_tab=manual')
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.click(screen.getByRole('button', { name: 'List games to identify' }))

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Folder does not exist or cannot be accessed.',
  )
  expect(screen.queryByText('Previous Folder Game')).not.toBeInTheDocument()
  expect(scan).not.toHaveBeenCalled()
})

test('explains manual-identify metadata permission failures and links to Server Settings', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/admin/scan/manual-identify/session-preview'
      ? { games: [] }
      : url === '/api/get_libraries'
        ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
        : {
            roots: [
              {
                id: 'games',
                label: 'Games',
                path: '/games',
                default: true,
                exists: true,
                read: true,
              },
            ],
          },
  )
  vi.mocked(postJson).mockRejectedValue(
    new Error('Review local metadata write permissions before identifying this folder.'),
  )
  renderPage('/scan_management?active_tab=manual')
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.click(screen.getByRole('button', { name: 'List games to identify' }))

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Review local metadata write permissions before identifying this folder.',
  )
  expect(screen.getByText(/Grant Oneirodex write access or turn off/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open Server Settings' })).toHaveAttribute(
    'href',
    '/admin/new_server_settings',
  )
  expect(scan).not.toHaveBeenCalled()
})

test('shows the busy-scan queue result from the manual list action', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo' }]
      : {
          roots: [
            {
              id: 'games',
              label: 'Games',
              path: '/games',
              default: true,
              exists: true,
              read: true,
            },
          ],
        },
  )
  vi.mocked(postJson).mockResolvedValue({
    action: 'queued',
    message: 'Queued manual scan.',
    read_only: false,
  })
  renderPage('/scan_management?active_tab=manual')
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.click(screen.getByRole('button', { name: 'List games to identify' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Queued manual scan.')
  expect(screen.queryByRole('link', { name: 'Identify' })).not.toBeInTheDocument()
  expect(scan).not.toHaveBeenCalled()
})

test('asks before queueing or forcing a manual scan when another scan is active', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo' }]
      : {
          roots: [
            {
              id: 'games',
              label: 'Games',
              path: '/games',
              default: true,
              exists: true,
              read: true,
            },
          ],
        },
  )
  vi.mocked(postJson)
    .mockResolvedValueOnce({ action: 'conflict', read_only: true })
    .mockResolvedValueOnce({ action: 'queued', message: 'Queued manual scan.', read_only: false })
  renderPage('/scan_management?active_tab=manual')
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.click(screen.getByRole('button', { name: 'List games to identify' }))
  const queue = await screen.findByRole('button', { name: 'Queue this scan' })
  fireEvent.click(queue)
  await waitFor(() =>
    expect(postJson).toHaveBeenLastCalledWith(
      '/api/library_tools/manual_identify/list',
      expect.objectContaining({ queue_policy: 'queue' }),
    ),
  )
  expect(await screen.findByRole('status')).toHaveTextContent('Queued manual scan.')
  expect(postJson).toHaveBeenCalledTimes(2)
})

test('restores the selected library from scan-management deep links', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [
          { uuid: 'lib-1', name: 'Nintendo' },
          { uuid: 'lib-2', name: 'PC' },
        ]
      : {
          roots: [
            {
              id: 'games',
              label: 'Games',
              path: '/games',
              default: true,
              exists: true,
              read: true,
            },
          ],
        },
  )
  renderPage('/scan_management?active_tab=manual&library_uuid=lib-2')
  const library = await screen.findByLabelText('Library')
  await waitFor(() => expect(library).toHaveValue('lib-2'))
})

test('manual identify shows only what to identify, not the scan options', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
      : {
          roots: [
            {
              id: 'games',
              label: 'Games',
              path: '/games',
              default: true,
              exists: true,
              read: true,
            },
          ],
        },
  )

  renderPage('/scan_management?active_tab=manual')

  expect(
    await screen.findByRole('heading', { name: 'Manual identify', level: 1 }),
  ).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'What to identify' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Manual identify', level: 2 })).toBeInTheDocument()
  expect(await screen.findByLabelText('Library')).toBeInTheDocument()
  expect(screen.getByLabelText('Folder inside scan location')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'List games to identify' })).toBeInTheDocument()
  expect(screen.queryByRole('group', { name: 'Matching' })).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Repeat schedule')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start scan' })).not.toBeInTheDocument()
})

test('confirms linking a listed folder to an existing game before posting', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'Nintendo' }]
    if (url === '/api/library_roots')
      return {
        roots: [
          { id: 'games', label: 'Games', path: '/games', default: true, exists: true, read: true },
        ],
      }
    if (url === '/api/admin/games_search?q=Metroid')
      return [{ uuid: 'game-1', name: 'Metroid Prime', full_disk_path: '/games/Metroid Prime' }]
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.mocked(postJson).mockImplementation(async (url) =>
    url === '/api/library_tools/manual_identify/list'
      ? {
          action: 'preview',
          read_only: true,
          games: [{ name: 'Metroid', full_path: '/games/Metroid' }],
        }
      : { ok: true },
  )
  vi.mocked(confirmAction).mockResolvedValue(false)
  renderPage('/scan_management?active_tab=manual')
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.click(screen.getByRole('button', { name: 'List games to identify' }))
  await screen.findByRole('link', { name: 'Identify' })
  expect(
    screen.getByRole('region', {
      name: 'Manual identification candidates; scroll horizontally to see all columns',
    }),
  ).toHaveAttribute('tabindex', '0')
  fireEvent.click(screen.getByRole('button', { name: 'Link existing game' }))
  fireEvent.click(screen.getByRole('button', { name: 'Search existing games' }))
  const hit = await screen.findByRole('button', { name: 'Metroid Prime · /games/Metroid Prime' })
  fireEvent.click(hit)
  const link = screen.getByRole('button', { name: 'Link selected game' })
  fireEvent.click(link)
  await waitFor(() =>
    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: 'Link folder' }),
    ),
  )
  expect(postJson).not.toHaveBeenCalledWith(
    '/api/library_tools/link_existing_game',
    expect.anything(),
  )

  vi.mocked(confirmAction).mockResolvedValue(true)
  fireEvent.click(link)
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/library_tools/link_existing_game', {
      game_uuid: 'game-1',
      full_disk_path: '/games/Metroid',
      library_uuid: 'lib-1',
    }),
  )
  expect(await screen.findByText('Linked folder to Metroid Prime.')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Identify' })).not.toBeInTheDocument()
})

test('sends the matching options chosen for this scan', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/get_libraries'
      ? [{ uuid: 'lib-1', name: 'Nintendo', last_scan_folder: '' }]
      : {
          roots: [
            {
              id: 'games',
              label: 'Games',
              path: '/games',
              default: true,
              exists: true,
              read: true,
            },
          ],
        },
  )
  renderPage()
  await screen.findByRole('option', { name: 'Nintendo' })
  fireEvent.click(screen.getByLabelText(/Retry folders left unmatched/))
  fireEvent.click(screen.getByLabelText(/Review before adding/))
  expect(screen.getByLabelText(/Re-check existing matches/)).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Start scan' }))
  await waitFor(() =>
    expect(scan).toHaveBeenCalledWith(
      expect.objectContaining({
        settings: expect.objectContaining({
          retry_unmatched: false,
          propose_only: true,
          recheck_matches: true,
        }),
      }),
    ),
  )
})

test('Browse folders opens the shared server folder popup and fills the folder', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'Nintendo' }]
    if (url === '/api/library_roots')
      return {
        roots: [
          { id: 'games', label: 'Games', path: '/games', default: true, exists: true, read: true },
        ],
      }
    if (String(url).startsWith('/api/browse_folders_ss')) {
      const path = new URLSearchParams(String(url).split('?')[1]).get('path')
      return path ? [] : [{ name: 'snes', isDir: true }]
    }
    return {}
  })
  renderPage()
  await screen.findByRole('option', { name: 'Nintendo' })
  const opener = await screen.findByRole('button', { name: 'Browse folders' })
  await waitFor(() => expect(opener).toBeEnabled())
  fireEvent.click(opener)
  const dialog = await screen.findByRole('dialog', { name: 'Choose a scan folder' })
  expect(dialog).toHaveClass('od-library-browser')
  fireEvent.click(await screen.findByRole('button', { name: /snes/ }))
  await screen.findByText('No folders here.')
  fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByLabelText('Folder inside scan location')).toHaveValue('snes')
})
