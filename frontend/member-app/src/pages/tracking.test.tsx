import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { moneyText, sumsText, type BoardGame, type RepeatingTask } from '../api/tracking'
import { getMoreGroups } from '../chrome/navConfig'
import { CoverCollage } from '../components/tracking/CoverCollage'
import { NightNeeds } from '../components/tracking/NightNeeds'
import { RepeatingTasks, taskState } from '../components/tracking/RepeatingTasks'
import { SpeedrunRecords } from '../components/tracking/SpeedrunRecords'
import { SpendingPanel } from '../components/tracking/SpendingPanel'
import { ShellHarness } from '../testShell'
import { BoardGamesPage, fits, gameLine, sorted } from './BoardGamesPage'
import { WishPriceBar, WishPriceLine, useWishPrices, wishTotal } from './wishlist/WishPrices'

const client = vi.hoisted(() => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
  putJson: vi.fn(),
  deleteJson: vi.fn(),
}))
vi.mock('../api/client', async (original) => ({
  ...(await original<typeof import('../api/client')>()),
  ...client,
}))

let answers: Record<string, unknown>

beforeEach(() => {
  answers = {}
  client.getJson.mockReset().mockImplementation(async (url: string) => {
    const found = Object.keys(answers).find((path) => url.split('?')[0] === path)
    if (found) return answers[found]
    throw new Error(`No answer for ${url}`)
  })
  for (const verb of [client.postJson, client.putJson, client.deleteJson])
    verb.mockReset().mockResolvedValue({})
})

const show = (node: ReactNode) =>
  render(
    <ShellHarness router viewer={{ userId: 1 }}>
      {node}
    </ShellHarness>,
  )

const game = (change: Partial<BoardGame>): BoardGame => ({
  id: 1,
  name: 'Quiet Harbour',
  year: null,
  min_players: 2,
  max_players: 4,
  minutes: 60,
  note: null,
  owner: 'Sam',
  mine: true,
  can_change: true,
  plays: 0,
  last_played_on: null,
  ...change,
})

test('money is written the way the device does, and without a currency as a number', () => {
  expect(moneyText('5', 'EUR')).toMatch(/€|EUR/)
  expect(moneyText('5', null)).toBe('5.00')
  expect(moneyText('5', 'X1')).toBe('5.00 X1')
  expect(
    sumsText([
      { amount: '1', currency: null },
      { amount: '2', currency: null },
    ]),
  ).toBe('1.00 and 2.00')
})

test('a board game fits by players and minutes, and what is not known does not rule it out', () => {
  expect(fits(game({}), 5, 0)).toBe(false)
  expect(fits(game({}), 3, 45)).toBe(false)
  expect(fits(game({}), 3, 60)).toBe(true)
  expect(fits(game({ min_players: null, max_players: null, minutes: null }), 9, 5)).toBe(true)
  const games = [
    game({ id: 1, last_played_on: '2026-05-01', plays: 2 }),
    game({ id: 2 }),
    game({ id: 3, last_played_on: '2026-06-01', plays: 1 }),
  ]
  expect(sorted(games, 'recent').map((row) => row.id)).toEqual([3, 1, 2])
  expect(sorted(games, 'long').map((row) => row.id)).toEqual([2, 1, 3])
  expect(gameLine(games[1])).toBe('2 to 4 players · 60 minutes · Sam’s · never played')
})

test('Board games: filter by who is here, write down a play, add one', async () => {
  const user = userEvent.setup()
  answers['/api/board-games'] = {
    games: [game({}), game({ id: 2, name: 'Sea of Cards', max_players: 8, can_change: false })],
    players: ['Robin'],
    totals: { games: 2, plays: 3, never: 1, h_index: 1 },
  }
  answers['/api/board-games/2/plays'] = { plays: [], players: [] }
  show(<BoardGamesPage />)
  await screen.findByText('Quiet Harbour')
  expect(screen.queryByRole('button', { name: 'Edit Sea of Cards' })).toBeNull()
  await user.type(screen.getByLabelText('How many of us'), '6')
  expect(screen.queryByText('Quiet Harbour')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Plays of Sea of Cards' }))
  await user.type(await screen.findByRole('combobox', { name: 'Player 1' }), 'Robin')
  await user.click(screen.getByRole('checkbox', { name: 'Player 1 won' }))
  await user.click(screen.getByRole('button', { name: 'Add this play' }))
  await waitFor(() => expect(client.postJson).toHaveBeenCalled())
  expect(client.postJson.mock.calls[0][0]).toBe('/api/board-games/2/plays')
  expect(client.postJson.mock.calls[0][1].players).toEqual([
    { name: 'Robin', score: '', won: true },
  ])
  expect(getMoreGroups().flatMap((group) => group.links.map((link) => link?.id))).toContain(
    'board-games',
  )
})

test('Spending shows what an hour cost and keeps the currency for the next payment', async () => {
  const user = userEvent.setup()
  answers['/api/games/g1/spending'] = {
    spends: [{ id: 4, spent_on: '2026-05-01', amount: '9.99', currency: 'EUR', what: 'Pass' }],
    spent: [{ currency: 'EUR', amount: '9.99' }],
    with_copies: [{ currency: 'EUR', amount: '29.99' }],
    an_hour: '1.50',
  }
  show(<SpendingPanel gameUuid="g1" />)
  expect(await screen.findByText(/for each hour played/)).toHaveTextContent('1.50')
  await user.click(screen.getByRole('button', { name: 'Add a payment' }))
  await user.type(screen.getByLabelText('Amount'), '5')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(client.postJson).toHaveBeenCalled())
  expect(client.postJson.mock.calls[0][1]).toMatchObject({ amount: '5', currency: 'EUR' })
  await user.click(screen.getByRole('button', { name: 'Remove Pass' }))
  expect(client.deleteJson).toHaveBeenCalledWith('/api/me/spending/4')
})

test('A repeating task is ticked with the date on this device', async () => {
  const user = userEvent.setup()
  const task: RepeatingTask = {
    id: 3,
    title: 'Water the farm',
    weekday: null,
    done: false,
    streak: 4,
    again_on: '2026-05-02',
    game: null,
  }
  expect(taskState(task)).toBe('Every day · 4 days in a row')
  expect(taskState({ ...task, weekday: 1, streak: 1 })).toBe('Every week from Tuesday')
  answers['/api/me/tasks'] = { tasks: [task] }
  show(<RepeatingTasks />)
  await user.click(await screen.findByRole('checkbox', { name: 'Water the farm' }))
  await waitFor(() => expect(client.putJson).toHaveBeenCalled())
  expect(client.putJson.mock.calls[0]).toEqual([
    '/api/me/tasks/3',
    { done: true, today: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) },
  ])
})

test('A game night says who brings what and who gives whom how much', async () => {
  const user = userEvent.setup()
  answers['/api/game-nights/7/items'] = {
    bring: [
      { id: 1, text: 'Crisps', who: null, mine: false },
      { id: 2, text: 'Dice', who: 'Robin', mine: false },
    ],
    costs: [{ id: 3, text: 'Pizza', who: 'Sam', mine: true, amount: '21.00', currency: 'EUR' }],
    sums: [
      { currency: 'EUR', total: '21.00', moves: [{ from: 'Robin', to: 'Sam', amount: '10.50' }] },
    ],
    sharing: 2,
  }
  show(<NightNeeds nightId={7} open hosting={false} />)
  expect(await screen.findByText(/Robin gives Sam/)).toHaveTextContent('10.50')
  expect(screen.queryByRole('button', { name: 'Remove Dice' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'I bring this: Crisps' }))
  expect(client.putJson).toHaveBeenCalledWith('/api/game-nights/7/items/1', { mine: true })
})

test('World records show only when there are any', async () => {
  answers['/api/games/g1/speedrun-records'] = { enabled: false, url: null, records: [] }
  answers['/api/games/g2/speedrun-records'] = {
    enabled: true,
    url: 'https://www.speedrun.com/harbour',
    records: [{ category: 'Any%', ms: 61500, by: 'Runner', date: '2026-01-02', url: null }],
  }
  const { container } = show(<SpeedrunRecords gameUuid="g1" />)
  await waitFor(() => expect(client.getJson).toHaveBeenCalled())
  expect(within(container).queryByText('World records')).toBeNull()
  show(<SpeedrunRecords gameUuid="g2" />)
  expect(await screen.findByText('Any%')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'speedrun.com' })).toHaveAttribute(
    'href',
    'https://www.speedrun.com/harbour',
  )
})

test('The cover picture is fetched only when a time is chosen', async () => {
  const user = userEvent.setup()
  show(<CoverCollage />)
  expect(screen.queryByRole('img')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'This month' }))
  expect(screen.getByRole('img')).toHaveAttribute('src', '/api/me/collage.jpg?period=month')
})

test('Wishes are looked up one by one and added up', async () => {
  const user = userEvent.setup()
  const price = {
    found: true,
    before: null,
    free: false,
    url: 'https://shop.test/1',
    demo_url: null,
  }
  answers['/api/me/wishes/1/price'] = {
    ...price,
    price: '9.50',
    currency: null,
    demo_url: 'https://shop.test/demo',
  }
  answers['/api/me/wishes/2/price'] = { ...price, price: '10.00', currency: null }
  const wishes = [
    { id: 1, title: 'One' },
    { id: 2, title: 'Two' },
  ]
  function Both() {
    const found = useWishPrices(wishes)
    return (
      <>
        <WishPriceBar wishes={wishes} found={found} />
        <WishPriceLine price={found.prices[1]} />
      </>
    )
  }
  show(<Both />)
  expect(client.getJson).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Look up Steam prices' }))
  expect(await screen.findByText(/19\.50 for all of them/)).toHaveTextContent('2 of 2 found')
  expect(screen.getByRole('link', { name: 'Try the demo' })).toBeInTheDocument()
  expect(wishTotal([])).toBe('')
})
