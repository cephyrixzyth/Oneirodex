import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ArcadeRoom } from '../api/arcade'
import { jsonResponse } from '../testJsonResponse'
import { ArcadeBuildPage } from './ArcadeBuildPage'

const game = (id: number) => ({
  uuid: `g-${id}`,
  name: `Game ${id}`,
  platform: 'ARCADE',
  cover_url: null,
})
let rooms: ArcadeRoom[]
let puts: any[]
let refuse: number

beforeEach(() => {
  rooms = []
  puts = []
  refuse = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
      if (url.includes('/games?')) return jsonResponse({ games: [1, 2, 3].map(game), total: 3 })
      if (url.includes('/files')) return jsonResponse({ files: [] })
      if (url.endsWith('/rooms') && init.method === 'POST') {
        const room = {
          id: rooms.length + 1,
          name: `Room ${rooms.length + 1}`,
          floor: 0,
          position: rooms.length,
          look: 'neon',
          flicker: false,
          fill: '',
          music_id: null,
          revision: 1,
          cabinets: [],
          ...body,
        } as ArcadeRoom
        rooms.push(room)
        return jsonResponse({ room })
      }
      const id = Number(url.match(/rooms\/(\d+)/)?.[1])
      const room = rooms.find((item) => item.id === id)
      if (room && init.method === 'PUT') {
        puts.push(body)
        if (refuse) {
          room.revision = 9
          refuse--
          return jsonResponse({ error: 'Changed on another device' }, { ok: false, status: 409 })
        }
        expect(body.revision).toBe(room.revision)
        const cabinets = body.cabinets?.map((item: any) => ({
          ...item,
          games: item.games.map(({ uuid }: any) => game(Number(uuid.slice(2)))),
        }))
        Object.assign(room, body, cabinets ? { cabinets } : {}, { revision: room.revision + 1 })
        return jsonResponse({ room: { ...room } })
      }
      if (room) return jsonResponse({ room: { ...room } })
      return jsonResponse({
        rooms: rooms.map((item) => ({ ...item, cabinets: item.cabinets.length })),
        most: 60,
      })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

const open = () =>
  render(
    <MemoryRouter>
      <ArcadeBuildPage />
    </MemoryRouter>,
  )

it('builds a room: a cabinet, its look, a second game and another spot', async () => {
  const user = userEvent.setup()
  open()
  expect(await screen.findByText(/Your arcade starts with a room/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Add an empty room' }))
  await user.click(await screen.findByRole('button', { name: 'Spot 1: Free' }))
  await user.click(await screen.findByRole('button', { name: 'Game 2' }))
  expect(await screen.findByRole('heading', { name: 'Game 2' })).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Paint'), 'Waves')
  await waitFor(() => expect(rooms[0].cabinets[0].style).toBe('waves'))
  await user.click(screen.getByText('Add another game to this cabinet'))
  await user.click(await screen.findByRole('button', { name: 'Game 3' }))
  await waitFor(() => expect(rooms[0].cabinets[0].games).toHaveLength(2))
  await user.click(screen.getByRole('button', { name: 'Move it' }))
  await user.click(screen.getByRole('button', { name: 'Move to spot 9: Free' }))
  await waitFor(() => expect(rooms[0].cabinets[0].spot).toBe(8))
  expect(puts.at(-1).cabinets).toEqual([
    { spot: 8, games: [{ uuid: 'g-2' }, { uuid: 'g-3' }], style: 'waves' },
  ])
  expect(screen.getByRole('button', { name: 'Spot 9: Game 2' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

it('shows what another device did when a change comes too late', async () => {
  const user = userEvent.setup()
  open()
  await user.click(await screen.findByRole('button', { name: 'Add an empty room' }))
  const flicker = await screen.findByLabelText('One lamp flickers now and then')
  refuse = 1
  await user.click(flicker)
  expect(await screen.findByRole('alert')).toHaveTextContent('Changed on another device')
  await user.click(flicker)
  await waitFor(() => expect(rooms[0].flicker).toBe(true))
  expect(puts.map(({ revision }) => revision)).toEqual([1, 9])
  expect(screen.queryByRole('alert')).toBeNull()
})
