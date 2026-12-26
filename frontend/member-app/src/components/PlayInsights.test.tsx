import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { favouriteTime, percent, PlayInsights } from './PlayInsights'
import * as playtime from '../api/playtime'

vi.mock('../api/playtime', () => ({ fetchPlayInsights: vi.fn(), fetchRarestUnlock: vi.fn() }))

const day = (filled: Record<number, number>) =>
  Array.from({ length: 24 }, (_, hour) => filled[hour] ?? 0)

test('names the part of the day with the most play, across midnight', () => {
  expect(favouriteTime(day({ 23: 1800, 1: 1800, 9: 1200 }))).toBe(
    'Mostly late at night: 75% of your play.',
  )
  expect(favouriteTime(day({ 6: 100, 13: 100, 18: 100, 23: 100 }))).toBe('Spread through the day.')
  expect(favouriteTime(day({}))).toBe('')
})

test('a tiny share is said in words', () => {
  expect(percent(0.004)).toBe('under 1%')
  expect(percent(0.05)).toBe('5%')
})

test('shows what is known and leaves the rest out', async () => {
  vi.mocked(playtime.fetchPlayInsights).mockResolvedValue({
    hours: day({ 20: 3600 }),
    longest_day: { date: '2026-06-13', seconds: 7200, top_game: { uuid: 'a', name: 'Alpha' } },
    longest_sitting: null,
    usual_sitting: 1500,
    most_returned: null,
    eras: [{ decade: 1990, seconds: 3600 }],
  })
  vi.mocked(playtime.fetchRarestUnlock).mockResolvedValue(null)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayInsights />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Longest day')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/game_details/a')
  expect(screen.getByText('25 min')).toBeInTheDocument()
  expect(screen.queryByText('Longest sitting')).toBeNull()
  // One decade is not a comparison.
  expect(screen.queryByText('When your games came out')).toBeNull()
})
