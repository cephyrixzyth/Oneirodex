import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { getJson, postJson } from '../api/adminApi'
import { MediaShelfPanel } from './MediaShelfPanel'
import { WakeDevicesPanel } from './WakeDevicesPanel'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))

test('a device is added, filled in and saved', async () => {
  vi.mocked(getJson).mockResolvedValue({ devices: [], mqtt_ready: false })
  vi.mocked(postJson).mockResolvedValue({ devices: [], mqtt_ready: false })
  render(<WakeDevicesPanel />)
  await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }))
  await userEvent.type(screen.getByLabelText('Name'), 'TV')
  await userEvent.selectOptions(screen.getByLabelText('How it is turned on'), 'mqtt')
  screen.getByText(/not set up yet/)
  await userEvent.type(screen.getByLabelText('Topic'), 'oneirodex/tv')
  await userEvent.click(screen.getByRole('button', { name: 'Save devices' }))
  expect(postJson).toHaveBeenCalledWith('/api/admin/wake-devices', {
    devices: [{ name: 'TV', kind: 'mqtt', children: false, topic: 'oneirodex/tv' }],
  })
  await screen.findByText(/^Saved/)
})

const shelf = {
  enabled: false,
  libraries: [],
  folder: '/media-shelf',
  set_up: true,
  games: 0,
  choices: [{ uuid: 'l1', name: 'SNES' }],
}

test('the shelf is chosen and written', async () => {
  vi.mocked(getJson).mockResolvedValue(shelf)
  vi.mocked(postJson).mockResolvedValue({ ...shelf, enabled: true, libraries: ['l1'] })
  render(<MediaShelfPanel />)
  await userEvent.click(await screen.findByLabelText('SNES'))
  expect(postJson).toHaveBeenLastCalledWith('/api/admin/media-shelf', {
    enabled: false,
    libraries: ['l1'],
  })
  vi.mocked(postJson).mockResolvedValue({
    ...shelf,
    games: 3,
    wrote: { games: 3, written: 2, removed: 1 },
  })
  await userEvent.click(screen.getByRole('button', { name: 'Write the shelf now' }))
  await screen.findByText('3 games on the shelf, 2 written, 1 removed.')
})

test('says which folder to mount', async () => {
  vi.mocked(getJson).mockResolvedValue({ ...shelf, set_up: false })
  render(<MediaShelfPanel />)
  await screen.findByText('/media-shelf')
  expect(screen.queryByRole('button', { name: 'Write the shelf now' })).toBeNull()
})
