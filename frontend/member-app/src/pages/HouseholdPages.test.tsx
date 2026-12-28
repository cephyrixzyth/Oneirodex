import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { searchGames } from '../api/collections'
import * as api from '../api/household'
import type { FamilyChild, GameNight, PlayTime, TogetherRound } from '../api/household'
import { ShellHarness } from '../testShell'
import { FamilyPage } from './FamilyPage'
import { GameNightsPage } from './GameNightsPage'
import { TogetherPage } from './TogetherPage'

vi.mock('../api/household')
vi.mock('../api/collections')
vi.mock('../api/feeds')

afterEach(() => vi.clearAllMocks())

const show = (at: string, shell: Record<string, unknown> = {}) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <ShellHarness shell={shell}>
        <Routes>
          <Route path="/family" element={<FamilyPage />} />
          <Route path="/game-nights/:nightId?" element={<GameNightsPage />} />
          <Route path="/together/:roundId?" element={<TogetherPage />} />
        </Routes>
      </ShellHarness>
    </MemoryRouter>,
  )

const night: GameNight = {
  id: 4,
  title: 'Friday',
  starts_at: '2027-01-08T19:00:00+00:00',
  timezone: 'UTC',
  location: 'Living room',
  notes: '',
  remind_minutes: 60,
  host: 'mira',
  hosting: false,
  cancelled: false,
  past: false,
  my_answer: null,
  guests: [
    { id: 1, name: 'mira', answer: 'yes' },
    { id: 2, name: 'jo', answer: null },
  ],
  games: [
    {
      uuid: 'g1',
      name: 'Gauntlet',
      cover_url: null,
      votes: ['mira'],
      voted: false,
      chosen: false,
      mine: false,
    },
  ],
  hidden_games: 1,
} as unknown as GameNight

test('a guest answers, votes and suggests, but cannot choose or cancel', async () => {
  vi.mocked(api.fetchNight).mockResolvedValue(night)
  vi.mocked(searchGames).mockResolvedValue([
    { uuid: 'g1', name: 'Gauntlet' },
    { uuid: 'g2', name: 'Gauntlet II' },
  ])
  show('/game-nights/4')
  await userEvent.click(await screen.findByRole('button', { name: 'I’m coming' }))
  expect(api.answerNight).toHaveBeenCalledWith(4, 'yes')
  await userEvent.click(screen.getByRole('button', { name: 'Vote' }))
  expect(api.voteForGame).toHaveBeenCalledWith(4, 'g1', true)
  expect(screen.queryByRole('button', { name: 'Choose' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Cancel the night' })).toBeNull()
  expect(screen.getByText(/One more game is on the list/)).toBeInTheDocument()

  await userEvent.type(screen.getByRole('searchbox', { name: 'Suggest a game' }), 'gaun')
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Gauntlet II' }))
  expect(api.suggestGame).toHaveBeenCalledWith(4, 'g2')
  expect(screen.queryByRole('button', { name: 'Gauntlet' })).toBeNull()
})

test('plans a night with the people ticked', async () => {
  vi.mocked(api.fetchNights).mockResolvedValue({ coming: [], past: [] })
  vi.mocked(api.fetchPeople).mockResolvedValue([{ id: 2, name: 'jo' }])
  vi.mocked(api.deviceTimezone).mockReturnValue('Europe/Berlin')
  vi.mocked(api.saveNight).mockResolvedValue(night)
  vi.mocked(api.fetchNight).mockResolvedValue(night)
  show('/game-nights')
  await userEvent.click(await screen.findByRole('button', { name: 'Plan a game night' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Friday')
  await userEvent.click(await screen.findByRole('checkbox', { name: 'jo' }))
  await userEvent.click(screen.getByRole('button', { name: 'Send invitations' }))
  expect(api.saveNight).toHaveBeenCalledWith(
    null,
    expect.objectContaining({
      title: 'Friday',
      guest_ids: [2],
      timezone: 'Europe/Berlin',
      starts_at: expect.stringMatching(/Z$/),
    }),
  )
  expect(await screen.findByRole('heading', { name: 'Friday' })).toBeInTheDocument()
})

const round = {
  id: 9,
  started_by_me: true,
  members: [
    { id: 1, name: 'mira', me: true, swiped: ['g1'] },
    { id: 2, name: 'jo', me: false, swiped: [] },
  ],
  games: [
    {
      uuid: 'g1',
      name: 'Gauntlet',
      why: 'Up to 4 on one screen',
      cover_url: null,
      summary: '',
      hours: 3,
    },
    {
      uuid: 'g2',
      name: 'Hidden Palace',
      why: 'Up to 2 on one screen',
      cover_url: null,
      summary: '',
      hours: null,
    },
  ],
  agreed: [],
  finished: false,
  closest: [],
} satisfies TogetherRound

test('answers by button and arrow key, and for the next person when the device goes round', async () => {
  vi.mocked(api.fetchRound).mockResolvedValue(round)
  vi.mocked(api.swipeGame).mockResolvedValue(round)
  show('/together/9')
  expect(await screen.findByRole('heading', { name: 'Hidden Palace' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Yes' }))
  expect(api.swipeGame).toHaveBeenLastCalledWith(9, 'g2', true, 1)

  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Answering for' }), 'jo')
  expect(screen.getByRole('heading', { name: 'Gauntlet' })).toBeInTheDocument()
  ;(document.activeElement as HTMLElement).blur()
  await userEvent.keyboard('{ArrowLeft}')
  expect(api.swipeGame).toHaveBeenLastCalledWith(9, 'g1', false, 2)
})

test('shows what everyone agreed on', async () => {
  vi.mocked(api.fetchRound).mockResolvedValue({ ...round, agreed: ['g2'] })
  show('/together/9')
  const result = (await screen.findByRole('heading', { name: 'You all said yes' })).closest(
    'section',
  )!
  expect(within(result).getByRole('link', { name: 'Hidden Palace' })).toHaveAttribute(
    'href',
    '/game_details/g2',
  )
  expect(
    within(result).getByRole('button', { name: 'Plan a game night with it' }),
  ).toBeInTheDocument()
})

const today: PlayTime = {
  allowed: true,
  seconds_left: 1800,
  reason: 'limit',
  used_seconds: 1800,
  allowance_minutes: 60,
  extra_minutes: 0,
  bedtime_start: null,
  bedtime_end: null,
  asked: false,
}
const week = { days: [0, 0, 3600, 0, 0, 0, 0], total_seconds: 3600, games: [] }
const child = {
  id: 7,
  name: 'sam',
  limits: { weekday_minutes: 60, weekend_minutes: null, bedtime_start: null, bedtime_end: null },
  today,
  played_today: 1800,
  request: { id: 3, minutes: 30, note: 'boss fight' },
  this_week: week,
  last_week: week,
} as unknown as FamilyChild

test('a parent answers a request and changes the limits', async () => {
  vi.mocked(api.fetchFamily).mockResolvedValue([child])
  vi.mocked(api.deviceTimezone).mockReturnValue('America/New_York')
  show('/family', { role: 'admin', isAdmin: true })
  await userEvent.click(await screen.findByRole('button', { name: 'Give 30 minutes' }))
  expect(api.answerTimeRequest).toHaveBeenCalledWith(3, true)
  const weekend = screen.getByRole('spinbutton', { name: 'Minutes on Saturday and Sunday' })
  await userEvent.type(weekend, '120')
  await userEvent.clear(screen.getByRole('spinbutton', { name: 'Minutes on Monday to Friday' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save limits' }))
  expect(api.saveLimits).toHaveBeenCalledWith(7, {
    weekday_minutes: null,
    weekend_minutes: 120,
    bedtime_start: null,
    bedtime_end: null,
    timezone: 'America/New_York',
  })
})

test('a child sees what is left and asks for more', async () => {
  vi.mocked(api.fetchPlayTime).mockResolvedValue(today)
  show('/family', { role: 'child', isChild: true })
  expect(await screen.findByRole('heading', { name: '30 min left today.' })).toBeInTheDocument()
  await userEvent.type(screen.getByRole('textbox', { name: 'Why' }), 'boss fight')
  await userEvent.click(screen.getByRole('button', { name: 'Ask' }))
  await waitFor(() => expect(api.askForTime).toHaveBeenCalledWith(30, 'boss fight'))
  expect(api.fetchFamily).not.toHaveBeenCalled()
})
