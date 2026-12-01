import { act, fireEvent, render, screen } from '@testing-library/react'
import { confirmAction } from '@oneirodex/ui'
import { vi } from 'vitest'
import {
  cancelCompanionCommand,
  fetchCompanionDevices,
  fetchCompanionQueue,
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
