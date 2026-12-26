import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { GiveSaveDialog } from './GiveSaveDialog'

const api = vi.hoisted(() => ({ fetchFriends: vi.fn(), giveSave: vi.fn() }))
vi.mock('../api/social', () => ({ fetchFriends: api.fetchFriends }))
vi.mock('../api/saves', () => ({ giveSave: api.giveSave, slotLabel: () => 'boss' }))

const save = { slot_name: 'qs-boss' } as any
const row = (id: number, name: string, status: string) => ({ status, user: { id, name } })

beforeEach(() => {
  api.fetchFriends.mockReset().mockResolvedValue({
    friends: [row(1, 'Asker', 'pending'), row(2, 'Sam', 'accepted'), row(3, 'Kit', 'accepted')],
  })
  api.giveSave.mockReset().mockResolvedValue({})
})

test('gives a copy to the chosen friend; people who are not friends yet are left out', async () => {
  const close = vi.fn()
  render(<GiveSaveDialog gameUuid="g1" save={save} onClose={close} />)
  await userEvent.selectOptions(await screen.findByRole('combobox'), 'Kit')
  expect(screen.queryByRole('option', { name: 'Asker' })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Give a copy' }))
  expect(api.giveSave).toHaveBeenCalledWith('g1', 'qs-boss', 3)
  await waitFor(() => expect(close).toHaveBeenCalled())
})

test('a refusal stays on screen', async () => {
  api.giveSave.mockRejectedValue(new Error('Sam cannot see this game'))
  const close = vi.fn()
  render(<GiveSaveDialog gameUuid="g1" save={save} onClose={close} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Give a copy' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('cannot see this game')
  expect(close).not.toHaveBeenCalled()
})
