import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { RommImportPanel } from './RommImportPanel'

const getJson = vi.fn()
const postJson = vi.fn()
vi.mock('../api/adminApi', () => ({
  getJson: (...args: unknown[]) => getJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
}))

afterEach(() => {
  getJson.mockReset()
  postJson.mockReset()
})

test('lists RomM platforms, imports the ready ones and offers its matches', async () => {
  getJson.mockResolvedValueOnce({ waiting: 0 }).mockResolvedValue({ waiting: 3 })
  postJson.mockImplementation(async (url: string) => {
    if (url.endsWith('/preview')) {
      return {
        platforms: [
          {
            fs_slug: 'snes',
            name: 'Super Nintendo',
            rom_count: 12,
            platform: 'SNES',
            folder: '/storage/romm/roms/snes',
            already_a_library: false,
            ready: true,
          },
          {
            fs_slug: 'n64',
            name: 'Nintendo 64',
            rom_count: 4,
            platform: 'N64',
            folder: null,
            already_a_library: false,
            ready: false,
          },
        ],
      }
    }
    if (url.endsWith('/import'))
      return { created: [{ fs_slug: 'snes' }], skipped: [], match_hints: 9 }
    return { matched: 3, failed: [] }
  })
  render(<RommImportPanel />)
  fireEvent.change(screen.getByLabelText(/^RomM address/), {
    target: { value: 'http://romm:8080' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Connect and list platforms' }))
  expect(await screen.findByText(/Super Nintendo \(12 games\)/)).toBeTruthy()
  expect(screen.getByText(/Nintendo 64 \(4 games\) · Folder not found/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Create 1 libraries and scan' }))
  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith(
      '/api/admin/romm/import',
      expect.objectContaining({ platforms: ['snes'] }),
    ),
  )
  expect(await screen.findByText(/Kept 9 RomM matches/)).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: /Use RomM's matches for 3/ }))
  expect(await screen.findByText('Matched 3 folders.')).toBeTruthy()
})
