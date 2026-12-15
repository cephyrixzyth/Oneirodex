import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { PluginsPage } from './PluginsPage'
import { getJson, postJson } from '../api/adminApi'
vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))
afterEach(() => vi.resetAllMocks())

const HOOKS = { enabled: false, dir: 'config/hooks', events: ['scan'], hooks: [], runs: [] }

/** Answer the hook panel by URL so each test only describes the registry. */
function registry(...answers: Array<() => Promise<unknown>>) {
  let index = 0
  vi.mocked(getJson).mockImplementation(async (url: string) => {
    if (url === '/api/admin/plugin_hooks') return HOOKS
    const answer = answers[Math.min(index, answers.length - 1)]
    index += 1
    return answer()
  })
}

test('registry uses a captioned, named table and retains sorting/filtering', async () => {
  registry(async () => ({
    plugins: [
      { id: 'review-b', name: 'Review metadata', category: 'metadata', status: 'ready' },
      { id: 'review-a', name: 'Review export', category: 'export', status: 'built-in' },
    ],
  }))
  render(<PluginsPage />)
  const table = await screen.findByRole('table', { name: 'Registered plugins and connectors' })
  expect(table).toBeInTheDocument()
  const region = screen.getByRole('region', { name: 'Plugins and connectors table' })
  expect(region).toHaveAttribute('tabindex', '0')
  expect(table.querySelector('tbody tr')).toHaveTextContent('Review export')
  fireEvent.change(screen.getByRole('searchbox', { name: 'Filter table rows' }), {
    target: { value: 'metadata' },
  })
  expect(screen.queryByText('Review export')).not.toBeInTheDocument()
  expect(screen.getByText('Review metadata')).toBeInTheDocument()
})

test('failure stops loading and retry recovers real empty state', async () => {
  registry(
    async () => {
      throw new Error('Registry unavailable')
    },
    async () => ({ plugins: [] }),
  )
  render(<PluginsPage />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load plugins.')
  expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading plugins' }))
  expect(await screen.findByText('No plugins registered.')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('malformed response does not pretend registry is empty', async () => {
  registry(async () => ({ plugins: 'bad' }))
  render(<PluginsPage />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load plugins.')
  expect(screen.queryByText('No plugins registered.')).not.toBeInTheDocument()
})

test('unmount aborts the pending registry fetch', () => {
  registry(() => new Promise(() => {}))
  const { unmount } = render(<PluginsPage />)
  const call = vi.mocked(getJson).mock.calls.find(([url]) => url === '/api/plugins')
  const options = call?.[1]
  expect(options?.signal?.aborted).toBe(false)
  unmount()
  expect(options?.signal?.aborted).toBe(true)
})

test('event hooks list installed hooks and test-run one', async () => {
  const hook = {
    slug: 'ping',
    name: 'Scan ping',
    events: ['scan'],
    command: ['python3', 'ping.py'],
    timeout_s: 30,
    error: null,
  }
  vi.mocked(getJson).mockImplementation(async (url: string) =>
    url === '/api/plugins' ? { plugins: [] } : { ...HOOKS, enabled: true, hooks: [hook] },
  )
  vi.mocked(postJson).mockResolvedValue({ run: {} })
  render(<PluginsPage />)
  const button = await screen.findByRole('button', { name: 'Test Scan ping' })
  fireEvent.click(button)
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/admin/plugin_hooks', { slug: 'ping' }),
  )
  // The panel reloads its status after a run.
  await waitFor(() =>
    expect(
      vi.mocked(getJson).mock.calls.filter(([url]) => url === '/api/admin/plugin_hooks'),
    ).toHaveLength(2),
  )
  expect(await screen.findByText(/Hooks are on/)).toBeInTheDocument()
})
