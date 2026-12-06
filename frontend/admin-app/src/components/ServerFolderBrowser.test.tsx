import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { getJson } from '../api/adminApi'
import { ServerFolderBrowser } from './ServerFolderBrowser'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn() }))

test('browses the most specific mounted root for an existing absolute path', async () => {
  vi.mocked(getJson)
    .mockResolvedValueOnce({
      roots: [
        { id: 'storage', label: 'Storage', path: '/storage', default: true },
        { id: 'pc', label: 'PC', path: '/storage/pc' },
      ],
    })
    .mockResolvedValueOnce([{ name: 'Updates', isDir: true }])
  render(<ServerFolderBrowser open onClose={() => {}} absoluteStart="/storage/pc/Sample Game" />)
  expect(await screen.findByRole('button', { name: 'Updates' })).toBeInTheDocument()
  expect(getJson).toHaveBeenCalledWith('/api/browse_folders_ss?root=pc&path=Sample+Game')
  expect(screen.queryByRole('button', { name: 'Use this folder' })).toBeNull()
})
