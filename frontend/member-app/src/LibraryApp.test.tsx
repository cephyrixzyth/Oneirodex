import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { LibraryApp } from './LibraryApp'
import { ShellHarness } from './testShell'

afterEach(() => {
  window.localStorage.removeItem('od.library.layout')
})

function jsonResponse(body: any, { ok = true, status = 200 } = {}) {
  const payload = JSON.stringify(body)
  return Promise.resolve({
    ok,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(payload),
  })
}

function renderLibrary(ui: any, { route = '/library', shell = {} } = {}) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ShellHarness shell={shell}>{ui}</ShellHarness>
    </MemoryRouter>,
  )
}

test('page flip replaces cards and does not duplicate grid roots', async () => {
  const user = userEvent.setup()
  let browseRequest = 0
  const fetchMock = vi.fn((url) => {
    if (!url.startsWith('/browse_games?')) {
      return jsonResponse([])
    }

    browseRequest += 1
    if (browseRequest === 1) {
      return jsonResponse({
        games: [
          {
            uuid: 'a',
            name: 'Game A',
            cover_url: '/static/x',
            is_favorite: false,
            has_local_override: false,
            is_vr: false,
            genres: [],
          },
        ],
        pages: 2,
        current_page: 1,
        total: 2,
      })
    }

    return jsonResponse({
      games: [
        {
          uuid: 'b',
          name: 'Game B',
          cover_url: '/static/x',
          is_favorite: false,
          has_local_override: false,
          is_vr: false,
          genres: [],
        },
      ],
      pages: 2,
      current_page: 2,
      total: 2,
    })
  })
  vi.stubGlobal('fetch', fetchMock)

  renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 2,
      }}
    />,
  )

  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())
  await user.click(screen.getByLabelText(/^Next$/i))
  await waitFor(() => expect(screen.getByText('Game B')).toBeInTheDocument())
  expect(screen.queryByText('Game A')).toBeNull()
  expect(document.querySelectorAll('[data-library-grid]').length).toBe(1)
})

test('filters fall back in place when no rail slot exists', async () => {
  const fetchMock = vi.fn((url) => {
    if (url.startsWith('/browse_games?')) {
      return jsonResponse({
        games: [],
        pages: 1,
        current_page: 1,
        total: 0,
      })
    }
    return jsonResponse([])
  })
  vi.stubGlobal('fetch', fetchMock)

  const { container } = renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 1,
      }}
    />,
    { shell: { enableNewChrome: false } },
  )

  // No rail in this tree, so the filters take the in-place fallback rather
  // than disappearing — that fallback is the contract being asserted here.
  await waitFor(() =>
    expect(container.querySelector('.library-layout__filters .library-filters')).not.toBeNull(),
  )
  expect(container.querySelector('.library-layout')).not.toBeNull()
  expect(container.querySelector('.library-layout__main')).not.toBeNull()
  expect(screen.queryByRole('button', { name: 'VR' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument()

  vi.unstubAllGlobals()
})

test('filters render into the rail slot when the shell provides one', async () => {
  // The second left-hand panel is gone (GT-B4): filters portal into
  // #od-rail-slot under the Library destination. The old behaviour under test
  // here — a collapse tab toggling .is-filters-collapsed and persisting
  // gt.library.filtersVisible — belonged to that panel and went with it.
  const slot = document.createElement('div')
  slot.id = 'od-rail-slot'
  document.body.appendChild(slot)

  const fetchMock = vi.fn((url) => {
    if (url.startsWith('/browse_games?')) {
      return jsonResponse({ games: [], pages: 1, current_page: 1, total: 0 })
    }
    return jsonResponse([])
  })
  vi.stubGlobal('fetch', fetchMock)

  const { container } = renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 1,
      }}
    />,
    { shell: { enableNewChrome: false } },
  )

  await waitFor(() => expect(slot.querySelector('.library-filters')).not.toBeNull())
  // …and not also in place, or we would be back to two filter panels.
  expect(container.querySelector('.library-layout__filters')).toBeNull()

  slot.remove()
  vi.unstubAllGlobals()
})

test('page change closes an open card menu before the next page loads', async () => {
  const user = userEvent.setup()
  let browseRequest = 0
  const fetchMock = vi.fn((url) => {
    if (!url.startsWith('/browse_games?')) {
      return jsonResponse([])
    }

    browseRequest += 1
    if (browseRequest === 1) {
      return jsonResponse({
        games: [
          {
            uuid: 'a',
            name: 'Game A',
            cover_url: '/static/x',
            is_favorite: false,
            has_local_override: false,
            is_vr: false,
            genres: [],
          },
        ],
        pages: 2,
        current_page: 1,
        total: 2,
      })
    }

    return new Promise(() => {})
  })
  vi.stubGlobal('fetch', fetchMock)

  renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 2,
      }}
    />,
  )

  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: /open actions for game a/i }))
  expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument()

  await user.click(screen.getByLabelText(/^Next$/i))
  expect(screen.queryByRole('button', { name: 'Download' })).toBeNull()
})

test('selection bar Select page, Favorite bulk toast, Esc clears', async () => {
  const user = userEvent.setup()
  const fetchMock = vi.fn((url) => {
    if (typeof url === 'string' && url.startsWith('/browse_games?')) {
      return jsonResponse({
        games: [
          {
            uuid: 'a',
            name: 'Game A',
            cover_url: '/static/x',
            is_favorite: false,
            has_local_override: false,
            is_vr: false,
            genres: [],
          },
          {
            uuid: 'b',
            name: 'Game B',
            cover_url: '/static/x',
            is_favorite: false,
            has_local_override: false,
            is_vr: false,
            genres: [],
          },
        ],
        pages: 1,
        current_page: 1,
        total: 2,
      })
    }
    if (url === '/api/games/batch/favorite') {
      return jsonResponse({
        ok: true,
        updated: [{ uuid: 'a', favorite: true }],
        skipped: [{ uuid: 'b', reason: 'already_set' }],
        errors: [],
      })
    }
    if (url === '/api/games/batch/freshness/check') {
      return jsonResponse({
        ok: true,
        updated: [{ uuid: 'a', status: 'current' }],
        skipped: [],
        errors: [],
      })
    }
    return jsonResponse([])
  })
  vi.stubGlobal('fetch', fetchMock)

  renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 2,
      }}
    />,
  )

  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())
  const selectA = screen.getByRole('checkbox', { name: /select game a/i })
  await user.click(selectA)

  expect(screen.getByText('1 selected')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Select page/i }))
  expect(screen.getByText('2 selected')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: /^Favorite$/i }))

  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/games/batch/favorite',
      expect.objectContaining({ method: 'POST' }),
    ),
  )
  await waitFor(() =>
    expect(screen.getByText(/Favorites: 1 updated · 1 skipped · 0 failed/i)).toBeInTheDocument(),
  )

  await user.click(screen.getByRole('button', { name: /^More$/i }))
  expect(screen.getByRole('menuitem', { name: /Refresh freshness/i })).toBeEnabled()

  // The first Esc closes the open menu; the next one clears the selection.
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  await user.keyboard('{Escape}')
  expect(screen.queryByText('2 selected')).toBeNull()
})

test('live title search sends name browse param after debounce', async () => {
  const user = userEvent.setup()
  const fetchMock = vi.fn((url) => {
    if (url.startsWith('/browse_games?')) {
      return jsonResponse({
        games: [
          {
            uuid: 'a',
            name: 'Celeste',
            cover_url: '/static/x',
            is_favorite: false,
            has_local_override: false,
            is_vr: false,
            genres: [],
          },
        ],
        pages: 1,
        current_page: 1,
        total: 1,
      })
    }
    return jsonResponse([])
  })
  vi.stubGlobal('fetch', fetchMock)

  renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 1,
      }}
    />,
  )

  await waitFor(() => expect(screen.getByText('Celeste')).toBeInTheDocument())

  // Title search lives in the Filters popover under two-bar chrome.
  await user.click(screen.getByRole('button', { name: 'Filters' }))
  const input = screen.getByRole('searchbox', { name: /search library by title/i })
  await user.type(input, 'cel')

  await waitFor(
    () => {
      const named = fetchMock.mock.calls
        .map(([url]) => String(url))
        .filter((url) => url.startsWith('/browse_games?'))
        .some((url) => {
          const qs = new URL(url, 'http://local').searchParams
          return qs.get('name') === 'cel'
        })
      expect(named).toBe(true)
    },
    { timeout: 2500 },
  )

  vi.unstubAllGlobals()
})

/* UIR-2 — the two-bar chrome. Kept behind shellConfig.enableNewChrome so the
   old layout stays the default until every page has adopted it. */

function renderNewChrome({ total = 3 } = {}) {
  const fetchMock = vi.fn((url) => {
    if (!String(url).startsWith('/browse_games?')) return jsonResponse([])
    return jsonResponse({
      games: [
        {
          uuid: 'a',
          name: 'Game A',
          cover_url: '/static/x',
          is_favorite: false,
          has_local_override: false,
          is_vr: false,
          genres: [],
        },
      ],
      pages: 1,
      current_page: 1,
      total,
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: total,
      }}
    />,
    { shell: { enableNewChrome: true } },
  )
}

test('new chrome retires the filter rail and its collapse tab', async () => {
  const { container } = renderNewChrome()
  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())
  // The whole point: no aside, so the grid owns the full width.
  expect(container.querySelector('.library-layout__filters')).toBeNull()
  expect(container.querySelector('.library-filters-collapse')).toBeNull()
  expect(container.querySelector('.library-layout.is-chrome-v2')).not.toBeNull()
})

test('new chrome renders no page heading', async () => {
  const { container } = renderNewChrome()
  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())
  expect(container.querySelector('h1')).toBeNull()
})

test('filters are still reachable, inside the popover', async () => {
  const user = userEvent.setup()
  renderNewChrome()
  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())

  // Closed by default — the grid is what you came for.
  expect(screen.queryByLabelText(/Search by title/i)).toBeNull()
  await user.click(screen.getByRole('button', { name: /Filters/ }))
  await waitFor(() => expect(screen.getByRole('dialog', { name: /Filters/ })).toBeInTheDocument())
})

test('kind is a segmented control, not duplicated in the panel', async () => {
  const user = userEvent.setup()
  renderNewChrome()
  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())

  // One "All" segment in the bar…
  const seg = document.querySelector('.od-seg')
  expect(seg).not.toBeNull()
  expect(seg!.textContent).toMatch(/All/)

  // …and the popover must not render a second Kind control for the same filter.
  await user.click(screen.getByRole('button', { name: /Filters/ }))
  const dialog = await screen.findByRole('dialog', { name: /Filters/ })
  expect(dialog.textContent).not.toMatch(/^Kind$/m)
})

test('summary reports the total instead of a heading', async () => {
  renderNewChrome({ total: 1284 })
  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())
  expect(screen.getByText(/1,284/)).toBeInTheDocument()
})

test('sort defaults do not inflate the filter badge', async () => {
  // Start clean: LibraryApp restores filters from a cookie, and earlier tests
  // in this file apply real filters, so without this the badge legitimately
  // counts a leftover from a previous test rather than a sort default.
  for (const c of document.cookie.split(';')) {
    document.cookie = `${c.split('=')[0].trim()}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`
  }

  // Caught by looking at the capture: an untouched library showed "Filters 2"
  // because sort_by and sort_order always carry a value from preferences.
  // A badge that counts things nobody set sends people hunting for a filter
  // they never applied.
  renderNewChrome()
  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())
  const trigger = screen.getByRole('button', { name: /Filters/ })
  expect(trigger).not.toHaveClass('is-on')
  expect(trigger.textContent).not.toMatch(/\d/)
})

test('new chrome unfurls Tile Rows Grid under the active layout name on the kind bar', async () => {
  const user = userEvent.setup()
  window.localStorage.removeItem('od.library.layout')
  const { container } = renderNewChrome()
  await waitFor(() => expect(screen.getByText('Game A')).toBeInTheDocument())

  const trigger = screen.getByRole('button', { name: 'Tile' })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: 'Rows' })).not.toBeInTheDocument()

  await user.click(trigger)
  expect(screen.getByRole('group', { name: 'View' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Rows' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Grid' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Rows' }))
  expect(container.querySelector('[data-library-grid]')).toHaveAttribute('data-layout', 'rows')
  expect(window.localStorage.getItem('od.library.layout')).toBe('rows')
  expect(screen.getByRole('button', { name: 'Rows' })).toHaveAttribute('aria-expanded', 'false')
})

test('failed first browse uses PageStatus with Retry', async () => {
  const user = userEvent.setup()
  let failBrowse = true
  const fetchMock = vi.fn((url) => {
    if (typeof url === 'string' && url.startsWith('/browse_games?')) {
      if (failBrowse) {
        return Promise.resolve({
          ok: false,
          status: 500,
          json: () => Promise.resolve({ error: 'Unable to load games.' }),
        })
      }
      return jsonResponse({
        games: [
          {
            uuid: 'a',
            name: 'Game A',
            cover_url: '/static/x',
            is_favorite: false,
            has_local_override: false,
            is_vr: false,
            genres: [],
          },
        ],
        pages: 1,
        current_page: 1,
        total: 1,
      })
    }
    return jsonResponse([])
  })
  vi.stubGlobal('fetch', fetchMock)

  renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 1,
      }}
    />,
  )

  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your catalog.")
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()

  failBrowse = false
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Game A')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()

  vi.unstubAllGlobals()
})

/* Empty-state branches (UID-043).
 *
 * Three situations render the same blank grid; before the shell carried
 * `scanHasRun` the last two were indistinguishable, so an operator whose scan
 * paths pointed at the wrong folders was told the same cheerful thing as an
 * operator who simply had not scanned yet. */
function renderEmpty(config: any) {
  global.fetch = vi.fn(() =>
    jsonResponse({ games: [], pages: 1, total: 0 }),
  ) as unknown as typeof global.fetch
  return renderLibrary(
    <LibraryApp
      initialConfig={{
        perPage: 20,
        showPlayStatus: false,
        isAdmin: false,
        libraryCount: 1,
        gamesCount: 0,
        ...config,
      }}
    />,
  )
}

test('empty catalog with no scan yet keeps the first-run line', async () => {
  renderEmpty({ scanHasRun: false })
  expect(await screen.findByText(/Nothing's turned up in a scan yet/i)).toBeTruthy()
})

test('empty catalog after a scan reports the scan, not first run', async () => {
  renderEmpty({ scanHasRun: true, unmatchedCount: 0 })
  expect(await screen.findByText(/A scan finished and matched nothing/i)).toBeTruthy()
  expect(screen.queryByText(/Nothing's turned up in a scan yet/i)).toBeNull()
})

test('an admin is pointed at the unmatched folders a scan left behind', async () => {
  renderEmpty({ scanHasRun: true, unmatchedCount: 40, isAdmin: true })
  expect(await screen.findByText(/40 folders are waiting in Unmatched/i)).toBeTruthy()
})

test('a member is not pointed at Unmatched, which they cannot open', async () => {
  renderEmpty({ scanHasRun: true, unmatchedCount: 40, isAdmin: false })
  expect(await screen.findByText(/A scan finished and matched nothing/i)).toBeTruthy()
  expect(screen.queryByText(/Unmatched/i)).toBeNull()
})

test('no library at all still leads with adding one', async () => {
  renderEmpty({ libraryCount: 0, scanHasRun: true, isAdmin: true })
  expect(await screen.findByText(/No libraries yet/i)).toBeTruthy()
})
