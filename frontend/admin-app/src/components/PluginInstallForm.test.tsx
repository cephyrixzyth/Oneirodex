import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { PluginInstallForm } from './PluginInstallForm'

const found = {
  slug: 'ping',
  name: 'Ping',
  events: ['scan'],
  command: ['python3', 'ping.py'],
  webhook: null,
  sha256: 'abc123',
  files: [{ path: 'ping.py', size: 12 }],
  replaces: false,
  same: false,
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ package: found })),
  )
})

it('shows what is inside before it installs exactly that', async () => {
  const onInstalled = vi.fn()
  render(<PluginInstallForm enabled onInstalled={onInstalled} />)
  fireEvent.change(screen.getByLabelText('Link to a zip'), {
    target: { value: 'https://example.com/ping.zip' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Look inside' }))
  expect(await screen.findByText('python3 ping.py')).toBeInTheDocument()
  expect(onInstalled).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Install Ping' }))
  await waitFor(() => expect(onInstalled).toHaveBeenCalled())
  expect(String(vi.mocked(fetch).mock.calls.at(-1)?.[0])).toContain('install=abc123')
  expect(screen.getByText(/installed and off/)).toBeInTheDocument()
})

it('explains the switch while installing is off', () => {
  render(<PluginInstallForm enabled={false} onInstalled={vi.fn()} />)
  expect(screen.getByText('ENABLE_PLUGIN_INSTALL=true')).toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
