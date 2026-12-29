import { render, screen } from '@testing-library/react'
import { ShellHarness } from '../testShell'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { NotebookPanel } from './NotebookPanel'

const api = vi.hoisted(() => ({ fetchNotebook: vi.fn(), saveNotebook: vi.fn() }))
vi.mock('../api/playing', () => api)

beforeEach(() => {
  api.saveNotebook.mockReset().mockResolvedValue({})
  api.fetchNotebook.mockReset().mockResolvedValue({
    text: 'Key under the bed',
    items: [{ text: 'Find the key', done: false }],
    pins: [],
    shared: false,
    others: [{ name: 'Jo', text: 'Boss hates fire', items: [{ text: 'Buy torches', done: true }] }],
  })
})

test('saves the text, a tick and a new line on their own', async () => {
  const user = userEvent.setup()
  render(<NotebookPanel gameUuid="g1" />, { wrapper: ShellHarness })
  const text = await screen.findByLabelText('Your notes')
  expect(screen.getByRole('button', { name: 'Save notes' })).toBeDisabled()
  await user.type(text, '!')
  await user.click(screen.getByRole('button', { name: 'Save notes' }))
  expect(api.saveNotebook).toHaveBeenLastCalledWith('g1', { text: 'Key under the bed!' })
  await user.click(screen.getByRole('checkbox', { name: 'Find the key' }))
  expect(api.saveNotebook).toHaveBeenLastCalledWith('g1', {
    items: [{ text: 'Find the key', done: true }],
  })
  await user.type(screen.getByLabelText('New line'), ' Open the door {Enter}')
  expect(api.saveNotebook).toHaveBeenLastCalledWith('g1', {
    items: [
      { text: 'Find the key', done: false },
      { text: 'Open the door', done: false },
    ],
  })
  // What is typed but not saved survives the refresh after a tick.
  expect(text).toHaveValue('Key under the bed!')
})

test('shows what others shared without a way to change it', async () => {
  render(<NotebookPanel gameUuid="g1" />, { wrapper: ShellHarness })
  expect(await screen.findByText('Notes from Jo')).toBeVisible()
  expect(screen.getByText('Boss hates fire')).toBeVisible()
  expect(screen.getByText(/Buy torches/)).toBeVisible()
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
})
