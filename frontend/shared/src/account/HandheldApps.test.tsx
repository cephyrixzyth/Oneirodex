import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { HandheldApps } from './HandheldApps'

const api = vi.hoisted(() => ({ createHandheldPassword: vi.fn(), getHandheldApps: vi.fn() }))
vi.mock('../handheldAppsApi.js', () => api)

beforeEach(() => vi.clearAllMocks())

test('makes a password for a handheld and shows it once', async () => {
  api.getHandheldApps.mockResolvedValue({ enabled: true, username: 'mira', address: 'http://nas' })
  api.createHandheldPassword.mockResolvedValue({ username: 'mira', password: 'abcd-efgh' })
  render(<HandheldApps />)
  fireEvent.change(await screen.findByLabelText('Handheld name'), { target: { value: 'Miyoo' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create password' }))
  expect(await screen.findByText('abcd-efgh')).toBeInTheDocument()
  expect(api.createHandheldPassword).toHaveBeenCalledWith('Miyoo')
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByText('abcd-efgh')).toBeNull()
})

test('says nothing while the server has it off', async () => {
  api.getHandheldApps.mockResolvedValue({ enabled: false, username: 'mira', address: '' })
  const { container } = render(<HandheldApps />)
  await waitFor(() => expect(api.getHandheldApps).toHaveBeenCalled())
  expect(container).toBeEmptyDOMElement()
})
