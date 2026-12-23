import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { getJson, postJson } from '../api/adminApi'
import { OrganizeUpdatesPage } from './OrganizeUpdatesPage'
import { confirmAction } from '@oneirodex/ui'
vi.mock('@oneirodex/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@oneirodex/ui')>()
  return { ...actual, confirmAction: vi.fn(actual.confirmAction) }
})

vi.mock('../api/adminApi', () => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const plan = {
  library_uuid: 'lib-1',
  library_name: 'PC',
  available: true,
  read_only: false,
  counts: { ready: 2, blocked: 0, ambiguous: 1 },
  items: [
    {
      id: 'u1',
      folder_name: 'Grim Dawn Update v1.2.3',
      source_relative: 'incoming/Grim Dawn Update v1.2.3',
      title: 'Grim Dawn',
      class: 'unambiguous',
      game_uuid: 'g1',
      game_name: 'Grim Dawn',
      destination_relative: 'Grim Dawn/updates/Grim Dawn Update v1.2.3',
      blocked: null,
    },
    {
      id: 'u2',
      folder_name: 'Brand New Game Update v1.0.1',
      source_relative: 'Brand New Game Update v1.0.1',
      title: 'Brand New Game',
      class: 'new_game',
      destination_relative: '_b/Brand New Game/updates/Brand New Game Update v1.0.1',
      creates_game_folder: true,
      new_game_relative: '_b/Brand New Game',
      blocked: null,
    },
    {
      id: 'u3',
      folder_name: 'Alan Wake 2 update 1.2.8 - 1.2.10',
      source_relative: 'Alan Wake 2 update 1.2.8 - 1.2.10',
      title: 'Alan Wake 2',
      class: 'ambiguous',
      reason: 'Close to Alan Wake, but a sequel number, edition or region differs',
      game_uuid: 'g2',
      game_name: 'Alan Wake',
    },
  ],
}

function mockApi(moves: unknown[] = []) {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'PC' }]
    if (String(url).startsWith('/api/unmatched_folders/update_moves')) return { moves }
    if (String(url).startsWith('/api/unmatched_folders/update_plan/mode'))
      return { library_uuid: 'lib-1', mode: 'off', reviewed_run: false }
    return { libraries: [plan], moves_files: false }
  })
}

test('shows the plan grouped by class', async () => {
  mockApi()
  render(
    <MemoryRouter>
      <OrganizeUpdatesPage />
    </MemoryRouter>,
  )

  expect(await screen.findByText('Grim Dawn/updates/Grim Dawn Update v1.2.3')).toBeInTheDocument()
  expect(screen.getByText('2 ready · 0 blocked · 1 skipped')).toBeInTheDocument()
  expect(screen.getByText(/creates _b\/Brand New Game/)).toBeInTheDocument()
  expect(screen.getByText(/sequel number/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Place update' })).toHaveAttribute(
    'href',
    '/scan_management?active_tab=unmatched',
  )
  expect(screen.getByRole('button', { name: 'Move selected (2)' })).toBeEnabled()
})

test('moves the selected ready updates after confirming', async () => {
  mockApi()
  vi.mocked(confirmAction).mockResolvedValue(true)
  vi.mocked(postJson).mockResolvedValue({ moved: [{ id: 'u1' }], failed: [], skipped: [] })
  render(
    <MemoryRouter>
      <OrganizeUpdatesPage />
    </MemoryRouter>,
  )
  fireEvent.click(
    await screen.findByRole('checkbox', { name: 'Move Brand New Game Update v1.0.1' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Move selected (1)' }))

  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/update_plan/move', {
      library_uuid: 'lib-1',
      items: [{ id: 'u1', destination_relative: 'Grim Dawn/updates/Grim Dawn Update v1.2.3' }],
    }),
  )
  expect(await screen.findByText(/Moved 1\./)).toBeInTheDocument()
})

test('undoes a completed move', async () => {
  mockApi([
    {
      id: 'm1',
      library_uuid: 'lib-1',
      folder_name: 'Grim Dawn Update v1.2.3',
      source_relative: 'incoming/Grim Dawn Update v1.2.3',
      destination_relative: 'Grim Dawn/updates/Grim Dawn Update v1.2.3',
      state: 'moved',
    },
  ])
  vi.mocked(confirmAction).mockResolvedValue(true)
  vi.mocked(postJson).mockResolvedValue({ move_id: 'm1', state: 'undone' })
  render(
    <MemoryRouter>
      <OrganizeUpdatesPage />
    </MemoryRouter>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/update_moves/m1/undo'),
  )
})

test('says so when no update folders are waiting', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    if (String(url).startsWith('/api/unmatched_folders/update_moves')) return { moves: [] }
    return { libraries: [], moves_files: false }
  })
  render(
    <MemoryRouter>
      <OrganizeUpdatesPage />
    </MemoryRouter>,
  )
  expect(await screen.findByText('No update folders are waiting in Unmatched.')).toBeInTheDocument()
})

test('saves the after-scan setting for one library and explains the first-run gate', async () => {
  mockApi()
  vi.mocked(postJson).mockResolvedValue({
    library_uuid: 'lib-1',
    mode: 'move',
    reviewed_run: false,
  })
  render(
    <MemoryRouter>
      <OrganizeUpdatesPage />
    </MemoryRouter>,
  )

  expect(screen.queryByLabelText('After each scan of this library')).not.toBeInTheDocument()
  await screen.findByRole('option', { name: 'PC' })
  fireEvent.change(screen.getByLabelText('Library'), { target: { value: 'lib-1' } })
  const setting = await screen.findByLabelText('After each scan of this library')
  expect(setting).toHaveValue('off')

  fireEvent.change(setting, { target: { value: 'move' } })

  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/update_plan/mode', {
      library_uuid: 'lib-1',
      mode: 'move',
    }),
  )
  expect(
    await screen.findByText(/after you have moved updates in this library yourself once/),
  ).toBeInTheDocument()
})
