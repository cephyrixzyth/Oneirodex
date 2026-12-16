import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ShellHarness } from '../testShell'
import { afterEach, expect, test, vi } from 'vitest'
import { TierListPage } from './TierListPage'

const saveRating = vi.fn(async () => ({ rating: 9, tier: 'A' }))
vi.mock('../api/ratings', () => ({
  saveRating: (...args: unknown[]) => saveRating(...(args as [])),
  fetchTierList: vi.fn(async () => ({
    tiers: [
      { tier: 'S', min: 10, max: 10, games: [] },
      {
        tier: 'A',
        min: 8,
        max: 9,
        games: [{ uuid: 'a', name: 'Great game', cover_url: null, rating: 8, tier: 'A' }],
      },
      { tier: 'B', min: 6, max: 7, games: [] },
      { tier: 'C', min: 4, max: 5, games: [] },
      { tier: 'D', min: 1, max: 3, games: [] },
    ],
    rated_count: 1,
    to_rate: [{ uuid: 'f', name: 'Finished game', cover_url: null, rating: null, tier: null }],
  })),
}))

afterEach(() => vi.clearAllMocks())

test('shows tiers, finished games to rate, and moves a game by menu', async () => {
  render(
    <ShellHarness router>
      <TierListPage />
    </ShellHarness>,
  )
  expect(await screen.findByText('Great game')).toBeTruthy()
  expect(screen.getByText('Finished game')).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Tier S' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Move Great game to tier'), { target: { value: 'S' } })
  await waitFor(() => expect(saveRating).toHaveBeenCalledWith('a', { tier: 'S' }))
})
