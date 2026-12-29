import type { ReactNode } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AlongDetail, CupDetail, UpNextGame } from '../api/evenings'
import { ShellHarness } from '../testShell'
import { GuestModeDialog } from '../chrome/GuestMode'
import { getMoreGroups, getPrimaryLinks } from '../chrome/navConfig'
import { RunsPanel } from '../components/scores/RunsPanel'
import { ScoresPanel } from '../components/scores/ScoresPanel'
import { UpNextStrip } from '../components/UpNextStrip'
import { PlayAlongsPage } from './PlayAlongsPage'
import { RememberPage } from './RememberPage'
import { TournamentsPage } from './TournamentsPage'
import { UpNextPage, moved } from './UpNextPage'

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
  answers = { '/api/household/people': { people: [{ id: 2, name: 'Robin' }] } }
  client.getJson.mockReset().mockImplementation(async (url: string) => {
    if (url in answers) return answers[url]
    throw new Error(`No answer for ${url}`)
  })
  for (const verb of [client.postJson, client.putJson, client.deleteJson])
    verb.mockReset().mockResolvedValue({})
})

const show = (node: ReactNode, path = '/') =>
  render(
    <ShellHarness router initialEntries={[path]} viewer={{ userId: 1 }}>
      {node}
    </ShellHarness>,
  )

const cup: CupDetail = {
  id: 7,
  title: 'Friday cup',
  kind: 'knockout',
  extra: false,
  host: 'Sam',
  hosting: true,
  game: null,
  entrants: ['Sam', 'Robin', 'Kit'],
  finished: false,
  champion: null,
  played: 0,
  matches_total: 2,
  can_report: true,
  stages: [
    { name: 'Semi-finals', matches: [{ id: 'w1-2', sides: [1, 2], score: null, winner: null }] },
    { name: 'Final', matches: [{ id: 'w2-1', sides: [0, null], score: null, winner: null }] },
  ],
  standings: null,
}

const cupRoutes = (
  <Routes>
    <Route path="/tournaments" element={<TournamentsPage />} />
    <Route path="/tournaments/:cupId" element={<TournamentsPage />} />
  </Routes>
)

test('starts a tournament with people here and people who are only a name', async () => {
  const user = userEvent.setup()
  answers['/api/tournaments'] = { tournaments: [] }
  answers['/api/tournaments/7'] = { tournament: cup }
  answers['/api/scores'] = { scores: [] }
  client.postJson.mockResolvedValue({ tournament: cup })
  show(cupRoutes, '/tournaments')
  await user.click(await screen.findByRole('button', { name: 'Start a tournament' }))
  await user.click(await screen.findByLabelText('Robin'))
  await user.type(screen.getByLabelText('Other people or teams'), 'Kit')
  await user.click(screen.getByLabelText('Draw the order at random'))
  await user.click(screen.getByRole('button', { name: 'Start with 3 players' }))
  expect(client.postJson).toHaveBeenCalledWith(
    '/api/tournaments',
    expect.objectContaining({
      kind: 'knockout',
      shuffle: false,
      entrants: [{ user_id: 1 }, { user_id: 2 }, { name: 'Kit' }],
    }),
  )
  expect(await screen.findByRole('heading', { name: 'Friday cup' })).toBeInTheDocument()
})

test('a level knockout match asks who went through; one without players takes no result', async () => {
  const user = userEvent.setup()
  answers['/api/tournaments/7'] = { tournament: cup }
  show(cupRoutes, '/tournaments/7')
  const open = await screen.findAllByRole('button', { name: /^Fill in the result/ })
  expect(open).toHaveLength(1)
  await user.click(open[0])
  await user.type(screen.getByRole('spinbutton', { name: 'Robin' }), '2')
  await user.type(screen.getByRole('spinbutton', { name: 'Kit' }), '2')
  await user.click(screen.getByRole('radio', { name: 'Kit' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(client.putJson).toHaveBeenCalledWith('/api/tournaments/7/matches/w1-2', {
    score: [2, 2],
    winner: 2,
  })
})

const along: AlongDetail = {
  id: 3,
  title: 'Harbor together',
  game: { uuid: 'g1', name: 'Harbor Racers' },
  parts: ['The docks', 'The storm'],
  host: 'Robin',
  hosting: false,
  ends_on: null,
  joined: true,
  reached: 1,
  members: [{ id: 1, name: 'Sam', reached: 1 }],
  comments: [
    {
      id: 9,
      name: 'Robin',
      part: 1,
      text: 'What a start',
      created_at: '2026-01-02T10:00:00Z',
      can_remove: false,
    },
  ],
  waiting: [{ part: 2, count: 3 }],
}

test('a play-along shows what is safe and only counts the rest', async () => {
  const user = userEvent.setup()
  answers['/api/play-alongs/3'] = { along }
  show(
    <Routes>
      <Route path="/play-alongs/:alongId" element={<PlayAlongsPage />} />
    </Routes>,
    '/play-alongs/3',
  )
  expect(await screen.findByText('What a start')).toBeInTheDocument()
  expect(screen.getByText(/3 comments wait until you have finished/)).toBeInTheDocument()
  await user.type(screen.getByLabelText('Write something'), 'Same here')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  expect(client.postJson).toHaveBeenCalledWith('/api/play-alongs/3/comments', {
    part: 1,
    text: 'Same here',
  })
  await user.selectOptions(screen.getByLabelText(/I have finished/), '2')
  expect(client.putJson).toHaveBeenCalledWith('/api/play-alongs/3/place', { reached: 2 })
})

test('finds a half-remembered game and says how the words were read', async () => {
  const user = userEvent.setup()
  answers['/api/remember?q=boats+on+a+console'] = {
    understood: ['“boats”'],
    games: [
      {
        uuid: 'g1',
        name: 'Harbor Racers',
        year: 1997,
        system: 'PSX',
        summary: null,
        why: ['mentions “boats”'],
        fits: 1,
        of: 1,
      },
    ],
  }
  show(<RememberPage />)
  await user.type(screen.getByLabelText('What you remember'), 'boats on a console')
  await user.click(screen.getByRole('button', { name: 'Find it' }))
  expect(await screen.findByRole('link', { name: 'Harbor Racers' })).toBeInTheDocument()
  expect(screen.getByText('Looked for: “boats”')).toBeInTheDocument()
  expect(screen.getByText('Fits: mentions “boats”')).toBeInTheDocument()
})

const line: UpNextGame[] = ['a', 'b', 'c'].map((uuid) => ({
  uuid,
  name: `Game ${uuid}`,
  hltb_hours: 5,
  play_url: null,
}))

test('moves games around in Up next', async () => {
  const user = userEvent.setup()
  expect(moved(line, 2, 0)).toEqual(['c', 'a', 'b'])
  expect(moved(line, 0, 1)).toEqual(['b', 'a', 'c'])
  answers['/api/me/up-next'] = { games: line }
  show(<UpNextPage />)
  await user.click(await screen.findByRole('button', { name: 'Move Game c to the front' }))
  expect(client.putJson).toHaveBeenCalledWith('/api/me/up-next', { games: ['c', 'a', 'b'] })
  expect(screen.getByText('About 15 h to finish them all')).toBeInTheDocument()
})

test('the Discover strip stays away while the list is empty', async () => {
  answers['/api/me/up-next'] = { games: [] }
  const { container } = show(<UpNextStrip />)
  await waitFor(() => expect(client.getJson).toHaveBeenCalled())
  expect(container).toBeEmptyDOMElement()
})

test('adds a time to a board', async () => {
  const user = userEvent.setup()
  answers['/api/games/g1/scores'] = {
    private: false,
    boards: [
      {
        kind: 'time',
        board: 'Any%',
        best: [
          {
            id: 1,
            name: 'Robin',
            mine: false,
            value: 65000,
            splits: null,
            note: null,
            achieved_on: '2026-01-02',
          },
        ],
        mine: [],
      },
    ],
  }
  show(<ScoresPanel gameUuid="g1" />)
  const board = await screen.findByRole('region', { name: 'Any%' })
  expect(within(board).getByText('1:05.000')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Add a score or time' }))
  await user.type(screen.getByLabelText('Time'), '1:75')
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  await user.clear(screen.getByLabelText('Time'))
  await user.type(screen.getByLabelText('Time'), '1:02.5')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(client.postJson).toHaveBeenCalledWith(
    '/api/games/g1/scores',
    expect.objectContaining({ kind: 'time', board: 'Any%', value: 62500 }),
  )
})

test('starts a challenge run from an idea', async () => {
  const user = userEvent.setup()
  answers['/api/games/g1/runs'] = { runs: [] }
  show(<RunsPanel gameUuid="g1" />)
  await user.click(await screen.findByRole('button', { name: 'Start a run' }))
  await user.click(screen.getByRole('button', { name: 'No deaths' }))
  await user.click(screen.getByRole('button', { name: 'Start the run' }))
  expect(client.postJson).toHaveBeenCalledWith('/api/games/g1/runs', {
    title: 'No deaths',
    rules: ['Dying ends the run'],
  })
})

test('guest mode asks for the PIN twice, and takes a PIN or the password back', async () => {
  const user = userEvent.setup()
  const done = vi.fn()
  const { unmount } = show(<GuestModeDialog isGuest={false} onClose={vi.fn()} onDone={done} />)
  await user.type(screen.getByLabelText('Choose a PIN'), '1234')
  await user.type(screen.getByLabelText(/The PIN again/), '1235')
  expect(screen.getByRole('button', { name: 'Start guest mode' })).toBeDisabled()
  await user.type(screen.getByLabelText(/The PIN again/), '{Backspace}4')
  await user.click(screen.getByRole('button', { name: 'Start guest mode' }))
  expect(client.postJson).toHaveBeenCalledWith('/api/me/guest', { pin: '1234' })
  await waitFor(() => expect(done).toHaveBeenCalled())
  unmount()

  client.deleteJson.mockRejectedValueOnce(new Error('That is not the PIN'))
  show(<GuestModeDialog isGuest onClose={vi.fn()} onDone={done} />)
  await user.type(screen.getByLabelText('PIN'), '9999')
  await user.click(screen.getByRole('button', { name: 'Leave guest mode' }))
  expect(await screen.findByText('That is not the PIN')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Use my password' }))
  await user.type(screen.getByLabelText('Your password'), 'secret')
  await user.click(screen.getByRole('button', { name: 'Leave guest mode' }))
  expect(client.deleteJson).toHaveBeenLastCalledWith('/api/me/guest', { password: 'secret' })
})

test('a guest’s menu holds only places to look around and play', () => {
  const ids = [
    ...getPrimaryLinks({ isGuest: true }),
    ...getMoreGroups({ isGuest: true, showFamily: true, showHelp: true }).flatMap(
      (group) => group.links,
    ),
  ].map((link) => link?.id)
  expect(ids).toContain('library')
  for (const hidden of ['downloads', 'favorites', 'chat', 'notifications', 'family', 'help'])
    expect(ids).not.toContain(hidden)
})
