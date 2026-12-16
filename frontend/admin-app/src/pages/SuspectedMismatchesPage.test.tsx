import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { getJson, postJson } from '../api/adminApi'
import { SuspectedMismatchesPage, mismatchReasons } from './SuspectedMismatchesPage'

vi.mock('../api/adminApi', () => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const row = {
  game_uuid: 'game-1',
  name: 'Star Trek: Armada',
  igdb_id: 42,
  folder_name: 'Star Trek Deep Space Nine Dominion Wars',
  folder_title: 'Star Trek Deep Space Nine Dominion Wars',
  score: 0.41,
  library_uuid: 'lib-1',
  library_name: 'PC',
}

test('lists suspected mismatches and keeps or re-checks one', async () => {
  let listed = [row]
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'PC' }]
    return { items: listed, total: listed.length }
  })
  vi.mocked(postJson).mockImplementation(async (url) => {
    if (String(url).endsWith('/keep')) listed = []
    return {}
  })
  render(
    <MemoryRouter>
      <SuspectedMismatchesPage />
    </MemoryRouter>,
  )

  expect(await screen.findByRole('link', { name: 'Star Trek: Armada' })).toHaveAttribute(
    'href',
    '/game_details/game-1',
  )
  expect(screen.getByText('Name fits 41%')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Change match' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Re-check' }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/recheck', {
      game_uuids: ['game-1'],
    }),
  )
  expect(await screen.findByText(/Re-check queued for Star Trek: Armada/)).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Keep match' }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/suspected_mismatches/keep', {
      game_uuids: ['game-1'],
    }),
  )
  expect(await screen.findByText('No suspected mismatches.')).toBeInTheDocument()
})

test('filters by library', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'PC' }]
    return { items: [], total: 0 }
  })
  render(
    <MemoryRouter>
      <SuspectedMismatchesPage />
    </MemoryRouter>,
  )
  await screen.findByText('No suspected mismatches.')
  await screen.findByRole('option', { name: 'PC' })
  fireEvent.change(screen.getByLabelText('Library'), { target: { value: 'lib-1' } })
  await waitFor(() =>
    expect(getJson).toHaveBeenCalledWith(
      '/api/unmatched_folders/suspected_mismatches?limit=100&offset=0&library_uuid=lib-1',
    ),
  )
})

test('explains a match for another system', () => {
  expect(
    mismatchReasons({
      ...row,
      name: 'Super Mario Advance 2',
      score: 0.97,
      reasons: ['system'],
      other_systems: ['Game Boy Advance'],
      library_name: 'SNES',
      library_platform: 'Super Nintendo Entertainment System (SNES)',
    }),
  ).toEqual([
    'Catalog lists it on Game Boy Advance, not Super Nintendo Entertainment System (SNES)',
  ])
  expect(
    mismatchReasons({ ...row, score: null, reasons: ['system'], other_systems: ['Arcade'] }),
  ).toEqual(['Catalog lists it on Arcade, not this library’s system'])
  expect(mismatchReasons({ ...row, reasons: ['system', 'name'], other_systems: ['Wii'] })).toEqual([
    'Catalog lists it on Wii, not this library’s system',
    'Name fits 41%',
  ])
})

test('changes a match in two clicks: Change match, then a title', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (String(url) === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'PC' }]
    if (String(url).startsWith('/api/search_igdb_by_name'))
      return {
        results: [
          {
            id: 3456,
            name: 'Star Trek: Deep Space Nine - Dominion Wars',
            release_dates: [{ date: 999302400 }],
            platforms: [{ name: 'PC (Microsoft Windows)' }],
          },
        ],
      }
    return { items: [row], total: 1 }
  })
  vi.mocked(postJson).mockResolvedValue({
    game_uuid: 'game-1',
    name: 'Star Trek: Deep Space Nine - Dominion Wars',
  })
  render(
    <MemoryRouter>
      <SuspectedMismatchesPage />
    </MemoryRouter>,
  )

  fireEvent.click(await screen.findByRole('button', { name: 'Change match' }))
  expect(getJson).toHaveBeenCalledWith(
    '/api/search_igdb_by_name?name=Star+Trek+Deep+Space+Nine+Dominion+Wars',
  )
  const pick = await screen.findByRole('button', {
    name: /Star Trek: Deep Space Nine - Dominion Wars.*2001.*IGDB 3456/,
  })
  fireEvent.click(pick)
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/admin/manual-identify/game-1/quick', {
      igdb_id: 3456,
    }),
  )
  expect(
    await screen.findByText(/Changed the match to Star Trek: Deep Space Nine - Dominion Wars/),
  ).toBeInTheDocument()
})
