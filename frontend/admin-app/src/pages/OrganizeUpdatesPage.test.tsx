import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { getJson } from '../api/adminApi'
import { OrganizeUpdatesPage } from './OrganizeUpdatesPage'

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

test('shows the plan grouped by class without any move controls', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'PC' }]
    return { libraries: [plan], moves_files: false }
  })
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
  expect(screen.queryByRole('button', { name: /move/i })).toBeNull()
})

test('says so when no update folders are waiting', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return []
    return { libraries: [], moves_files: false }
  })
  render(
    <MemoryRouter>
      <OrganizeUpdatesPage />
    </MemoryRouter>,
  )
  expect(await screen.findByText('No update folders are waiting in Unmatched.')).toBeInTheDocument()
})
