import { act, render, screen, waitFor } from '@testing-library/react'
import { ShellConfigProvider, ViewerProvider } from '@oneirodex/ui'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ArcadeCabinet } from '../api/arcade'
import type { ArcadeHost, ArcadeView } from '../arcade/arcadeScene'
import { jsonResponse } from '../testJsonResponse'
import { machineLine } from '../arcade/machineLine'
import { ArcadePage } from './ArcadePage'

const scene = vi.hoisted(() => ({
  host: null as unknown,
  arcade: {} as Record<string, ReturnType<typeof vi.fn>>,
}))
vi.mock('../arcade/arcadeScene', () => ({
  createArcade: (_canvas: unknown, host: unknown) => {
    scene.host = host
    return scene.arcade
  },
}))
const host = () => scene.host as ArcadeHost

const game = { uuid: 'g-1', name: 'Dot Tester', platform: 'ARCADE', cover_url: null }
const view = (change: Partial<ArcadeView> = {}): ArcadeView => ({
  room: 0,
  at: 0,
  game,
  games: 1,
  choice: 0,
  machine: null,
  message: '',
  core: '',
  cores: [],
  inVr: false,
  moving: false,
  den: null,
  aiming: false,
  play: null,
  friend: null,
  said: '',
  guest: null,
  light: false,
  real: false,
  ...change,
})
const card = { id: 4, name: 'Den', floor: 0, position: 0, look: 'neon', flicker: false, fill: '' }
let games: Record<string, unknown>
let own: ArcadeCabinet[] | null
let sent: { url: string; body: any }[]

beforeEach(() => {
  localStorage.clear()
  sent = []
  own = null
  games = { games: [game], total: 30, page: 1, pages: 2, player_ready: true }
  scene.arcade = Object.fromEntries(
    'setPlan setCabinets goRoom visit otherGame startMove endMove setBoard setSettings coin leave start tryCore touch play setScores torch photo tell hang dispose'
      .split(' ')
      .map((name) => [name, vi.fn()]),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
      if (body) sent.push({ url, body })
      const room = { ...card, music_id: null, revision: 3, things: [], rules: [] }
      if (url.includes('/rooms/4')) {
        if (body) own = body.cabinets.map((item: any) => ({ ...item, games: [game] }))
        return jsonResponse({ room: { ...room, cabinets: own } })
      }
      if (url.includes('/rooms'))
        return jsonResponse({ rooms: own ? [{ ...room, cabinets: own.length }] : [], most: 60 })
      if (url.includes('/check'))
        return jsonResponse({ checks: [{ state: 'bad', title: 'No file', help: 'Scan again' }] })
      return jsonResponse(games)
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

const open = (path = '/arcade', isGuest = false) =>
  render(
    <ShellConfigProvider value={{ enableNewChrome: false }}>
      <ViewerProvider value={{ role: 'user', isGuest }}>
        <MemoryRouter initialEntries={[path]}>
          <ArcadePage />
        </MemoryRouter>
      </ViewerProvider>
    </ShellConfigProvider>,
  )

it('plays a game of the halls from the page', async () => {
  const user = userEvent.setup()
  open()
  await user.click(await screen.findByRole('button', { name: 'Hall 2' }))
  await waitFor(() => expect(scene.arcade.goRoom).toHaveBeenCalledWith(1))
  act(() => host().onView(view()))
  await user.click(await screen.findByRole('button', { name: 'Dot Tester' }))
  expect(scene.arcade.visit).toHaveBeenCalledWith(0, 0)
  expect(screen.getByText('Dot Tester. Insert a coin to play.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Insert coin' }))
  expect(scene.arcade.coin).toHaveBeenCalled()
  // Not one of this member's own cabinets.
  expect(screen.queryByRole('button', { name: 'Move it' })).toBeNull()

  act(() =>
    host().onView(view({ machine: 'running', core: 'fbneo', cores: ['fbneo', 'mame2003_plus'] })),
  )
  await user.selectOptions(screen.getByLabelText('Engine'), 'MAME 2003-Plus')
  expect(scene.arcade.tryCore).toHaveBeenCalledWith('mame2003_plus')
  expect(host().engineFor('g-1')).toBe('mame2003_plus')
  await user.click(screen.getByRole('button', { name: 'Leave the game' }))
  expect(scene.arcade.leave).toHaveBeenCalled()
})

it('opens your own arcade first, and changes it from the board', async () => {
  own = [{ spot: 0, games: [game], shape: 'upright' }]
  open('/arcade?room=4')
  await waitFor(() =>
    expect(scene.arcade.setPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        rooms: [
          expect.objectContaining({ key: 'room|4' }),
          expect.objectContaining({ key: 'games' }),
        ],
      }),
      0,
    ),
  )
  act(() => host().onView(view()))
  expect(await screen.findByRole('button', { name: 'Move it' })).toBeInTheDocument()
  act(() => host().onBoard('set shape'))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0].body).toEqual({
    revision: 3,
    cabinets: [{ spot: 0, games: [{ uuid: 'g-1' }], shape: 'vertical' }],
  })
  act(() => host().onMove(0, 7))
  await waitFor(() => expect(sent.at(-1)?.body.cabinets[0].spot).toBe(7))
  expect(scene.arcade.setCabinets).toHaveBeenLastCalledWith('room|4', [
    expect.objectContaining({ spot: 7 }),
  ])
})

it('checks a cabinet and keeps settings from the board', async () => {
  const user = userEvent.setup()
  open()
  await waitFor(() => expect(scene.arcade.setBoard).toHaveBeenCalled())
  act(() => host().onView(view()))
  await user.click(screen.getByRole('button', { name: 'Check this cabinet' }))
  expect(await screen.findByText('Scan again')).toBeInTheDocument()
  act(() => host().onBoard('moving'))
  expect(scene.arcade.setSettings).toHaveBeenLastCalledWith(
    expect.objectContaining({ move: 'teleport' }),
  )
  expect(screen.getByLabelText('Moving in the headset')).toHaveValue('teleport')
})

it('says so when the player is missing', async () => {
  games = { ...games, player_ready: false }
  open()
  expect(await screen.findByText(/The arcade needs EmulatorJS/)).toBeInTheDocument()
  expect(screen.queryByLabelText(/Drag to look/)).toBeNull()
})

it('says what the machine is doing', () => {
  expect(machineLine(view({ machine: 'loading', message: 'Download Game Data' }))).toBe(
    'Dot Tester is starting. Download Game Data',
  )
  expect(machineLine(view({ machine: 'failed', message: 'Network Error' }))).toBe(
    'Dot Tester did not start. Network Error',
  )
  expect(machineLine(view({ machine: 'time-up' }))).toMatch(/play time is up/)
  expect(machineLine(view({ moving: true }))).toMatch(/new spot/)
})

it('switches the flashlight, and keeps a photo', async () => {
  own = [{ spot: 0, games: [game] }]
  open('/arcade?room=4')
  await waitFor(() => expect(scene.arcade.setPlan).toHaveBeenCalled())
  act(() => host().onView(view()))
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Flashlight' }))
  expect(scene.arcade.torch).toHaveBeenCalled()
  await expect(host().loadRules('room|4')).resolves.toEqual([])
  await act(async () => host().onPhoto(new Blob(['x'])))
  await waitFor(() =>
    expect(scene.arcade.tell).toHaveBeenCalledWith(expect.stringContaining('Your photo')),
  )
})

it('shows a guest the games, and nothing of the member', async () => {
  own = [{ spot: 0, games: [game] }]
  open('/arcade?room=4', true)
  await waitFor(() => expect(scene.arcade.setPlan).toHaveBeenCalled())
  act(() => host().onView(view()))
  expect(await screen.findByRole('button', { name: 'Insert coin' })).toBeInTheDocument()
  expect(screen.queryByText('Friends')).toBeNull()
  expect(screen.queryByRole('link', { name: 'Build my arcade' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Keep a copy of this room' })).toBeNull()
})
