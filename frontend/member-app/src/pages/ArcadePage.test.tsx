import { act, render, screen, waitFor } from '@testing-library/react'
import { ShellConfigProvider } from '@oneirodex/ui'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ArcadeView } from '../arcade/arcadeScene'
import { jsonResponse } from '../testJsonResponse'
import { ArcadePage, machineLine } from './ArcadePage'

const scene = vi.hoisted(() => ({
  host: null as null | {
    onView: (view: unknown) => void
    onBoard: (action: string) => void
  },
  arcade: {} as Record<string, ReturnType<typeof vi.fn>>,
}))
vi.mock('../arcade/arcadeScene', () => ({
  createArcade: (_canvas: unknown, host: typeof scene.host) => {
    scene.host = host
    return scene.arcade
  },
}))

const game = { uuid: 'g-1', name: 'Dot Tester', platform: 'ARCADE', cover_url: null }
const view = (change: Partial<ArcadeView> = {}): ArcadeView => ({
  at: 0,
  game,
  machine: null,
  message: '',
  core: '',
  cores: [],
  inVr: false,
  ...change,
})
let answer: Record<string, unknown>
let asked: string[]

beforeEach(() => {
  localStorage.clear()
  asked = []
  answer = { games: [game], total: 30, page: 1, pages: 2, player_ready: true }
  scene.arcade = Object.fromEntries(
    [
      'setGames',
      'setBoard',
      'setSettings',
      'approach',
      'coin',
      'start',
      'leave',
      'tryCore',
      'touch',
      'dispose',
    ].map((name) => [name, vi.fn()]),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      asked.push(String(input))
      return jsonResponse(answer)
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

const open = () =>
  render(
    <ShellConfigProvider value={{ enableNewChrome: false }}>
      <MemoryRouter>
        <ArcadePage />
      </MemoryRouter>
    </ShellConfigProvider>,
  )

it('puts the games on the cabinets and plays one from the page', async () => {
  const user = userEvent.setup()
  open()
  const pick = await screen.findByRole('button', { name: 'Dot Tester' })
  await waitFor(() => expect(scene.arcade.setGames).toHaveBeenLastCalledWith([game]))
  await user.click(pick)
  expect(scene.arcade.approach).toHaveBeenCalledWith(0)

  act(() => scene.host?.onView(view()))
  expect(screen.getByText('Dot Tester. Insert a coin to play.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Insert coin' }))
  expect(scene.arcade.coin).toHaveBeenCalled()

  act(() =>
    scene.host?.onView(
      view({ machine: 'running', core: 'fbneo', cores: ['fbneo', 'mame2003_plus'] }),
    ),
  )
  await user.selectOptions(screen.getByLabelText('Engine'), 'MAME 2003-Plus')
  expect(scene.arcade.tryCore).toHaveBeenCalledWith('mame2003_plus')
  await user.click(screen.getByRole('button', { name: 'Leave the game' }))
  expect(scene.arcade.leave).toHaveBeenCalled()
})

it('follows the board in the hall', async () => {
  open()
  await screen.findByRole('button', { name: 'Dot Tester' })
  await waitFor(() => expect(scene.arcade.setBoard).toHaveBeenCalled())
  act(() => scene.host?.onBoard('next'))
  await waitFor(() => expect(asked.at(-1)).toContain('page=2'))
  act(() => scene.host?.onBoard('move'))
  await waitFor(() =>
    expect(scene.arcade.setSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ move: 'teleport' }),
    ),
  )
  expect(screen.getByLabelText('Moving in the headset')).toHaveValue('teleport')
})

it('says so when the player is missing', async () => {
  answer = { ...answer, player_ready: false }
  open()
  expect(await screen.findByText(/The arcade needs EmulatorJS/)).toBeInTheDocument()
  expect(screen.queryByLabelText(/Arcade hall/)).toBeNull()
})

it('says what the machine is doing', () => {
  expect(machineLine(view({ machine: 'loading', message: 'Download Game Data' }))).toBe(
    'Dot Tester is starting. Download Game Data',
  )
  expect(machineLine(view({ machine: 'failed', message: 'Network Error' }))).toBe(
    'Dot Tester did not start. Network Error',
  )
  expect(machineLine(view({ machine: 'time-up' }))).toMatch(/play time is up/)
})
