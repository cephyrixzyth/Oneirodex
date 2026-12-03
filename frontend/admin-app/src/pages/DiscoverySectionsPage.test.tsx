import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { DiscoverySectionsPage } from './DiscoverySectionsPage'
import { getJson, postJson, putJson, deleteJson } from '../api/adminApi'
import { confirmAction } from '@oneirodex/ui'
vi.mock('../api/adminApi', () => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
  putJson: vi.fn(),
  deleteJson: vi.fn(),
}))
vi.mock('@oneirodex/ui', async (original) => ({ ...(await original()), confirmAction: vi.fn() }))
vi.mock('../components/ServerSettingsPanel', () => ({ ServerSettingsPanel: () => null }))
afterEach(() => vi.resetAllMocks())
const seed = {
  id: 1,
  name: 'Libraries',
  section_type: 'seed',
  count: 3,
  description: '',
  is_visible: true,
  is_live: true,
  config: {},
  layout: 'shelf',
  starts_at: null,
  ends_at: null,
  pin_rank: null,
}
const custom = {
  ...seed,
  id: 2,
  name: 'Review shelf',
  section_type: 'custom',
  count: 1,
  description: 'Manual game list',
  config: { mode: 'manual', game_uuids: ['game-one'] },
}
const state = {
  sections: [seed, custom],
  libraries: [{ uuid: 'library-one', name: 'Review library' }],
  platforms: [{ id: 'NES', label: 'Nintendo' }],
  genres: [{ name: 'Review genre' }],
  max_games: 60,
}

async function openShelfActions(name: string) {
  const checkbox = await screen.findByRole('checkbox', { name: `Visible ${name}` })
  const row = checkbox.closest('li')!
  fireEvent.click(within(row).getByText('Actions'))
  return row
}

test('keyboard order/visibility preserve builtin restrictions and Live refresh', async () => {
  vi.mocked(getJson)
    .mockResolvedValueOnce(state)
    .mockResolvedValueOnce({
      ...state,
      sections: [{ ...seed, is_visible: false, is_live: false }, custom],
    })
    .mockResolvedValueOnce(state)
  vi.mocked(postJson).mockResolvedValue({ ok: true })
  render(<DiscoverySectionsPage />)
  const checkbox = await screen.findByRole('checkbox', { name: 'Visible Libraries' })
  const builtinRow = checkbox.closest('li')!
  expect(within(builtinRow).queryByRole('button', { name: 'Delete Libraries' })).toBeNull()
  fireEvent.click(within(builtinRow).getByText('Actions'))
  expect(within(builtinRow).getByRole('button', { name: 'Move Libraries up' })).toBeDisabled()
  fireEvent.click(checkbox)
  await waitFor(() => expect(checkbox).not.toBeChecked())
  await waitFor(() => expect(checkbox).toBeEnabled())
  fireEvent.click(checkbox)
  await waitFor(() => expect(checkbox).toBeChecked())
  await waitFor(() => expect(checkbox).toBeEnabled())
  expect(within(checkbox.closest('li')!).getByText('3 items')).toBeInTheDocument()
  const customRow = await openShelfActions('Review shelf')
  fireEvent.click(within(customRow).getByRole('button', { name: 'Move Review shelf up' }))
  expect(await screen.findByText('Shelf order saved.')).toBeInTheDocument()
  expect(postJson).toHaveBeenLastCalledWith('/admin/api/discovery_sections/order', {
    sections: [
      { id: 2, order: 0 },
      { id: 1, order: 1 },
    ],
  })
})

test('shelf action controls follow the disclosure in a predictable keyboard order', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  const user = userEvent.setup()
  render(<DiscoverySectionsPage />)

  const checkbox = await screen.findByRole('checkbox', { name: 'Visible Review shelf' })
  const row = checkbox.closest('li')!
  const disclosure = within(row).getByText('Actions')
  fireEvent.click(disclosure)
  expect(row.querySelector('details')).toHaveAttribute('open')
  disclosure.focus()
  expect(disclosure).toHaveFocus()

  const moveUp = within(row).getByRole('button', { name: 'Move Review shelf up' })
  const moveDown = within(row).getByRole('button', { name: 'Move Review shelf down' })
  expect(moveDown).toBeDisabled()
  const orderedActions = [
    moveUp,
    within(row).getByRole('button', { name: 'Schedule and pin Review shelf' }),
    within(row).getByRole('button', { name: 'Edit Review shelf' }),
    within(row).getByRole('button', { name: 'Delete Review shelf' }),
  ]
  for (const action of orderedActions) {
    await user.tab()
    expect(action).toHaveFocus()
  }

  await user.tab({ shift: true })
  expect(orderedActions.at(-2)).toHaveFocus()
})

test('pointer drag reorders shelves and persists the complete order', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  vi.mocked(postJson).mockResolvedValue({ ok: true })
  render(<DiscoverySectionsPage />)

  const source = await screen.findByRole('button', { name: 'Drag Libraries to reorder' })
  expect(source.querySelector('svg')).toHaveAttribute('data-icon', 'grip')
  expect(source).not.toHaveTextContent('Drag')
  const target = screen
    .getByRole('list', { name: 'Discovery shelf order' })
    .querySelectorAll('li')[1]
  expect(target).toBeTruthy()
  const dataTransfer = {
    effectAllowed: 'none',
    dropEffect: 'none',
    setData: vi.fn(),
    getData: vi.fn(() => '0'),
  }
  fireEvent.dragStart(source, { dataTransfer })
  fireEvent.dragOver(target!, { dataTransfer })
  fireEvent.drop(target!, { dataTransfer })

  expect(await screen.findByText('Shelf order saved.')).toBeInTheDocument()
  expect(postJson).toHaveBeenCalledWith('/admin/api/discovery_sections/order', {
    sections: [
      { id: 2, order: 0 },
      { id: 1, order: 1 },
    ],
  })
})

test('manual search adds local results and UUID/order controls stay synchronized', async () => {
  vi.mocked(getJson)
    .mockResolvedValueOnce(state)
    .mockResolvedValueOnce([{ uuid: 'game-two', name: 'Review game' }])
    .mockResolvedValueOnce(state)
  vi.mocked(postJson).mockResolvedValue({ section: custom })
  render(<DiscoverySectionsPage />)
  await openShelfActions('Review shelf')
  fireEvent.click(screen.getByRole('button', { name: 'Add shelf' }))
  const dialog = screen.getByRole('dialog', { name: 'Add discovery shelf' })
  fireEvent.change(within(dialog).getByLabelText('Shelf name'), {
    target: { value: 'Manual Review' },
  })
  fireEvent.change(within(dialog).getByLabelText('Add games'), { target: { value: 'Review game' } })
  fireEvent.keyDown(within(dialog).getByLabelText('Add games'), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('button', { name: 'Add Review game' }))
  expect(within(dialog).getByLabelText('Game UUIDs')).toHaveValue('game-two')
  fireEvent.change(within(dialog).getByLabelText('Game UUIDs'), {
    target: { value: 'game-one,game-two' },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move selected Review game up' }))
  expect(within(dialog).getByLabelText('Game UUIDs')).toHaveValue('game-two\ngame-one')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save shelf' }))
  expect(await screen.findByText('Shelf saved.')).toBeInTheDocument()
  expect(postJson).toHaveBeenCalledWith('/admin/api/discovery_sections', {
    name: 'Manual Review',
    mode: 'manual',
    game_uuids: ['game-two', 'game-one'],
  })
  expect(getJson).toHaveBeenCalledWith('/api/search?query=Review%20game')
})

test.each([
  ['library', 'library-one'],
  ['platform', 'NES'],
  ['genre', 'Review genre'],
])('filter %s preserves payload and ignores oversized manual draft', async (type, value) => {
  vi.mocked(getJson).mockResolvedValue(state)
  vi.mocked(putJson).mockResolvedValue({ section: custom })
  render(<DiscoverySectionsPage />)
  const row = await openShelfActions('Review shelf')
  fireEvent.click(within(row).getByRole('button', { name: 'Edit Review shelf' }))
  const dialog = screen.getByRole('dialog', { name: 'Edit discovery shelf' })
  fireEvent.change(within(dialog).getByLabelText('Game UUIDs'), {
    target: { value: Array.from({ length: 61 }, (_, index) => `game-${index}`).join('\n') },
  })
  expect(within(dialog).getByRole('button', { name: 'Save shelf' })).toBeDisabled()
  fireEvent.click(within(dialog).getByLabelText('Filter', { exact: true }))
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Filter by' }), {
    target: { value: type },
  })
  expect(within(dialog).getByRole('combobox', { name: 'Filter value' })).toHaveValue(value)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save shelf' }))
  expect(await screen.findByText('Shelf saved.')).toBeInTheDocument()
  expect(putJson).toHaveBeenCalledWith('/admin/api/discovery_sections/2', {
    name: 'Review shelf',
    mode: 'filter',
    filter_type: type,
    filter_value: value,
  })
})

test('schedule UTC and pin controls keep separate save/clear operations', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  vi.mocked(putJson).mockResolvedValue({ section: custom })
  render(<DiscoverySectionsPage />)
  const row = await openShelfActions('Review shelf')
  fireEvent.click(within(row).getByRole('button', { name: 'Schedule and pin Review shelf' }))
  const dialog = screen.getByRole('dialog', { name: 'Schedule and pin Review shelf' })
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Shelf layout' }), {
    target: { value: 'hero' },
  })
  fireEvent.change(within(dialog).getByLabelText('Starts at (UTC)'), {
    target: { value: '2026-10-10T10:00' },
  })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save schedule' }))
  expect(await screen.findByText('Shelf schedule saved.')).toBeInTheDocument()
  expect(putJson).toHaveBeenCalledWith('/admin/api/discovery_sections/2/schedule', {
    layout: 'hero',
    starts_at: '2026-10-10T10:00Z',
    ends_at: null,
  })
  fireEvent.change(within(dialog).getByLabelText('Pin rank'), { target: { value: '2' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save pin' }))
  expect(await screen.findByText('Shelf pin saved.')).toBeInTheDocument()
  expect(putJson).toHaveBeenLastCalledWith('/admin/api/discovery_sections/2/pin', { pin_rank: 2 })
  fireEvent.change(within(dialog).getByLabelText('Pin rank'), { target: { value: '' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save pin' }))
  await waitFor(() =>
    expect(putJson).toHaveBeenLastCalledWith('/admin/api/discovery_sections/2/pin', {
      pin_rank: null,
    }),
  )
})

test('load Retry, failed edit draft retention and confirmed custom deletion', async () => {
  vi.mocked(getJson)
    .mockRejectedValueOnce(new Error('Sections unavailable'))
    .mockResolvedValue(state)
  vi.mocked(putJson).mockRejectedValue(new Error('Save unavailable'))
  vi.mocked(deleteJson).mockResolvedValue({ ok: true })
  vi.mocked(confirmAction).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  render(<DiscoverySectionsPage />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Sections unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading discovery sections' }))
  const row = await openShelfActions('Review shelf')
  fireEvent.click(within(row).getByRole('button', { name: 'Edit Review shelf' }))
  const name = screen.getByLabelText('Shelf name')
  fireEvent.change(name, { target: { value: 'Retained draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save shelf' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Save unavailable')
  expect(name).toHaveValue('Retained draft')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  const remove = within(row).getByRole('button', { name: 'Delete Review shelf' })
  fireEvent.click(remove)
  await waitFor(() => expect(remove).toBeEnabled())
  expect(deleteJson).not.toHaveBeenCalled()
  fireEvent.click(remove)
  expect(await screen.findByText('Shelf deleted.')).toBeInTheDocument()
  expect(deleteJson).toHaveBeenCalledWith('/admin/api/discovery_sections/2')
})

test('confirmation keeps the delete opener enabled for cancel and Escape focus return', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  let close: (value: boolean) => void = () => {}
  vi.mocked(confirmAction).mockImplementation(
    () =>
      new Promise<boolean>((resolve) => {
        close = resolve
      }),
  )
  render(<DiscoverySectionsPage />)
  const row = await openShelfActions('Review shelf')
  const opener = within(row).getByRole('button', { name: 'Delete Review shelf' })
  // confirmAction is mocked, so both dismissals resolve the same way here.
  for (const _dismissal of ['cancel', 'Escape']) {
    opener.focus()
    fireEvent.click(opener)
    await waitFor(() => expect(confirmAction).toHaveBeenCalled())
    expect(opener).toBeEnabled()
    // The shared confirmation returns focus before resolving either dismissal.
    opener.focus()
    close(false)
    await waitFor(() => expect(opener).toHaveFocus())
    expect(deleteJson).not.toHaveBeenCalled()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
})
