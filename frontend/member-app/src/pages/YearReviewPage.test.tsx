import { render, screen } from '@testing-library/react'
import { ShellHarness } from '../testShell'
import { afterEach, expect, test, vi } from 'vitest'
import { YearReviewPage, hoursText } from './YearReviewPage'

const fetchYearReview = vi.fn()
vi.mock('../api/yearReview', () => ({
  fetchYearReview: (...args: unknown[]) => fetchYearReview(...args),
  yearReviewCardUrl: (year: number) => `/api/me/year-review/${year}.svg?offset=0`,
}))

afterEach(() => fetchYearReview.mockReset())

const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
].map((month) => ({ month, seconds: month === 'March' ? 7200 : 0 }))

const game = { uuid: 'g', name: 'Big game', cover_url: null }

test('formats hours', () => {
  expect(hoursText(36000)).toBe('10 h')
  expect(hoursText(5400)).toBe('1.5 h')
  expect(hoursText(600)).toBe('10 min')
})

test('shows the year totals, top games and share card', async () => {
  fetchYearReview.mockResolvedValue({
    year: 2026,
    years: [2026, 2025],
    total_seconds: 7200,
    sessions: 2,
    games_played: 1,
    active_days: 2,
    longest_streak: 2,
    top_games: [{ ...game, seconds: 7200, sessions: 2 }],
    months,
    busiest_month: 'March',
    favorite_weekday: 'Friday',
    busiest_day: { date: '2026-03-03', seconds: 3600 },
    longest_session: { ...game, seconds: 3600, date: '2026-03-03' },
    first_game: { ...game, date: '2026-03-03' },
    platforms: [{ platform: 'Super Nintendo', seconds: 7200 }],
    finished: [game],
    top_rated: { ...game, rating: 9 },
  })
  render(
    <ShellHarness router>
      <YearReviewPage />
    </ShellHarness>,
  )
  expect(await screen.findByText('Most played')).toBeTruthy()
  expect(screen.getByText('2.0 h · 2 sessions')).toBeTruthy()
  expect(screen.getByText(/Busiest month: March/)).toBeTruthy()
  expect(screen.getByText('4.5 out of 5 stars')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Download share card' }).getAttribute('href')).toContain(
    '/api/me/year-review/2026.svg',
  )
  expect(screen.getByRole('combobox')).toBeTruthy()
})

test('an empty year says how it fills in', async () => {
  fetchYearReview.mockResolvedValue({
    year: 2026,
    years: [2026],
    total_seconds: 0,
    sessions: 0,
    games_played: 0,
    active_days: 0,
    longest_streak: 0,
    top_games: [],
    months,
    busiest_month: null,
    favorite_weekday: null,
    busiest_day: null,
    longest_session: null,
    first_game: null,
    platforms: [],
    finished: [],
    top_rated: null,
  })
  render(
    <ShellHarness router>
      <YearReviewPage />
    </ShellHarness>,
  )
  expect(await screen.findByText(/No play in 2026 yet/)).toBeTruthy()
})
