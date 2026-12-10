import { act, fireEvent, render, screen } from '@testing-library/react'
import { confirmAction } from '@oneirodex/ui'
import { vi } from 'vitest'
import {
  cancelCompanionCommand,
  fetchCompanionDevices,
  fetchCompanionQueue,
  retryCompanionCommand,
} from '../api/clientCommands'
import { CompanionQueuePanel } from './CompanionQueuePanel'

vi.mock('@oneirodex/ui', async (original) => ({
  ...(await original<typeof import('@oneirodex/ui')>()),
  confirmAction: vi.fn(),
}))
vi.mock('../api/clientCommands', () => ({
  fetchCompanionQueue: vi.fn(),
  fetchCompanionDevices: vi.fn(),
  cancelCompanionCommand: vi.fn(),
  retryCompanionCommand: vi.fn(),
}))

test('a member cancels retired-device work from the Downloads queue', async () => {
  vi.mocked(fetchCompanionQueue)
    .mockResolvedValueOnce([
      {
        id: 'cmd-one',
        action: 'install',
        status: 'pending',
        game_name: 'Fixture Game',
        target_device_id: 'device-0123456789',
      },
    ])
    .mockResolvedValue([])
  vi.mocked(fetchCompanionDevices).mockResolvedValue([
    { device_id: 'device-0123456789', device_name: 'Living room PC' },
  ])
  vi.mocked(confirmAction).mockResolvedValue(true)
  vi.mocked(cancelCompanionCommand).mockResolvedValue(undefined)

  render(<CompanionQueuePanel />)
  const details = screen.getByText('Companion queue').closest('details')!
  await act(async () => {
    details.open = true
    fireEvent(details, new Event('toggle'))
  })
  expect(await screen.findByText(/Living room PC/)).toBeInTheDocument()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Cancel pending command for Fixture Game' }),
  )
  expect(await screen.findByText('No companion commands are queued.')).toBeInTheDocument()
  expect(cancelCompanionCommand).toHaveBeenCalledWith('cmd-one')
})

test('a failed command shows why it stopped and can be retried or dismissed', async () => {
  const failed = {
    id: 'cmd-failed',
    action: 'install',
    status: 'failed',
    game_name: 'Fixture Game',
    target_device_id: 'device-0123456789',
    attempts: 8,
    result: 'busy',
  }
  vi.mocked(fetchCompanionQueue)
    .mockResolvedValueOnce([failed])
    .mockResolvedValueOnce([{ ...failed, status: 'pending', attempts: 0, result: null }])
    .mockResolvedValue([])
  vi.mocked(fetchCompanionDevices).mockResolvedValue([])
  vi.mocked(retryCompanionCommand).mockResolvedValue(undefined)
  vi.mocked(cancelCompanionCommand).mockResolvedValue(undefined)

  render(<CompanionQueuePanel />)
  const details = screen.getByText('Companion queue').closest('details')!
  await act(async () => {
    details.open = true
    fireEvent(details, new Event('toggle'))
  })
  expect(await screen.findByText(/failed \(the companion stayed busy\)/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retry failed command for Fixture Game' }))
  expect(retryCompanionCommand).toHaveBeenCalledWith('cmd-failed')
  expect(await screen.findByText(/install · pending/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Dismiss failed/ })).toBeNull()
})

test('dismissing a failed command removes it without a confirmation', async () => {
  vi.mocked(fetchCompanionQueue).mockResolvedValueOnce([
    { id: 'cmd-x', action: 'update', status: 'failed', game_name: 'Other Game', result: 'error' },
  ])
  vi.mocked(fetchCompanionDevices).mockResolvedValue([])
  vi.mocked(cancelCompanionCommand).mockResolvedValue(undefined)
  vi.mocked(confirmAction).mockClear()

  render(<CompanionQueuePanel />)
  const details = screen.getByText('Companion queue').closest('details')!
  await act(async () => {
    details.open = true
    fireEvent(details, new Event('toggle'))
  })
  fireEvent.click(
    await screen.findByRole('button', { name: 'Dismiss failed command for Other Game' }),
  )
  expect(await screen.findByText('No companion commands are queued.')).toBeInTheDocument()
  expect(cancelCompanionCommand).toHaveBeenCalledWith('cmd-x')
  expect(confirmAction).not.toHaveBeenCalled()
})
