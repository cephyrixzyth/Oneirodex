import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { NoctifluxPanel, formatBytes } from './NoctifluxPanel'
import { getJson, postJson, putJson } from '../api/adminApi'

vi.mock('../api/adminApi', () => ({
  deleteJson: vi.fn(),
  getJson: vi.fn(),
  postJson: vi.fn(),
  putJson: vi.fn(),
}))
afterEach(() => {
  vi.resetAllMocks()
})

const catalog = [
  {
    key: 'chd',
    label: 'Compress discs to CHD',
    kind: 'game',
    sources: ['.cue'],
    output: '.chd',
    blueprint_id: null,
  },
  {
    key: 'download',
    label: 'Unpack downloads',
    kind: 'download',
    sources: [],
    output: null,
    blueprint_id: null,
  },
]

const settings = {
  enabled: true,
  url: 'http://noctiflux:8787',
  token_configured: true,
  path_map: '',
  originals: 'keep',
  originals_dir: '/storage/originals',
  forget_finished: true,
  recipes: { chd: 'bp-chd' },
  recipe_catalog: catalog,
  ready: true,
}

const jobs = [
  {
    uuid: 'job-1',
    kind: 'game',
    recipe: 'chd',
    status: 'failed',
    game_name: 'Vagrant Story',
    source_path: '/storage/roms/psx/Vagrant Story.cue',
    output_path: null,
    bytes_before: 700 * 1024 * 1024,
    bytes_after: null,
    message: 'chdman is not installed',
    created_at: '2026-12-17T08:00:00Z',
  },
]

function mockLoad() {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url === '/api/admin/noctiflux') {
      return {
        settings,
        jobs,
        summary: { converted: 2, bytes_saved: 900 * 1024 * 1024, active: 0, failed: 1 },
      }
    }
    if (url === '/api/admin/noctiflux/downloads') {
      return {
        downloads: [
          {
            name: 'Some Game',
            content_path: '/downloads/Some Game',
            exists: true,
            noctiflux_status: null,
          },
        ],
        libraries: [{ uuid: 'lib-1', name: 'PC games' }],
      }
    }
    return null
  })
}

test('saves settings without resending the saved token', async () => {
  mockLoad()
  vi.mocked(putJson).mockResolvedValue({ settings: { ...settings, path_map: '/a=>/b' } })
  render(<NoctifluxPanel />)
  const pathMap = await screen.findByLabelText('Path map')
  fireEvent.change(pathMap, { target: { value: '/a=>/b' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Noctiflux settings' }))
  await waitFor(() => expect(putJson).toHaveBeenCalled())
  const [url, body] = vi.mocked(putJson).mock.calls[0]
  expect(url).toBe('/api/admin/noctiflux')
  expect(body).toMatchObject({ token: '***', path_map: '/a=>/b', recipes: { chd: 'bp-chd' } })
  expect(await screen.findByText('Noctiflux settings saved.')).toBeInTheDocument()
})

test('lists jobs and sends a failed one again', async () => {
  mockLoad()
  vi.mocked(postJson).mockResolvedValue({ job: { ...jobs[0], status: 'queued' } })
  render(<NoctifluxPanel />)
  expect(await screen.findByText('chdman is not installed', { exact: false })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /send again/i }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/admin/noctiflux/jobs/job-1/retry'),
  )
  // The panel reloads its jobs after the retry.
  await waitFor(() =>
    expect(
      vi.mocked(getJson).mock.calls.filter(([url]) => url === '/api/admin/noctiflux'),
    ).toHaveLength(2),
  )
  expect(await screen.findByRole('button', { name: /send again/i })).toBeEnabled()
})

test('sends a finished download to the chosen library', async () => {
  mockLoad()
  vi.mocked(postJson).mockResolvedValue({ job: { status: 'sent' } })
  render(<NoctifluxPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'List finished downloads' }))
  const select = await screen.findByLabelText('Library for Some Game')
  fireEvent.change(select, { target: { value: 'lib-1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send to Noctiflux' }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/api/admin/noctiflux/downloads', {
      content_path: '/downloads/Some Game',
      library_uuid: 'lib-1',
      name: 'Some Game',
    }),
  )
  expect(await screen.findByText('Some Game sent to Noctiflux.')).toBeInTheDocument()
  await waitFor(() =>
    expect(
      vi.mocked(getJson).mock.calls.filter(([url]) => url === '/api/admin/noctiflux'),
    ).toHaveLength(2),
  )
})

test('formats byte counts', () => {
  expect(formatBytes(null)).toBe('—')
  expect(formatBytes(512)).toBe('512 B')
  expect(formatBytes(1536)).toBe('1.5 KB')
  expect(formatBytes(-2 * 1024 * 1024)).toBe('-2.0 MB')
})
