import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { LibraryRoom } from './LibraryRoom'
import { wrapReadingText } from './roomReading'
import type { RoomAction, RoomView } from './roomScene'
import * as rooms from '../api/memberRoom'

const room = vi.hoisted(() => ({
  move: vi.fn(),
  update: vi.fn<(view: RoomView) => void>(),
  setPieces: vi.fn(),
  dispose: vi.fn(),
  enter: vi.fn(),
  exit: vi.fn(),
  theme: '',
}))
let choose: RoomAction
vi.mock('../api/memberRoom', () => ({
  fetchOwnRoom: vi.fn(() => Promise.reject(new Error('off'))),
  saveOwnRoom: vi.fn((room) => Promise.resolve(room)),
  visitRoom: vi.fn(),
}))
vi.mock('./roomScene', () => ({
  createRoom: (
    _: HTMLCanvasElement,
    select: RoomAction,
    _xr: unknown,
    _error: unknown,
    options: { theme?: string },
  ) => {
    choose = select
    room.theme = options.theme || ''
    return room
  },
}))
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})
const fixtures = Array.from({ length: 48 }, (_, i) => ({ uuid: 'test-' + i, name: 'Game ' + i }))
const props = {
  scope: '',
  onScope: vi.fn(),
  onFavorites: vi.fn(),
  games: fixtures,
  page: 1,
  pages: 2,
  pageSize: 48,
  total: 49,
  ready: true,
  error: false,
  selected: null,
  detailMessage: '',
  onSelect: vi.fn(),
  onPage: vi.fn(),
  onFavorite: vi.fn(),
  favoriteMessage: '',
}

test('room opens on demand and shares navigation, favorite and title selection with the catalog', async () => {
  const user = userEvent.setup()
  render(<LibraryRoom {...props} />)
  expect(room.update).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Open room' }))
  await screen.findByRole('group', { name: 'Room stations' })
  expect(room.update.mock.lastCall?.[0].games).toEqual(fixtures.slice(0, 4))
  act(() => choose('@next'))
  expect(room.update.mock.lastCall?.[0].games).toEqual(fixtures.slice(4, 8))
  act(() => choose('test-4'))
  expect(props.onSelect).toHaveBeenCalledWith('test-4')
  act(() => choose('@favorite'))
  expect(props.onFavorite).toHaveBeenCalledOnce()
  act(() => choose('@scope'))
  expect(props.onScope).toHaveBeenCalledOnce()
  act(() => choose('@favorites'))
  expect(props.onFavorites).toHaveBeenCalledOnce()
  expect(room.move).toHaveBeenCalledWith('library')
  await user.click(screen.getByRole('button', { name: 'Close room' }))
  expect(room.dispose).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: 'Open room' })).toHaveFocus()
})
test('last server page and unavailable headset keep the desktop shelf navigable', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('navigator', { ...navigator, xr: { isSessionSupported: async () => true } })
  room.enter.mockRejectedValueOnce(new Error('session refused'))
  render(<LibraryRoom {...props} initiallyOpen page={2} games={fixtures.slice(0, 1)} />)
  expect(await screen.findByText('Titles 49–49 of 49')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Next shelf' })).toBeDisabled()
  await user.click(await screen.findByRole('button', { name: 'Enter headset' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('headset session could not start')
  expect(room.dispose).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Previous shelf' }))
  expect(props.onPage).toHaveBeenCalledWith(1)
})
test('long titles and unspaced scripts wrap across pages without discarding text', () => {
  const text = '大星図宇宙探索天文館 a longwordexample'
  const lines = wrapReadingText(text, 5, (s) => [...s].length)
  expect(lines.every((line) => [...line].length <= 5)).toBe(true)
  expect(lines.join('').replaceAll(' ', '')).toBe(text.replaceAll(' ', ''))
})

test('visits last only until closing the room', async () => {
  const user = userEvent.setup()
  render(<LibraryRoom {...props} />)
  await user.click(screen.getByRole('button', { name: 'Open room' }))
  const selector = await screen.findByLabelText('Visit room')
  await user.selectOptions(selector, 'oneirodex')
  await user.click(screen.getByRole('button', { name: 'Close room' }))
  await user.click(screen.getByRole('button', { name: 'Open room' }))
  expect(await screen.findByLabelText('Visit room')).toHaveValue('')
})

test('follows account theme changes while an explicit visit remains independent', async () => {
  document.documentElement.dataset.theme = 'default'
  const user = userEvent.setup()
  const { unmount } = render(<LibraryRoom {...props} initiallyOpen />)
  await screen.findByLabelText('Visit room')
  act(() => {
    document.documentElement.dataset.theme = 'afterglow'
  })
  await waitFor(() => expect(room.theme).toBe('afterglow'))
  await user.selectOptions(screen.getByLabelText('Visit room'), 'oneirodex')
  await waitFor(() => expect(room.theme).toBe('oneirodex'))
  act(() => {
    document.documentElement.dataset.theme = 'tideglass'
  })
  await waitFor(() => expect(room.theme).toBe('oneirodex'))
  unmount()
  delete document.documentElement.dataset.theme
})

test('replaces the disposed WebGL canvas when visiting another world', async () => {
  const user = userEvent.setup()
  render(<LibraryRoom {...props} initiallyOpen />)
  await screen.findByLabelText('Visit room')
  const before = screen.getByLabelText(
    'Interactive library room. Drag to look, or use the station buttons below.',
  )
  await user.selectOptions(screen.getByLabelText('Visit room'), 'oneirodex')
  await waitFor(() =>
    expect(
      screen.getByLabelText(
        'Interactive library room. Drag to look, or use the station buttons below.',
      ),
    ).not.toBe(before),
  )
})

test('pieces are placed on the plan, saved, and swapped for a friend’s while visiting', async () => {
  const user = userEvent.setup()
  const finished = [{ uuid: 'f1', name: 'Harbor Racers', cover_url: null }]
  vi.mocked(rooms.fetchOwnRoom).mockResolvedValueOnce({
    room: { theme: '', open_to_friends: false, pieces: [] },
    finished,
    friends: [{ id: 7, name: 'Robin' }],
  })
  const lamp = { kind: 'lamp' as const, x: 0, z: 0, turn: 0 }
  vi.mocked(rooms.visitRoom).mockResolvedValueOnce({
    owner: { id: 7, name: 'Robin' },
    theme: 'greenhouse',
    pieces: [lamp],
  })
  render(<LibraryRoom {...props} />)
  await user.click(screen.getByRole('button', { name: 'Open room' }))
  await user.click(await screen.findByRole('button', { name: 'Arrange my room' }))
  await user.selectOptions(screen.getByLabelText('Piece to add'), 'figure')
  await user.click(screen.getByRole('button', { name: 'Add to the room' }))
  const piece = screen.getByRole('button', { name: 'Figure: Harbor Racers' })
  piece.focus()
  await user.keyboard('{ArrowRight}r')
  const placed = { kind: 'figure', x: -1.4, z: 2.6, turn: 45, game: finished[0] }
  expect(room.setPieces).toHaveBeenLastCalledWith([placed])
  await waitFor(() =>
    expect(rooms.saveOwnRoom).toHaveBeenLastCalledWith(
      expect.objectContaining({ pieces: [placed] }),
    ),
  )

  await user.click(screen.getByRole('button', { name: 'Visit Robin' }))
  await screen.findByText('You are in Robin’s room.')
  expect(screen.queryByLabelText('Floor plan')).toBeNull()
  await waitFor(() => expect(room.theme).toBe('greenhouse'))
  await waitFor(() => expect(room.setPieces).toHaveBeenLastCalledWith([lamp]))
  await user.click(screen.getByRole('button', { name: 'Back to my room' }))
  await waitFor(() => expect(room.setPieces).toHaveBeenLastCalledWith([placed]))
})
