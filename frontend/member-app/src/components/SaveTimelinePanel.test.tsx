import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import * as savesApi from '../api/saves'
import { SaveTimelinePanel } from './SaveTimelinePanel'

vi.mock('../api/saves', async () => ({
  ...(await vi.importActual('../api/saves')),
  fetchSaveOverview: vi.fn(),
  chooseSave: vi.fn(),
  restoreFromTimeline: vi.fn(),
  startPlaythrough: vi.fn(),
  updatePlaythrough: vi.fn(),
  removePlaythrough: vi.fn(),
}))
vi.mock('../utils/toast', () => ({ showToast: vi.fn() }))

const GAME = '11111111-1111-4111-8111-111111111111'

function entry(changes: Partial<savesApi.SaveTimelineEntry> = {}): savesApi.SaveTimelineEntry {
  return {
    kind: 'battery',
    at: new Date(Date.now() - 3600000).toISOString(),
    size_bytes: 8192,
    device: 'Steam Deck',
    current: true,
    played_seconds: 5400,
    slot_name: 'cloud-sram',
    revision: 2,
    version_id: null,
    ...changes,
  }
}

function overview(changes: object = {}) {
  vi.mocked(savesApi.fetchSaveOverview).mockResolvedValue({
    entries: [entry()],
    choices: [],
    playthroughs: [],
    ...changes,
  })
}

beforeEach(() => vi.clearAllMocks())

test('stays away for a game without saves', async () => {
  overview({ entries: [] })
  const { container } = render(<SaveTimelinePanel gameUuid={GAME} />)
  await waitFor(() => expect(savesApi.fetchSaveOverview).toHaveBeenCalled())
  expect(container).toBeEmptyDOMElement()
})

test('names the device and playtime, and restores an earlier version', async () => {
  const older = entry({ current: false, version_id: 9, device: 'Browser', played_seconds: 600 })
  overview({ entries: [entry(), older] })
  const onChanged = vi.fn()
  render(<SaveTimelinePanel gameUuid={GAME} onChanged={onChanged} />)
  expect(await screen.findByText(/1\.5 h played · Steam Deck · Current/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /^Restore Battery save/ }))
  expect(savesApi.restoreFromTimeline).toHaveBeenCalledWith(GAME, older)
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
})

test('puts two differing saves side by side and lets the member pick', async () => {
  const side = { device: 'Steam Deck', at: null, size_bytes: 8192, played_seconds: 60 }
  overview({
    choices: [
      { file_id: 4, path: 'saves/a.srm', device: side, library: { ...side, device: null } },
    ],
  })
  render(<SaveTimelinePanel gameUuid={GAME} />)
  const group = await screen.findByRole('group', { name: 'Two saves, pick one' })
  expect(within(group).getByText('On Steam Deck')).toBeInTheDocument()
  await userEvent.click(within(group).getByRole('button', { name: 'Use Oneirodex’s' }))
  expect(savesApi.chooseSave).toHaveBeenCalledWith(4, 'library')
})

test('starts, switches and deletes playthroughs', async () => {
  const run = { pinned: false, updated_at: null }
  overview({
    playthroughs: [
      { id: 1, name: 'First', active: false, ...run },
      { id: 2, name: 'Second', active: true, ...run },
    ],
  })
  render(<SaveTimelinePanel gameUuid={GAME} />)
  await userEvent.click(await screen.findByRole('button', { name: 'Switch to First' }))
  expect(savesApi.updatePlaythrough).toHaveBeenCalledWith(GAME, 1, { active: true })
  expect(screen.queryByRole('button', { name: 'Delete Second' })).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Delete First' }))
  expect(savesApi.removePlaythrough).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Delete First and its saves' }))
  expect(savesApi.removePlaythrough).toHaveBeenCalledWith(GAME, 1)

  await userEvent.click(screen.getByRole('button', { name: 'New playthrough' }))
  await userEvent.type(screen.getByLabelText('Name of the new playthrough'), 'No deaths{enter}')
  expect(savesApi.startPlaythrough).toHaveBeenCalledWith(GAME, 'No deaths')
})
