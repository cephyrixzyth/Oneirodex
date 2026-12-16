import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { getJson, postJson } from '../../api/adminApi'
import { ImagesMissingCoversPanel } from './ImagesMissingCoversPanel'

vi.mock('../../api/adminApi', () => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

test('fixes a missing cover in two clicks: Fix cover, then a cover', async () => {
  vi.mocked(getJson).mockResolvedValue({ providers: [], sources: [] })
  vi.mocked(postJson).mockImplementation(async (url) => {
    if (String(url) === '/admin/api/covers/search')
      return {
        candidates: [
          {
            id: 'sgdb-1',
            url: 'https://img.test/c1.png',
            name: 'Hollow Knight',
            provider: 'steamgriddb',
          },
        ],
      }
    return { filename: 'cover.png' }
  })
  const onFixed = vi.fn()
  render(
    <ImagesMissingCoversPanel
      missingCovers={[{ uuid: 'game-hk', name: 'Hollow Knight', score: 60 }]}
      missingError=""
      syncGameParam={vi.fn()}
      onFixed={onFixed}
    />,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Fix cover' }))
  const dialog = await screen.findByRole('dialog', { name: /Fix cover · Hollow Knight/ })
  // The covers are searched without another click.
  const cover = await within(dialog).findByRole('button', { name: /Hollow Knight/ })
  expect(postJson).toHaveBeenCalledWith('/admin/api/covers/search', {
    game_uuid: 'game-hk',
    query: 'Hollow Knight',
    providers: ['steamgriddb'],
    limit: 16,
  })
  fireEvent.click(cover)

  await waitFor(() =>
    expect(postJson).toHaveBeenCalledWith('/admin/api/covers/apply', {
      game_uuid: 'game-hk',
      url: 'https://img.test/c1.png',
      provider: 'steamgriddb',
    }),
  )
  expect(await screen.findByText('New cover applied to Hollow Knight.')).toBeInTheDocument()
  expect(onFixed).toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
