import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Goal } from '../api/playing'
import { ShellHarness } from '../testShell'
import { GoalsPage, goalState, goalTitle } from './GoalsPage'

const api = vi.hoisted(() => ({
  fetchGoals: vi.fn(),
  addGoal: vi.fn(),
  removeGoal: vi.fn(),
  searchGames: vi.fn(),
}))
vi.mock('../api/playing', () => api)
vi.mock('../api/collections', () => ({ searchGames: api.searchGames }))

const goal = (changes: Partial<Goal> = {}): Goal => ({
  id: 1,
  kind: 'hours',
  target: 5,
  period: 'week',
  game: null,
  progress: 2,
  reached: false,
  ends_on: '2026-03-08',
  days_left: 4,
  late: false,
  ...changes,
})

beforeEach(() => {
  api.fetchGoals.mockReset().mockResolvedValue({ goals: [goal()] })
  api.addGoal.mockReset().mockResolvedValue({ goals: [] })
  api.removeGoal.mockReset().mockResolvedValue({ goals: [] })
  api.searchGames.mockReset().mockResolvedValue([{ uuid: 'g1', name: 'Tin Can Tennis' }])
})

const show = () =>
  render(
    <ShellHarness router>
      <GoalsPage />
    </ShellHarness>,
  )

test('says each goal and where it stands in plain words', () => {
  expect(goalTitle(goal())).toBe('5 hours played every week')
  expect(goalTitle(goal({ kind: 'finish', target: 1, period: 'month' }))).toBe(
    '1 game finished every month',
  )
  expect(goalState(goal())).toBe('2 of 5, 4 days left')
  expect(goalState(goal({ days_left: 0 }))).toBe('2 of 5, last day')
  expect(goalState(goal({ progress: 6, reached: true }))).toBe('6 of 5, done')
  const one = { kind: 'game', target: 1, period: null, progress: 0 } as const
  expect(goalTitle(goal({ ...one, game: { uuid: 'x', name: null } }))).toContain('no longer open')
  expect(goalState(goal({ ...one, ends_on: null }))).toBe('Not finished yet')
  expect(goalState(goal({ ...one, late: true }))).toContain('Was due')
})

test('adds a repeating goal and removes one', async () => {
  const user = userEvent.setup()
  show()
  await screen.findByText('5 hours played every week')
  await user.click(screen.getByRole('button', { name: 'Add a goal' }))
  await user.clear(screen.getByLabelText('How many'))
  await user.type(screen.getByLabelText('How many'), '2')
  await user.click(screen.getByRole('button', { name: 'Add goal' }))
  expect(api.addGoal).toHaveBeenCalledWith({ kind: 'finish', target: 2, period: 'month' })
  await user.click(await screen.findByRole('button', { name: /Remove goal: 5 hours/ }))
  expect(api.removeGoal).toHaveBeenCalledWith(1)
})

test('a goal for one game looks the game up first', async () => {
  const user = userEvent.setup()
  show()
  await user.click(await screen.findByRole('button', { name: 'Add a goal' }))
  await user.selectOptions(screen.getByLabelText('Goal'), 'game')
  await user.type(screen.getByLabelText('Game'), 'tin')
  await user.click(screen.getByRole('button', { name: 'Find the game' }))
  await user.click(await screen.findByRole('button', { name: 'Tin Can Tennis' }))
  await user.click(screen.getByRole('button', { name: 'Add goal' }))
  await waitFor(() => expect(api.addGoal).toHaveBeenCalledWith({ kind: 'game', game_uuid: 'g1' }))
})

test('the picture follows the chosen month', async () => {
  const user = userEvent.setup()
  show()
  const picture = await screen.findByRole('img', { name: /Your play in/ })
  const before = picture.getAttribute('src')
  const months = screen.getByLabelText('Month')
  await user.selectOptions(months, months.querySelectorAll('option')[3])
  expect(picture.getAttribute('src')).toMatch(/month=\d+/)
  expect(picture.getAttribute('src')).not.toBe(before)
})
