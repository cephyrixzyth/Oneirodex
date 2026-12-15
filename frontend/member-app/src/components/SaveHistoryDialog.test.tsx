import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import * as savesApi from '../api/saves'
import { SaveHistoryDialog, formatSaveSize } from './SaveHistoryDialog'

vi.mock('../api/saves', async () => {
  const actual = await vi.importActual('../api/saves')
  return {
    ...actual,
    fetchSaveHistory: vi.fn(),
    restoreSaveVersion: vi.fn(),
  }
})

vi.mock('../utils/toast', () => ({
  showToast: vi.fn(),
}))

const GAME_UUID = '11111111-1111-4111-8111-111111111111'
const SAVE: savesApi.GameSave = {
  id: 7,
  game_uuid: GAME_UUID,
  slot_name: 'cloud-sram',
  filename: 'game.srm',
  size_bytes: 8192,
  encrypted: false,
  revision: 4,
  updated_at: new Date(Date.now() - 5 * 60000).toISOString(),
  is_state: false,
}
const OLD = { id: 31, filename: 'game.srm', size_bytes: 4096, retained_at: '2026-12-01T10:00:00Z' }

beforeEach(() => {
  vi.mocked(savesApi.fetchSaveHistory).mockReset()
  vi.mocked(savesApi.restoreSaveVersion).mockReset()
})

test('formats sizes for people', () => {
  expect(formatSaveSize(512)).toBe('512 B')
  expect(formatSaveSize(2048)).toBe('2.0 KB')
  expect(formatSaveSize(3 * 1024 * 1024)).toBe('3.0 MB')
})

test('previews a version before restoring it with the current revision', async () => {
  vi.mocked(savesApi.fetchSaveHistory).mockResolvedValue({ versions: [OLD], nextBefore: null })
  vi.mocked(savesApi.restoreSaveVersion).mockResolvedValue({ ...SAVE, revision: 5 })
  const onRestored = vi.fn()
  render(
    <SaveHistoryDialog
      gameUuid={GAME_UUID}
      save={SAVE}
      canRestore
      onClose={vi.fn()}
      onRestored={onRestored}
    />,
  )
  const preview = await screen.findByRole('button', { name: /Preview restoring the version/ })
  expect(savesApi.restoreSaveVersion).not.toHaveBeenCalled()
  await userEvent.click(preview)

  const panel = screen.getByTestId('save-restore-preview')
  expect(panel).toHaveTextContent('8.0 KB')
  expect(panel).toHaveTextContent('4.0 KB')
  expect(panel).toHaveTextContent('smaller than your current save')
  expect(panel).toHaveTextContent('switch back later')

  await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
  await waitFor(() => expect(onRestored).toHaveBeenCalled())
  expect(savesApi.restoreSaveVersion).toHaveBeenCalledWith(GAME_UUID, 'cloud-sram', 31, 4)
})

test('explains a conflict when the save changed meanwhile', async () => {
  vi.mocked(savesApi.fetchSaveHistory).mockResolvedValue({ versions: [OLD], nextBefore: null })
  vi.mocked(savesApi.restoreSaveVersion).mockRejectedValue(
    Object.assign(new Error('Revision mismatch'), { status: 409 }),
  )
  const onRestored = vi.fn()
  render(
    <SaveHistoryDialog
      gameUuid={GAME_UUID}
      save={SAVE}
      canRestore
      onClose={vi.fn()}
      onRestored={onRestored}
    />,
  )
  await userEvent.click(await screen.findByRole('button', { name: /Preview restoring/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Restore this version' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('changed after you opened it')
  expect(onRestored).not.toHaveBeenCalled()
})

test('hides restore for read-only members and pages older versions', async () => {
  vi.mocked(savesApi.fetchSaveHistory)
    .mockResolvedValueOnce({ versions: [OLD], nextBefore: 31 })
    .mockResolvedValueOnce({
      versions: [{ ...OLD, id: 12, retained_at: '2026-11-01T10:00:00Z' }],
      nextBefore: null,
    })
  render(
    <SaveHistoryDialog
      gameUuid={GAME_UUID}
      save={SAVE}
      canRestore={false}
      onClose={vi.fn()}
      onRestored={vi.fn()}
    />,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Show older' }))
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(2))
  expect(savesApi.fetchSaveHistory).toHaveBeenLastCalledWith(GAME_UUID, 'cloud-sram', {
    before: 31,
  })
  expect(screen.queryByRole('button', { name: /Preview restoring/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull()
})
