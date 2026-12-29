import { vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { BigPicturePage } from './BigPicturePage'
import * as browseApi from '../api/browse'
import * as downloadsApi from '../api/downloads'
import { ShellHarness } from '../testShell'
import { postChatMessage } from '../api/chat'
import * as companion from '../hooks/socialCompanionApi'
import * as socialApi from '../api/social'

vi.mock('../api/browse', () => ({
  fetchBrowseGames: vi.fn(),
}))

vi.mock('../api/downloads', () => ({
  initiateGameDownload: vi.fn(),
}))

vi.mock('../api/chat', () => ({ postChatMessage: vi.fn(async () => ({ error: null })) }))

vi.mock('../hooks/socialCompanionApi', async (original) => ({
  ...(await original<typeof companion>()),
  openDirectMessage: vi.fn(async () => ({ channel: { id: 9 } })),
}))

vi.mock('../api/clientCommands', () => ({
  queueClientCommand: vi.fn(),
}))

vi.mock('../api/playtime', () => ({
  fetchRecentSessions: vi.fn(async () => []),
}))

vi.mock('../api/discover', () => ({
  fetchDiscoverSections: vi.fn(async () => ({ sections: [], zones: [] })),
  fetchSurprise: vi.fn(),
}))

vi.mock('../api/systems', () => ({
  fetchLibraryPlatforms: vi.fn(async () => []),
}))

function renderPage(ui: any) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

beforeEach(() => {
  window.sessionStorage.clear()
  vi.mocked(browseApi.fetchBrowseGames).mockReset()
  vi.mocked(downloadsApi.initiateGameDownload).mockReset()
  vi.mocked(downloadsApi.initiateGameDownload).mockResolvedValue({})
})

const GAMES = [
  {
    uuid: 'a1',
    name: 'Alpha Game',
    cover_url: 'covers/alpha.jpg',
    summary: 'An alpha adventure.',
    size: '4.2 GB',
    owned: true,
  },
  {
    uuid: 'b2',
    name: 'Beta Game',
    cover_url: null,
    summary: 'A beta romp.',
  },
]

test('shows loading then renders tiles and hero for the first game', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })

  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )

  expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
  expect(screen.getByText(/Loading games/)).toBeInTheDocument()

  const alphaTile = await screen.findByRole('option', { name: 'Alpha Game' })
  expect(alphaTile).toHaveAttribute('href', '/game_details/a1')
  expect(alphaTile).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('option', { name: 'Beta Game' })).toHaveAttribute(
    'href',
    '/game_details/b2',
  )

  expect(browseApi.fetchBrowseGames).toHaveBeenCalledWith(
    { per_page: 48, sort_by: 'date_identified', sort_order: 'desc' },
    expect.objectContaining({ signal: expect.anything() }),
  )

  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Alpha Game')
  expect(screen.getByText('An alpha adventure.')).toBeInTheDocument()
  expect(screen.getAllByText('OWNED').length).toBeGreaterThan(0)
  expect(screen.getByText('4.2 GB')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/game_details/a1')
  expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument()
})

test('child Big Picture preserves download/install controls in a disabled state', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({
    games: [
      { ...GAMES[0], client_connected: true, lifecycle_state: 'downloaded' },
      ...GAMES.slice(1),
    ],
  })

  renderPage(
    <ShellHarness shell={{ role: 'child' }}>
      <BigPicturePage />
    </ShellHarness>,
  )

  expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent('Alpha Game')
  expect(screen.getByText('Kid mode')).toBeInTheDocument()
  // The legend never offers a download the seat cannot make.
  expect(screen.queryByText('Download', { selector: '.od-bp__hint' })).toBeNull()
  expect(screen.getByText(/downloads and companion install actions are unavailable/i)).toHaveClass(
    'visually-hidden',
  )
  expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Install' })).toBeDisabled()
  expect(downloadsApi.initiateGameDownload).not.toHaveBeenCalled()
})

test('a held Y on a second-slot gamepad toggles the Friends companion once', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })
  const originalGetGamepads = Object.getOwnPropertyDescriptor(navigator, 'getGamepads')
  const buttons = Array.from({ length: 16 }, (_, index) => ({ pressed: index === 3 }))
  Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => [null, { index: 1, connected: true, axes: [0], buttons }],
  })
  let nextFrame: FrameRequestCallback | undefined
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    nextFrame = callback
    return 1
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  vi.spyOn(performance, 'now').mockReturnValue(300)

  try {
    renderPage(
      <ShellHarness shell={{}}>
        <BigPicturePage />
      </ShellHarness>,
    )

    await screen.findByRole('heading', { level: 2, name: 'Alpha Game' })
    await waitFor(() => expect(nextFrame).toBeDefined())
    act(() => nextFrame?.(300))
    act(() => nextFrame?.(650))

    expect(screen.getByRole('button', { name: 'Friends' })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    vi.restoreAllMocks()
    if (originalGetGamepads) {
      Object.defineProperty(navigator, 'getGamepads', originalGetGamepads)
    } else {
      Reflect.deleteProperty(navigator, 'getGamepads')
    }
  }
})

test('arrow keys move the selection and update the hero', async () => {
  const user = userEvent.setup()
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })

  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )

  const alphaTile = await screen.findByRole('option', { name: 'Alpha Game' })
  // The tile existing and the tile holding focus are two different moments.
  // Auto-focus happens in a passive `useEffect`, which React flushes after the
  // commit that `findByRole` is already satisfied by, so asserting focus
  // directly is a race — one this file lost only under a full run, where the
  // gap is wide enough to catch. The keyboard assertions below need no such
  // wait: `select()` focuses synchronously inside the event handler.
  await waitFor(() => expect(alphaTile).toHaveFocus())

  await user.keyboard('{ArrowRight}')

  const betaTile = screen.getByRole('option', { name: 'Beta Game' })
  expect(betaTile).toHaveAttribute('aria-selected', 'true')
  expect(betaTile).toHaveFocus()
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Beta Game')
  expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/game_details/b2')

  await user.keyboard('{ArrowLeft}')
  expect(screen.getByRole('option', { name: 'Alpha Game' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

test('shows empty state when the library has no games', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: [] })

  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )

  expect(await screen.findByText('No games in your library yet.')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('No games')
  expect(screen.queryByRole('option')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Open' })).not.toBeInTheDocument()
})

test('shows an error with retry that recovers', async () => {
  const user = userEvent.setup()
  vi.mocked(browseApi.fetchBrowseGames)
    .mockRejectedValueOnce(new Error('boom'))
    .mockResolvedValueOnce({ games: GAMES })

  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )

  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load Big Picture.')

  await user.click(screen.getByRole('button', { name: 'Retry' }))

  expect(await screen.findByRole('option', { name: 'Alpha Game' })).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('friends companion starts closed (SSE gated)', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ friends: [], friend_count: 0 }) })),
  )

  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )
  await screen.findByRole('option', { name: 'Alpha Game' })

  expect(screen.getByRole('button', { name: 'Friends' })).toHaveAttribute('aria-pressed', 'false')
  // The header button is the only way in: no second floating one over the shelves.
  expect(screen.queryByRole('button', { name: /open friends companion/i })).not.toBeInTheDocument()
  expect(screen.queryByLabelText(/^Friends companion$/i)).not.toBeInTheDocument()
})

describe('TC-3 honesty on the ten-foot screen', () => {
  afterEach(() => {
    try {
      sessionStorage.removeItem('oneirodex-seat')
    } catch {
      /* private mode */
    }
  })

  function asThinSeat() {
    sessionStorage.setItem('oneirodex-seat', 'thin')
  }

  test('a thin seat is not offered Download or Install', async () => {
    asThinSeat()
    vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({
      games: [{ ...GAMES[0], client_connected: true, lifecycle_state: 'downloaded' }],
      total: 1,
    })
    renderPage(
      <ShellHarness shell={{}}>
        <BigPicturePage />
      </ShellHarness>,
    )
    await screen.findByRole('heading', { name: 'Alpha Game' })
    // The buttons a thin token can never complete are simply absent, rather
    // than present and failing at the press.
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Install' })).toBeNull()
    // What it can do is still there.
    expect(screen.getByRole('link', { name: 'Open' })).toBeTruthy()
  })

  test('a normal browser seat still gets both', async () => {
    vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({
      games: [{ ...GAMES[0], client_connected: true, lifecycle_state: 'downloaded' }],
      total: 1,
    })
    renderPage(
      <ShellHarness shell={{}}>
        <BigPicturePage />
      </ShellHarness>,
    )
    await screen.findByRole('heading', { name: 'Alpha Game' })
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Install' })).toBeTruthy()
  })

  test('the D shortcut does not navigate to a download on a thin seat', async () => {
    asThinSeat()
    vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: [GAMES[0]], total: 1 })
    renderPage(
      <ShellHarness shell={{}}>
        <BigPicturePage />
      </ShellHarness>,
    )
    await screen.findByRole('heading', { name: 'Alpha Game' })
    const before = window.location.href
    await userEvent.keyboard('d')
    // jsdom would record an href assignment; the guard means there is none.
    expect(window.location.href).toBe(before)
  })
})

test('moving past the last Recently added title loads the next page and focuses it', async () => {
  vi.mocked(browseApi.fetchBrowseGames)
    .mockResolvedValueOnce({ games: GAMES, pages: 2 })
    .mockResolvedValueOnce({ games: [{ uuid: 'c3', name: 'Third game' }], pages: 2 })
  const user = userEvent.setup()
  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )
  const alpha = await screen.findByRole('option', { name: 'Alpha Game' })
  await waitFor(() => expect(alpha).toHaveFocus())
  await user.keyboard('{ArrowRight}{ArrowRight}')
  const tile = await screen.findByRole('option', { name: 'Third game' })
  await waitFor(() => expect(tile).toHaveFocus())
  expect(tile).toHaveAttribute('aria-selected', 'true')
  expect(browseApi.fetchBrowseGames).toHaveBeenLastCalledWith(
    { page: 2, per_page: 48, sort_by: 'date_identified', sort_order: 'desc' },
    expect.objectContaining({ signal: expect.anything() }),
  )
})

test('Q and E switch tabs and the Guide opens on G', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })
  const user = userEvent.setup()
  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )
  const alpha = await screen.findByRole('option', { name: 'Alpha Game' })
  await waitFor(() => expect(alpha).toHaveFocus())

  await user.keyboard('e')
  expect(screen.getByRole('tab', { name: 'Systems' })).toHaveAttribute('aria-selected', 'true')
  await user.keyboard('q')
  expect(screen.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true')

  await user.keyboard('g')
  const guide = screen.getByRole('dialog', { name: 'Guide' })
  expect(guide).toBeInTheDocument()
  expect(screen.getByRole('menuitem', { name: /Exit Big Picture/ })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Guide' })).toBeNull()
})

test('Search types from the on-screen keyboard and the physical keyboard', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })
  const user = userEvent.setup()
  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )
  const alpha = await screen.findByRole('option', { name: 'Alpha Game' })
  await waitFor(() => expect(alpha).toHaveFocus())
  await user.keyboard('q')
  expect(screen.getByRole('tab', { name: 'Search' })).toHaveAttribute('aria-selected', 'true')
  await waitFor(() => expect(screen.getByRole('button', { name: 'a' })).toHaveFocus())

  await user.keyboard('{Enter}')
  await user.keyboard('lp')
  expect(screen.getByRole('status', { name: 'Search text' })).toHaveTextContent('alp')
  await waitFor(() =>
    expect(browseApi.fetchBrowseGames).toHaveBeenLastCalledWith(
      { q: 'alp', per_page: 48 },
      expect.objectContaining({ signal: expect.anything() }),
    ),
  )
})

test('the controller map opens from ? and closes on Escape', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })
  const user = userEvent.setup()
  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )
  const alpha = await screen.findByRole('option', { name: 'Alpha Game' })
  await waitFor(() => expect(alpha).toHaveFocus())
  await user.keyboard('?')
  expect(screen.getByRole('dialog', { name: 'Controller map' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Controller map' })).toBeNull()
})

test('the Guide steps through the looks, stays open and remembers the choice', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES })
  const user = userEvent.setup()
  renderPage(
    <ShellHarness shell={{}}>
      <BigPicturePage />
    </ShellHarness>,
  )
  const alpha = await screen.findByRole('option', { name: 'Alpha Game' })
  await waitFor(() => expect(alpha).toHaveFocus())
  expect(screen.getByRole('main')).toHaveClass('od-bp--shelves')

  await user.keyboard('g')
  await user.click(screen.getByRole('menuitem', { name: /^Look/ }))
  await user.click(screen.getByRole('menuitem', { name: /^Look/ }))
  expect(screen.getByRole('menuitem', { name: 'Look Wheel' })).toBeInTheDocument()
  expect(screen.getByRole('main')).toHaveClass('od-bp--wheel')
  expect(window.localStorage.getItem('od.big-picture.look')).toBe('wheel')

  await user.keyboard('{Escape}{ArrowDown}')
  await waitFor(() => expect(screen.getByRole('option', { name: 'Beta Game' })).toHaveFocus())
  window.localStorage.clear()
})

test('S opens Sort and filter, and the shelf asks the library again', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES, pages: 1 })
  renderPage(
    <ShellHarness>
      <BigPicturePage />
    </ShellHarness>,
  )
  await screen.findAllByText('Alpha Game')
  await userEvent.keyboard('s')
  const sheet = screen.getByRole('dialog', { name: 'Sort and filter' })
  await userEvent.keyboard('{Enter}{ArrowDown}{Enter}')
  expect(sheet).toHaveTextContent('Newest here first')
  expect(screen.getByRole('menuitemcheckbox', { name: /Not played yet/ })).toBeChecked()
  await waitFor(() =>
    expect(browseApi.fetchBrowseGames).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sort_by: 'date_identified',
        filter_tree: expect.stringContaining('unplayed'),
      }),
      expect.anything(),
    ),
  )
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Sort and filter' })).toBeNull()
  expect(await screen.findByRole('heading', { name: /Not played yet/ })).toBeInTheDocument()
})

test('a ready-made reply reaches a friend without typing', async () => {
  vi.mocked(browseApi.fetchBrowseGames).mockResolvedValue({ games: GAMES, pages: 1 })
  vi.spyOn(socialApi, 'fetchFriends').mockResolvedValue({
    friends: [{ user: { id: 4, name: 'Robin' } }],
  })
  renderPage(
    <ShellHarness>
      <BigPicturePage />
    </ShellHarness>,
  )
  await screen.findAllByText('Alpha Game')
  await userEvent.keyboard('g')
  await userEvent.click(screen.getByRole('menuitem', { name: /Send a message/ }))
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Robin' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'On my way!' }))
  await waitFor(() => expect(postChatMessage).toHaveBeenCalledWith(9, { body: 'On my way!' }))
  expect(companion.openDirectMessage).toHaveBeenCalledWith({ userId: 4 })
})
