import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { HardlinkPipelinePanel } from './HardlinkPipelinePanel'
import { getJson, postJson } from '../api/adminApi'
import { confirmAction } from '@oneirodex/ui'

vi.mock('../api/adminApi', () => ({
  deleteJson: vi.fn(),
  getJson: vi.fn(),
  postJson: vi.fn(),
  putJson: vi.fn(),
}))
vi.mock('@oneirodex/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@oneirodex/ui')>()
  return { ...actual, confirmAction: vi.fn() }
})
afterEach(() => {
  vi.resetAllMocks()
})

const moduleOn = { enabled: true, db_enabled: true, env_enabled: false }

test('previews hardlinks without writes and requires confirmation before apply', async () => {
  vi.mocked(getJson).mockImplementation(async (url) =>
    url === '/api/arr/module'
      ? moduleOn
      : url === '/api/arr/status'
        ? {
            connectors: [],
            indexer_warnings: [],
            hardlink_pipeline_enabled: true,
            hardlink_helpers_enabled: true,
            hardlink_apply_allowed: true,
          }
        : null,
  )
  vi.mocked(postJson).mockImplementation(async (url) =>
    url === '/api/arr/hardlink/preview'
      ? {
          apply_allowed: true,
          count: 1,
          proposals: [
            {
              name: 'Completed title',
              source: '/downloads/title.iso',
              dest: '/games/title.iso',
              preview: { would_succeed: true, reasons: [] },
            },
          ],
        }
      : { applied: [{ name: 'Completed title' }], skipped: [] },
  )
  vi.mocked(confirmAction).mockResolvedValue(false)
  render(<HardlinkPipelinePanel />)
  fireEvent.change(await screen.findByLabelText('Library destination directory'), {
    target: { value: '/games' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Preview hardlinks' }))
  expect(await screen.findByRole('row', { name: /Completed title/ })).toBeInTheDocument()
  expect(postJson).toHaveBeenCalledWith('/api/arr/hardlink/preview', { library_dest_dir: '/games' })
  fireEvent.click(screen.getByRole('button', { name: 'Apply allowed proposals…' }))
  await waitFor(() =>
    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({ confirmLabel: 'Apply hardlinks' }),
    ),
  )
  expect(postJson).not.toHaveBeenCalledWith('/api/arr/hardlink/apply', expect.anything())
  vi.mocked(confirmAction).mockResolvedValue(true)
  fireEvent.click(screen.getByRole('button', { name: 'Apply allowed proposals…' }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith(
      '/api/arr/hardlink/apply',
      expect.objectContaining({ only_ok: true }),
    ),
  )
})

test('without the Arr module it explains what to turn on and offers no actions', async () => {
  vi.mocked(getJson).mockResolvedValue({ enabled: false, db_enabled: false, env_enabled: false })
  render(<HardlinkPipelinePanel />)
  expect(await screen.findByText(/Needs the Arr module/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Preview hardlinks' })).toBeNull()
})
