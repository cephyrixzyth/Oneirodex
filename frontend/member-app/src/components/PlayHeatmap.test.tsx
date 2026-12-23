import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PlayHeatmap, heatmapWeeks, localDay } from './PlayHeatmap'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown) {
  return new Response(JSON.stringify({ ok: true, ...(body as object) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('weeks start on Sunday and cover the range', () => {
  const weeks = heatmapWeeks('2026-12-02', '2026-12-15')
  expect(weeks[0][0]).toBe('2026-11-29')
  expect(weeks.flat()).toContain('2026-12-15')
  expect(weeks.every((week) => week.length === 7)).toBe(true)
})

test('shows streaks, shades played days and saves a session note', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = String(url)
    if (path.includes('/heatmap')) {
      return json({
        start: '2026-12-10',
        end: '2026-12-15',
        days: { '2026-12-14': 4000, '2026-12-15': 600 },
        active_days: 2,
        current_streak: 2,
        longest_streak: 2,
        total_seconds: 4600,
      })
    }
    if (init?.method === 'PUT') {
      return json({ session: { id: 9, note: 'Beat the boss' } })
    }
    return json({
      sessions: [
        {
          id: 9,
          game_uuid: 'g',
          game_name: 'Habit Game',
          started_at: '2026-12-15T01:00:00',
          duration_seconds: 600,
          note: null,
        },
      ],
    })
  })
  render(<PlayHeatmap />)
  expect(await screen.findByText('2 days played · streak 2 · best 2')).toBeInTheDocument()
  expect(screen.getByLabelText('2026-12-14: 1.1 h').className).toContain('--2')
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('offset='))).toBe(true)

  await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
  await userEvent.type(screen.getByLabelText('Note for Habit Game'), 'Beat the boss')
  await userEvent.click(screen.getByRole('button', { name: 'Save note' }))
  expect(await screen.findByText(/Beat the boss/)).toBeInTheDocument()
})

test('session dates use the local day and read zoneless stamps as UTC', () => {
  const local = new Date('2026-12-15T02:30:00Z')
  const pad = (value: number) => String(value).padStart(2, '0')
  const expected = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`
  expect(localDay('2026-12-15T02:30:00')).toBe(expected)
  expect(localDay('2026-12-15T02:30:00+00:00')).toBe(expected)
  expect(localDay(null)).toBe('')
})

test('Cancel closes a note edit without saving it', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (String(url).includes('/heatmap')) {
      return json({
        start: '2026-12-10',
        end: '2026-12-15',
        days: {},
        active_days: 0,
        current_streak: 0,
        longest_streak: 0,
        total_seconds: 0,
      })
    }
    return json({
      sessions: [
        {
          id: 9,
          game_uuid: 'g',
          game_name: 'Habit Game',
          started_at: '2026-12-15T01:00:00',
          duration_seconds: 600,
          note: 'First try',
        },
      ],
    })
  })
  render(<PlayHeatmap />)
  await userEvent.click(await screen.findByRole('button', { name: 'Edit note' }))
  const input = screen.getByLabelText('Note for Habit Game')
  await userEvent.clear(input)
  await userEvent.type(input, 'Typo')
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))

  expect(screen.queryByLabelText('Note for Habit Game')).not.toBeInTheDocument()
  expect(screen.getByText(/First try/)).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false)

  // Reopening starts from the saved note, not the abandoned text; Escape also cancels.
  await userEvent.click(screen.getByRole('button', { name: 'Edit note' }))
  expect(screen.getByLabelText('Note for Habit Game')).toHaveValue('First try')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByLabelText('Note for Habit Game')).not.toBeInTheDocument()
})
