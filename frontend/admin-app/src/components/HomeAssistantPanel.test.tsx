import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { getJson, postJson } from '../api/adminApi'
import { HomeAssistantPanel } from './HomeAssistantPanel'
import { LanCachePanel } from './LanCachePanel'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))

const settings = {
  enabled: true,
  host: '10.0.0.2',
  port: 1883,
  tls: false,
  username: 'ha',
  prefix: 'homeassistant',
  names: true,
  has_password: true,
  last_error: null,
}

test('keeps the saved password unless it is replaced or removed', async () => {
  vi.mocked(getJson).mockResolvedValue({ settings })
  vi.mocked(postJson).mockResolvedValue({ settings })
  render(<HomeAssistantPanel />)
  const save = await screen.findByRole('button', { name: 'Save Home Assistant' })
  await userEvent.click(save)
  expect(postJson).toHaveBeenLastCalledWith(
    '/api/admin/home-assistant',
    expect.objectContaining({ host: '10.0.0.2', password: null }),
  )
  expect(await screen.findByText(/^Saved and sent/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remove the saved password' }))
  await userEvent.click(save)
  expect(postJson).toHaveBeenLastCalledWith(
    '/api/admin/home-assistant',
    expect.objectContaining({ password: '' }),
  )
})

test('says when the broker could not be reached', async () => {
  vi.mocked(getJson).mockResolvedValue({ settings })
  vi.mocked(postJson).mockResolvedValue({ settings: { ...settings, last_error: 'Refused' } })
  render(<HomeAssistantPanel />)
  await userEvent.click(await screen.findByRole('button', { name: 'Save Home Assistant' }))
  expect(await screen.findByText(/could not be reached: Refused/)).toBeInTheDocument()
})

test('explains how to connect a download cache, then lists what it saved', async () => {
  const empty = { set_up: false, folder: '/lancache-logs', read_at: null, services: [] }
  vi.mocked(getJson).mockResolvedValue(empty)
  const { unmount } = render(<LanCachePanel />)
  expect(await screen.findByText('/lancache-logs')).toBeInTheDocument()
  unmount()
  vi.mocked(getJson).mockResolvedValue({
    ...empty,
    set_up: true,
    services: [
      {
        service: 'steam',
        stored_bytes: 1024 ** 3,
        served_bytes: 5 * 1024 ** 3,
        last_used_at: '2026-01-01T00:00:00+00:00',
      },
    ],
  })
  render(<LanCachePanel />)
  expect(await screen.findByRole('cell', { name: '5.0 GB' })).toBeInTheDocument()
})
