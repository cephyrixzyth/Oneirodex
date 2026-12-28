import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { getJson, postJson } from '../api/adminApi'
import { CapturesFolderPanel } from './CapturesFolderPanel'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))

const summary = { set_up: true, folder: '/captures', captures: 4, unmatched: 1, admins_only: 2 }

test('says how to add the folder', async () => {
  vi.mocked(getJson).mockResolvedValue({ ...summary, set_up: false })
  render(<CapturesFolderPanel />)
  expect(await screen.findByText('/captures')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Look through it now' })).toBeNull()
})

test('looks through the folder on request', async () => {
  vi.mocked(getJson).mockResolvedValue(summary)
  vi.mocked(postJson).mockResolvedValue({
    ...summary,
    captures: 5,
    looked: { added: 1, removed: 0 },
  })
  render(<CapturesFolderPanel />)
  await userEvent.click(await screen.findByRole('button', { name: 'Look through it now' }))
  expect(await screen.findByText('Done. 1 new, 0 gone.')).toBeInTheDocument()
  expect(screen.getByText(/5 found/)).toBeInTheDocument()
})
