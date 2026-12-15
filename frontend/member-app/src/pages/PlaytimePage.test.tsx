import { vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlaytimePage } from './PlaytimePage'
import * as playtimeApi from '../api/playtime'
import { ShellHarness } from '../testShell'

vi.mock('../api/playtime', () => ({
  fetchMyPlaytime: vi.fn(),
  fetchPlayHeatmap: vi.fn().mockResolvedValue({
    start: '2026-07-01',
    end: '2026-07-20',
    days: {},
    active_days: 0,
    current_streak: 0,
    longest_streak: 0,
    total_seconds: 0,
  }),
  fetchRecentSessions: vi.fn().mockResolvedValue([]),
  saveSessionNote: vi.fn(),
}))

beforeEach(() => {
  vi.mocked(playtimeApi.fetchMyPlaytime).mockReset()
  vi.mocked(playtimeApi.fetchMyPlaytime).mockResolvedValue({
    total_seconds: 3661,
    games: [
      {
        game_uuid: 'abc',
        game_name: 'Hades',
        total_seconds: 3661,
        session_count: 2,
        last_played_at: '2026-07-20T12:00:00+00:00',
      },
    ],
  })
})

test('lists dense playtime rows with duration meta', async () => {
  render(
    <ShellHarness>
      <PlaytimePage />
    </ShellHarness>,
  )
  expect(screen.getByRole('status', { busy: true })).toBeInTheDocument()
  expect(await screen.findByText('Hades')).toBeInTheDocument()
  expect(screen.getByLabelText('Playtime summary')).toHaveTextContent(/1h 01m/)
  expect(screen.getByText(/2 sessions/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Hades/i })).toHaveAttribute('href', '/game_details/abc')
})

test('shows honest empty state', async () => {
  vi.mocked(playtimeApi.fetchMyPlaytime).mockResolvedValue({ total_seconds: 0, games: [] })
  render(
    <ShellHarness>
      <PlaytimePage />
    </ShellHarness>,
  )
  expect(await screen.findByText(/No playtime recorded yet/i)).toBeInTheDocument()
})

test('Retry reloads after error', async () => {
  const user = userEvent.setup()
  vi.mocked(playtimeApi.fetchMyPlaytime)
    .mockRejectedValueOnce(new Error('playtime 502'))
    .mockResolvedValueOnce({ total_seconds: 0, games: [] })

  render(
    <ShellHarness>
      <PlaytimePage />
    </ShellHarness>,
  )
  expect(await screen.findByRole('alert')).toHaveTextContent(/Unable to load playtime/i)
  await user.click(screen.getByRole('button', { name: /Try again/i }))
  await waitFor(() => {
    expect(screen.getByText(/No playtime recorded yet/i)).toBeInTheDocument()
  })
})

test('new chrome retires the title and puts totals in the bar', async () => {
  render(
    <ShellHarness shell={{ enableNewChrome: true }}>
      <PlaytimePage />
    </ShellHarness>,
  )
  expect(await screen.findByText('Hades')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Playtime' })).toBeNull()
  expect(screen.queryByLabelText('Playtime summary')).toBeNull()
  expect(screen.getByText('1h 01m · 1 game')).toBeInTheDocument()
})
