import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { DiskHealthPanel } from './DiskHealthPanel'

afterEach(() => {
  vi.restoreAllMocks()
})

test('reports identical, loose and missing files from the read-only endpoint', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(
      JSON.stringify({
        ok: true,
        identical: [
          {
            hash_kind: 'sha1',
            hash: 'aa',
            games: [
              { uuid: 'g1', name: 'Alpha (USA)', path: '/r/Alpha.sfc' },
              { uuid: 'g2', name: 'Alpha (Copy)', path: '/r/Copy.sfc' },
            ],
          },
        ],
        loose_files: [
          { library_name: 'SNES', path: '/r/Stray.sfc', name: 'Stray.sfc', size: 2048 },
        ],
        missing_paths: [],
        limit: 500,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  )
  render(<DiskHealthPanel />)
  await userEvent.click(screen.getByRole('button', { name: 'Check disks' }))

  expect(await screen.findByText('Alpha (USA) · Alpha (Copy)')).toBeInTheDocument()
  expect(screen.getByText('/r/Stray.sfc')).toBeInTheDocument()
  expect(screen.getByText('2.0 KB')).toBeInTheDocument()
  expect(screen.getByText("Every game's files were found at the last scan.")).toBeInTheDocument()
  expect(String(fetchMock.mock.calls[0][0])).toContain('/api/library_tools/disk_health')
})
