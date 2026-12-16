import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AppUpdateNotice } from './AppUpdateNotice'

const getJson = vi.fn()
vi.mock('../api/adminApi', () => ({ getJson: (...args: unknown[]) => getJson(...args) }))

beforeEach(() => window.localStorage.clear())
afterEach(() => getJson.mockReset())

test('shows a newer release and remembers a dismiss', async () => {
  getJson.mockResolvedValue({
    enabled: true,
    current: '1.7.6',
    latest: 'v1.8.0',
    newer: true,
    url: 'https://github.com/cephyrixzyth/oneirodex/releases/tag/v1.8.0',
    update_command: 'docker compose pull && docker compose up -d',
  })
  render(<AppUpdateNotice />)
  expect(await screen.findByText('Oneirodex 1.8.0 is out.')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
  expect(screen.queryByText('Oneirodex 1.8.0 is out.')).toBeNull()
  expect(window.localStorage.getItem('od-admin-update-dismissed')).toBe('v1.8.0')
})

test('stays silent when up to date', async () => {
  getJson.mockResolvedValue({ enabled: true, current: '1.8.0', latest: 'v1.8.0', newer: false })
  const { container } = render(<AppUpdateNotice />)
  await Promise.resolve()
  expect(container.textContent).toBe('')
})
