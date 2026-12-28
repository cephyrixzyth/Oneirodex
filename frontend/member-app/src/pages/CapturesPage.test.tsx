import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { ShellConfigProvider } from '@oneirodex/ui'
import { CapturesPage } from './CapturesPage'
import * as api from '../api/captures'
import { searchGames } from '../api/collections'

vi.mock('../api/captures', async (original) => ({
  ...(await original<typeof api>()),
  fetchCaptures: vi.fn(),
  changeCapture: vi.fn(),
}))
vi.mock('../api/collections', () => ({ searchGames: vi.fn() }))

const capture = (id: number, more: Partial<api.Capture> = {}): api.Capture => ({
  id,
  kind: 'image',
  name: `shot-${id}.png`,
  size: 10,
  taken_at: '2024-03-09T21:04:33+00:00',
  shared: false,
  matched_by: null,
  in_session: false,
  can_change: true,
  mine: true,
  owner: { id: 1, name: 'mira' },
  game: null,
  ...more,
})

function show(path = '/captures') {
  render(
    <ShellConfigProvider value={{ enableNewChrome: false }}>
      <MemoryRouter initialEntries={[path]}>
        <CapturesPage />
      </MemoryRouter>
    </ShellConfigProvider>,
  )
}

beforeEach(() => vi.clearAllMocks())

test('says what to do when there is no folder, and when it is empty', async () => {
  vi.mocked(api.fetchCaptures).mockResolvedValue({ captures: [], more: false, set_up: false })
  show()
  expect(await screen.findByText(/no captures folder yet/)).toBeInTheDocument()
})

test('opens a capture, steps through them and names its game', async () => {
  vi.mocked(api.fetchCaptures).mockResolvedValue({
    captures: [capture(1), capture(2, { kind: 'clip', name: 'clip.mp4' })],
    more: false,
    set_up: true,
    games: [],
  })
  vi.mocked(searchGames).mockResolvedValue([{ uuid: 'g', name: 'Alpha' }])
  vi.mocked(api.changeCapture).mockResolvedValue(
    capture(1, { game: { uuid: 'g', name: 'Alpha' }, matched_by: 'hand' }),
  )
  const user = userEvent.setup()
  show()
  await user.click(await screen.findByRole('button', { name: 'Open shot-1.png' }))
  const dialog = screen.getByRole('dialog', { name: /shot-1\.png · 1 \/ 2/ })
  fireEvent.keyDown(document, { key: 'ArrowRight' })
  expect(screen.getByRole('dialog', { name: /clip\.mp4/ })).toBeInTheDocument()
  fireEvent.keyDown(document, { key: 'ArrowRight' })

  await user.click(within(dialog).getByRole('button', { name: 'Choose the game' }))
  await user.type(within(dialog).getByLabelText('Game name'), 'al')
  await user.click(await within(dialog).findByRole('button', { name: 'Alpha' }))
  expect(api.changeCapture).toHaveBeenCalledWith(1, { game_uuid: 'g' })
  expect(await within(dialog).findByRole('link', { name: 'Alpha' })).toHaveAttribute(
    'href',
    '/game_details/g',
  )
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('someone else’s capture cannot be changed', async () => {
  vi.mocked(api.fetchCaptures).mockResolvedValue({
    captures: [capture(1, { mine: false, can_change: false, shared: true })],
    more: false,
    set_up: true,
    games: [],
  })
  const user = userEvent.setup()
  show()
  await user.click(await screen.findByRole('button', { name: 'Open shot-1.png' }))
  expect(screen.getByText(/from mira/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Share/ })).toBeNull()
})

test('the choices are kept in the address and the next page is added', async () => {
  vi.mocked(api.fetchCaptures).mockImplementation(async (_filters, page = 1) => ({
    captures: [capture(page)],
    more: page === 1,
    set_up: true,
    games: [{ uuid: 'g', name: 'Alpha', captures: 2 }],
  }))
  const user = userEvent.setup()
  show('/captures?game=g')
  await user.click(await screen.findByRole('button', { name: 'Show more' }))
  await waitFor(() => expect(screen.getAllByRole('button', { name: /^Open/ })).toHaveLength(2))
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  await user.selectOptions(screen.getByLabelText('Kind'), 'clip')
  await waitFor(() =>
    expect(api.fetchCaptures).toHaveBeenLastCalledWith(
      { game: 'g', kind: 'clip', only: '' },
      1,
      expect.anything(),
    ),
  )
})
