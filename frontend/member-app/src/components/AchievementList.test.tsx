import { render, screen } from '@testing-library/react'
import { ShellHarness } from '../testShell'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AchievementProgress } from '../api/achievements'
import { AchievementList } from './AchievementList'

const api = vi.hoisted(() => ({
  fetchNotebook: vi.fn(),
  saveNotebook: vi.fn(),
  fetchAchievementFriends: vi.fn(),
}))
vi.mock('../api/playing', () => api)
vi.mock('../api/achievements', () => api)

const row = (id: number, changes = {}) => ({
  id,
  title: `Number ${id}`,
  description: '',
  points: id,
  badge_url: '',
  earned: false,
  earned_hardcore: false,
  display_order: id,
  awarded: 0,
  missable: false,
  ...changes,
})

const me = {
  username: 'me',
  players: 200,
  total: 3,
  earned: 1,
  earned_hardcore: 0,
  completion: '',
  completion_hardcore: '',
  achievements: [
    row(1, { awarded: 150, earned: true }),
    row(2, { awarded: 3, missable: true }),
    row(3, { awarded: 60 }),
  ],
} satisfies AchievementProgress

const titles = () => screen.getAllByText(/^Number \d$/).map((node) => node.textContent)

beforeEach(() => {
  api.saveNotebook.mockReset().mockResolvedValue({})
  api.fetchNotebook.mockReset().mockResolvedValue({ pins: [] })
  api.fetchAchievementFriends.mockReset().mockResolvedValue({
    friends: [{ id: 5, name: 'Jo', earned: 1, total: 3, earned_ids: [2] }],
  })
})

test('sorts by how rare they are and leaves out what is done', async () => {
  const user = userEvent.setup()
  render(<AchievementList gameUuid="g1" me={me} />, { wrapper: ShellHarness })
  expect(titles()).toEqual(['Number 1', 'Number 2', 'Number 3'])
  await user.selectOptions(screen.getByLabelText('Order'), 'rare')
  expect(titles()).toEqual(['Number 2', 'Number 3', 'Number 1'])
  await user.click(screen.getByRole('checkbox', { name: 'Only what is left' }))
  expect(titles()).toEqual(['Number 2', 'Number 3'])
  expect(screen.getByText('1.5% of players')).toBeVisible()
  expect(screen.getByText('30% of players')).toBeVisible()
})

test('warns about what can be missed and names friends who have it', async () => {
  render(<AchievementList gameUuid="g1" me={me} />, { wrapper: ShellHarness })
  expect(screen.getByText(/1 achievement you do not have yet can be/)).toBeVisible()
  expect(screen.getByText('Can be missed')).toBeVisible()
  expect(await screen.findByText('Jo has it')).toBeVisible()
  expect(screen.getByText('Friends: Jo 1 of 3')).toBeVisible()
})

test('a pinned achievement comes first', async () => {
  const user = userEvent.setup()
  api.fetchNotebook.mockResolvedValue({ pins: [3] })
  render(<AchievementList gameUuid="g1" me={me} />, { wrapper: ShellHarness })
  await user.click(await screen.findByRole('button', { name: 'Pin Number 2' }))
  expect(api.saveNotebook).toHaveBeenCalledWith('g1', { pins: [3, 2] })
  expect(titles()[0]).toBe('Number 3')
  // A finished one has nothing left to pin.
  expect(screen.queryByRole('button', { name: 'Pin Number 1' })).toBeNull()
})
