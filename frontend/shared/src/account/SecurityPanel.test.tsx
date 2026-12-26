import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { SecurityPanel } from './SecurityPanel'

const api = vi.hoisted(() => ({
  getSecurity: vi.fn(),
  startTwoFactor: vi.fn(),
  confirmTwoFactor: vi.fn(),
  renewRecoveryCodes: vi.fn(),
  turnOffTwoFactor: vi.fn(),
  addPasskey: vi.fn(),
  removePasskey: vi.fn(),
}))
const usable = vi.hoisted(() => ({ passkeysUsable: vi.fn(() => true) }))
vi.mock('../securityApi.js', () => api)
vi.mock('../passkeys.js', () => usable)

const OFF = { two_factor: false, recovery_codes_left: 0, passkeys: [] }

beforeEach(() => {
  vi.clearAllMocks()
  usable.passkeysUsable.mockReturnValue(true)
  api.getSecurity.mockResolvedValue(OFF)
})

async function enterPassword() {
  fireEvent.change(await screen.findByLabelText('Current password'), { target: { value: 'pw' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
}

test('sets up an authenticator app and shows the recovery codes once', async () => {
  api.startTwoFactor.mockResolvedValue({ secret: 'ABCDEFGH', uri: '', qr: 'data:image/svg+xml,' })
  api.confirmTwoFactor.mockResolvedValue({ recovery_codes: ['aaaa-bbbb'] })
  render(<SecurityPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Set up' }))
  await enterPassword()
  expect(await screen.findByText('ABCD EFGH')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Code from the app'), { target: { value: '123456' } })
  fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
  expect(await screen.findByText('aaaa-bbbb')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'I saved them' }))
  expect(screen.queryByText('aaaa-bbbb')).toBeNull()
})

test('a wrong password keeps the form open', async () => {
  api.addPasskey.mockRejectedValue(new Error('That is not your current password.'))
  render(<SecurityPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }))
  await enterPassword()
  expect(await screen.findByRole('alert')).toHaveTextContent('That is not your current password.')
  expect(screen.getByLabelText('Current password')).toBeInTheDocument()
})

test('says why passkeys are missing on a plain http address', async () => {
  usable.passkeysUsable.mockReturnValue(false)
  render(<SecurityPanel />)
  expect(await screen.findByText(/need an https:\/\/ address/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add a passkey' })).toBeNull()
})
