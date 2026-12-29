import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PreferencesModal } from '@oneirodex/ui'

const preferenceResponse = {
  preferences: {
    items_per_page: '50',
    default_sort: 'name',
    default_sort_order: 'asc',
    theme: 'default',
    icon_pack: 'outline',
    font: 'system-ui',
    tile_size: '50',
    show_tile_titles: 'true',
    browser_player_engine: '',
    preferred_game_locale: 'en-US',
  },
  choices: {
    items_per_page: [
      { value: '50', label: '50' },
      { value: '100', label: '100' },
    ],
    default_sort: [
      { value: 'name', label: 'Name' },
      { value: 'rating', label: 'Rating' },
    ],
    default_sort_order: [{ value: 'asc', label: 'Ascending' }],
    themes: [
      {
        id: 'cabinet',
        label: 'Color cabinets',
        items: [{ slug: 'default', name: 'Default', era: '90s' }],
      },
    ],
    icon_packs: [
      { id: 'outline', name: 'Outline' },
      { id: 'solid', name: 'Solid' },
    ],
    fonts: [{ value: 'system-ui', label: 'System UI' }],
    browser_player_engines: [{ value: '', label: 'Server default' }],
    game_locales: [{ value: 'en-US', label: 'English (US)' }],
  },
  member_engine_choice: false,
  is_admin: false,
}

beforeEach(() => {
  const setTimeout = window.setTimeout.bind(window)
  vi.spyOn(window, 'setTimeout').mockImplementation(
    (handler, timeout, ...args) =>
      (timeout === 650 ? 0 : setTimeout(handler, timeout, ...args)) as unknown as ReturnType<
        typeof globalThis.setTimeout
      >,
  )
})

afterEach(() => {
  cleanup()
  for (const { name } of Array.from(document.documentElement.attributes))
    document.documentElement.removeAttribute(name)
  window.localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const localeResponse = () => new Response(JSON.stringify({ locale: 'en-US' }), { status: 200 })

it('loads unified choices and saves changed preferences through the JSON API', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(preferenceResponse), { status: 200 }))
    .mockResolvedValueOnce(localeResponse())
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          preferences: {
            ...preferenceResponse.preferences,
            items_per_page: '100',
            icon_pack: 'solid',
          },
        }),
        { status: 200 },
      ),
    )
  vi.stubGlobal('fetch', fetchMock)
  render(<PreferencesModal open onClose={() => undefined} />)

  fireEvent.change(await screen.findByLabelText('Max items per page'), { target: { value: '100' } })
  fireEvent.click(screen.getByRole('button', { name: 'Solid' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  expect(screen.getByRole('status')).toHaveTextContent('Preferences saved.')
  expect(window.setTimeout).toHaveBeenCalledWith(expect.any(Function), 650)
  const [, options] = fetchMock.mock.calls[2]
  expect(options.method).toBe('PUT')
  expect(JSON.parse(options.body)).toMatchObject({ items_per_page: '100', icon_pack: 'solid' })
})

it('shows and saves an uploaded operator font from the server-provided choices', async () => {
  const uploadedFont = { value: 'paritycollision', label: 'ParityCollision (operator)' }
  const withUploadedFont = {
    ...preferenceResponse,
    choices: {
      ...preferenceResponse.choices,
      fonts: [...preferenceResponse.choices.fonts, uploadedFont],
    },
  }
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(withUploadedFont), { status: 200 }))
    .mockResolvedValueOnce(localeResponse())
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          preferences: { ...preferenceResponse.preferences, font: uploadedFont.value },
        }),
        { status: 200 },
      ),
    )
  vi.stubGlobal('fetch', fetchMock)
  render(<PreferencesModal open onClose={() => undefined} />)

  const font = await screen.findByLabelText('Font')
  expect(screen.getByRole('option', { name: uploadedFont.label })).toBeInTheDocument()
  fireEvent.change(font, { target: { value: uploadedFont.value } })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  expect(screen.getByRole('status')).toHaveTextContent('Preferences saved.')
  const [, options] = fetchMock.mock.calls[2]
  expect(options.method).toBe('PUT')
  expect(JSON.parse(options.body)).toMatchObject({ font: uploadedFont.value })
})

it('saves a theme when its paired icon pack is not installed', async () => {
  const withUninstalledThemeIcon = {
    ...preferenceResponse,
    choices: {
      ...preferenceResponse.choices,
      themes: [
        {
          id: 'cabinet',
          label: 'Color cabinets',
          items: [
            { slug: 'default', name: 'Default', era: '90s', icon_pack: 'outline' },
            {
              slug: 'deep-space',
              name: 'Deep Space Media',
              era: 'media_center_00s',
              icon_pack: 'angular',
            },
          ],
        },
      ],
    },
  }
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(withUninstalledThemeIcon), { status: 200 }))
    .mockResolvedValueOnce(localeResponse())
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          preferences: {
            ...preferenceResponse.preferences,
            theme: 'deep-space',
          },
        }),
        { status: 200 },
      ),
    )
  vi.stubGlobal('fetch', fetchMock)
  render(<PreferencesModal open onClose={() => undefined} />)

  fireEvent.click(await screen.findByRole('button', { name: /Deep Space Media/ }))
  expect(screen.getByRole('button', { name: 'Outline' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  expect(screen.getByRole('status')).toHaveTextContent('Preferences saved.')
  const [, options] = fetchMock.mock.calls[2]
  expect(JSON.parse(options.body)).toMatchObject({ theme: 'deep-space', icon_pack: 'outline' })
})

const choice = (...values: string[]) => values.map((value) => ({ value, label: value }))
const withLook = {
  ...preferenceResponse,
  preferences: {
    ...preferenceResponse.preferences,
    accent: '',
    text_size: 'standard',
    spacing: 'standard',
    motion: 'device',
    menu_size: 'standard',
    panel_titles: 'shown',
  },
  choices: {
    ...preferenceResponse.choices,
    themes: [
      {
        id: 'cabinet',
        label: 'Color cabinets',
        items: [
          {
            slug: 'default',
            name: 'Default',
            era: '90s',
            accent: '#2fd67b',
            grounds: ['#0b0d10', '#141820'],
          },
        ],
      },
    ],
    look: {
      text_size: choice('standard', 'large'),
      spacing: choice('standard', 'compact', 'roomy'),
      motion: choice('device', 'reduced'),
      menu_size: choice('standard', 'large'),
      panel_titles: choice('shown', 'hover', 'hidden'),
    },
  },
}

it('previews look settings at once, and puts the page back when the dialog closes', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(JSON.stringify(withLook), { status: 200 })),
  )
  const { rerender } = render(<PreferencesModal open onClose={() => undefined} />)
  const root = document.documentElement

  fireEvent.change(await screen.findByLabelText('Text size'), { target: { value: 'large' } })
  fireEvent.change(screen.getByLabelText('Spacing'), { target: { value: 'compact' } })
  fireEvent.change(screen.getByLabelText('Accent color'), { target: { value: '#ffcc00' } })
  expect(root.dataset).toMatchObject({ textSize: 'large', spacing: 'compact' })
  expect(root.style.getPropertyValue('--od-accent')).toBe('#ffcc00')

  rerender(<PreferencesModal open={false} onClose={() => undefined} />)
  expect(root.hasAttribute('data-text-size')).toBe(false)
  expect(root.hasAttribute('data-spacing')).toBe(false)
  expect(root.style.getPropertyValue('--od-accent')).toBe('')
})

it('warns about an accent that is hard to read, and resets to the theme’s own', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(JSON.stringify(withLook), { status: 200 })),
  )
  render(<PreferencesModal open onClose={() => undefined} />)

  const accent = await screen.findByLabelText('Accent color')
  expect(accent).toHaveValue('#2fd67b')
  fireEvent.change(accent, { target: { value: '#102040' } })
  expect(screen.getByText(/hard to read on Default/)).toBeInTheDocument()
  expect(accent).toHaveAccessibleDescription(/hard to read/)

  fireEvent.click(screen.getByRole('button', { name: 'Use the theme’s accent' }))
  expect(screen.queryByText(/hard to read/)).not.toBeInTheDocument()
  expect(accent).toHaveValue('#2fd67b')
  expect(document.documentElement.style.getPropertyValue('--od-accent')).toBe('#2fd67b')
})

it('saves the look on the account and the side menu on the device', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(withLook), { status: 200 }))
    .mockResolvedValueOnce(localeResponse())
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, preferences: withLook.preferences }), {
        status: 200,
      }),
    )
  vi.stubGlobal('fetch', fetchMock)
  render(<PreferencesModal open onClose={() => undefined} />)

  fireEvent.change(await screen.findByLabelText('Panel titles'), { target: { value: 'hidden' } })
  fireEvent.change(screen.getByLabelText('Side menu on this device'), {
    target: { value: 'collapsed' },
  })
  expect(window.localStorage.getItem('od-rail-state')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({
    panel_titles: 'hidden',
    accent: '',
  })
  await waitFor(() => expect(window.localStorage.getItem('od-rail-state')).toBe('collapsed'))
})

it('saves a picked language and its regional version', async () => {
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
    url === '/api/locale'
      ? localeResponse()
      : new Response(JSON.stringify(preferenceResponse), { status: 200 }),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(<PreferencesModal open onClose={() => undefined} />)

  const language = await screen.findByLabelText('Language')
  expect(language).toHaveValue('en')
  fireEvent.change(language, { target: { value: 'es' } })
  fireEvent.change(screen.getByLabelText('Regional version'), { target: { value: 'es-MX' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => {
    const saved = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/locale' && init?.method === 'POST',
    )
    expect(JSON.parse(String(saved?.[1]?.body))).toEqual({ locale: 'es-MX' })
  })
})
