import { render, screen } from '@testing-library/react'
import { ShellHarness } from '../testShell'
import { afterEach, expect, test, vi } from 'vitest'
import { BacklogPage, fitsLength } from './BacklogPage'

vi.mock('../api/backlog', () => ({
  fetchBacklog: vi.fn(async () => ({
    never_started: [
      { uuid: 'a', name: 'Short game', cover_url: null, hltb_hours: 4 },
      { uuid: 'b', name: 'Long game', cover_url: null, hltb_hours: 50 },
    ],
    left_behind: [],
    owned_elsewhere: [{ store: 'steam', name: 'Elsewhere game', external_app_id: '1' }],
    owned_elsewhere_more: false,
    totals: { never_started: 2, hours_to_clear: 54, hours_known_for: 2 },
  })),
}))

afterEach(() => vi.clearAllMocks())

test('length filters bucket by hours to beat', () => {
  expect(fitsLength(4, 'short')).toBe(true)
  expect(fitsLength(20, 'medium')).toBe(true)
  expect(fitsLength(50, 'long')).toBe(true)
  expect(fitsLength(null, 'short')).toBe(false)
  expect(fitsLength(null, 'all')).toBe(true)
})

test('lists never-started games, totals and store titles', async () => {
  render(
    <ShellHarness router>
      <BacklogPage />
    </ShellHarness>,
  )
  expect(await screen.findByText('Short game')).toBeTruthy()
  expect(screen.getByText('54 h')).toBeTruthy()
  expect(screen.getByText('Elsewhere game')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Pick one for me' })).toBeTruthy()
})
