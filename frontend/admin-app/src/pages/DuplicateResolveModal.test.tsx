import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { postJson } from '../api/adminApi'
import { DuplicateResolveModal } from './DuplicateResolveModal'
import { folderDeleteBlocker, pathsOverlap } from './duplicateResolve'
import type { UnmatchedRow } from './scanUnmatchedTypes'

vi.mock('../api/adminApi', () => ({
  csrfHeaders: vi.fn(() => ({})),
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const dupe: UnmatchedRow = {
  id: 42,
  status: 'Duplicate',
  folder_path: '/games/snes/Chrono Quest (copy)',
  matched_game_uuid: 'game-1',
  matched_game: { uuid: 'game-1', name: 'Chrono Quest', path: '/games/snes/Chrono Quest' },
}

test('pathsOverlap catches the same folder and nesting, case and slash blind', () => {
  expect(pathsOverlap('/a/b', '/a/b/')).toBe(true)
  expect(pathsOverlap('C:\\Games\\X', 'c:/games/x/disc 2')).toBe(true)
  expect(pathsOverlap('/a/b', '/a/bc')).toBe(false)
  expect(pathsOverlap('', '/a')).toBe(false)
})

test('folderDeleteBlocker refuses when the kept copy is unknown or shares files', () => {
  expect(folderDeleteBlocker(dupe)).toBeNull()
  expect(folderDeleteBlocker({ ...dupe, matched_game: null, matched_game_uuid: null })).toMatch(
    /only copy/,
  )
  expect(
    folderDeleteBlocker({
      ...dupe,
      matched_game: { uuid: 'game-1', path: '/games/snes' },
    }),
  ).toMatch(/share files/)
  expect(folderDeleteBlocker({ ...dupe, status: 'Unmatched' })).toMatch(/Only Duplicate/)
})

test('defaults to keeping the library game without deleting files', async () => {
  vi.mocked(postJson).mockResolvedValue({})
  const onResolved = vi.fn()
  render(<DuplicateResolveModal row={dupe} onClose={() => {}} onResolved={onResolved} />)
  expect(screen.getByRole('radio', { name: /^Keep the library game Remove/ })).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: 'Keep library game' }))
  await waitFor(() => expect(onResolved).toHaveBeenCalled())
  expect(postJson).toHaveBeenCalledTimes(1)
  expect(postJson).toHaveBeenCalledWith('/api/unmatched_folders/42/fix', { action: 'merge' })
})

test('deleting the duplicate folder names the library copy to keep', async () => {
  vi.mocked(postJson).mockResolvedValue({})
  const onResolved = vi.fn()
  render(<DuplicateResolveModal row={dupe} onClose={() => {}} onResolved={onResolved} />)
  fireEvent.click(screen.getByRole('radio', { name: /delete this folder/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete folder' }))
  await waitFor(() => expect(onResolved).toHaveBeenCalled())
  expect(postJson).toHaveBeenCalledWith('/delete_folder', {
    folder_path: '/games/snes/Chrono Quest (copy)',
    keep_game_uuid: 'game-1',
  })
})

test('using the folder instead removes the library game, then imports the folder', async () => {
  vi.mocked(postJson).mockImplementation(async (url) =>
    String(url).endsWith('/retry_match') ? { matched: true, name: 'Chrono Quest' } : {},
  )
  const onResolved = vi.fn()
  render(<DuplicateResolveModal row={dupe} onClose={() => {}} onResolved={onResolved} />)
  fireEvent.click(screen.getByRole('radio', { name: /^Use this folder instead/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
  await waitFor(() => expect(onResolved).toHaveBeenCalled())
  expect(vi.mocked(postJson).mock.calls.map(([url]) => url)).toEqual([
    '/delete_game/game-1',
    '/api/unmatched_folders/42/fix',
    '/api/unmatched_folders/42/retry_match',
  ])
  expect(onResolved.mock.calls[0][0]).toMatch(/imported this folder as Chrono Quest/)
})

test('disk-deleting choices are disabled when the copies share files', () => {
  render(
    <DuplicateResolveModal
      row={{ ...dupe, matched_game: { uuid: 'game-1', path: '/games/snes' } }}
      onClose={() => {}}
      onResolved={() => {}}
    />,
  )
  expect(screen.getByRole('radio', { name: /delete this folder/ })).toBeDisabled()
  expect(screen.getByRole('radio', { name: /delete the library copy/ })).toBeDisabled()
  expect(screen.getByRole('radio', { name: /^Use this folder instead/ })).not.toBeDisabled()
})
