import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { SocialCompanionDock } from './SocialCompanionDock'
import { stubFetch } from '../testJsonResponse'

beforeEach(() => {
  try {
    localStorage?.clear?.()
  } catch {
    // jsdom may lack localStorage
  }
  stubFetch(async (input: any) => {
    const url = String(input)
    if (url.includes('/api/social/friends')) {
      return {
        ok: true,
        json: async () => ({
          friends: [
            {
              id: 1,
              status: 'accepted',
              direction: 'outgoing',
              user: {
                id: 9,
                name: 'Alex',
                presence: { status: 'online', game_uuid: null, game_name: null },
              },
            },
          ],
        }),
      }
    }
    if (url.includes('/api/social/status')) {
      return {
        ok: true,
        json: async () => ({
          friend_count: 1,
          pending_incoming: 0,
          now_playing: [],
          presence: [],
        }),
      }
    }
    return { ok: false, json: async () => ({}) }
  })
  ;(globalThis as any).__odEventSourceCalls = []
  vi.stubGlobal(
    'EventSource',
    class {
      constructor(url: any) {
        ;(globalThis as any).__odEventSourceCalls.push(url)
        ;(this as any).url = url
        ;(this as any).addEventListener = () => {}
        ;(this as any).close = () => {}
      }
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test('dock shows friends with gaming actions', async () => {
  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" gameUuid="game-1" defaultOpen />
    </MemoryRouter>,
  )

  expect(await screen.findByText('Alex')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^DM$/i })).toBeInTheDocument()
  // No voice client ships yet, so the party shortcut stays hidden.
  expect(screen.queryByRole('button', { name: /^Party$/i })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Share$/i })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /pop out/i })).toBeInTheDocument()
})

test('launcher opens collapsed dock', async () => {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" defaultOpen={false} />
    </MemoryRouter>,
  )

  await user.click(screen.getByRole('button', { name: /open friends companion/i }))
  await waitFor(() => {
    expect(screen.getByLabelText(/friends companion/i)).toBeInTheDocument()
  })
})

test('od-open-social-companion event opens the dock', async () => {
  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" defaultOpen={false} />
    </MemoryRouter>,
  )
  expect(screen.getByRole('button', { name: /open friends companion/i })).toBeInTheDocument()
  window.dispatchEvent(new CustomEvent('od-open-social-companion'))
  await waitFor(() => {
    expect(screen.getByLabelText(/friends companion/i)).toBeInTheDocument()
  })
})

test('closed dock never opens activity EventSource', async () => {
  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" defaultOpen={false} />
    </MemoryRouter>,
  )
  await screen.findByRole('button', { name: /open friends companion/i })
  await new Promise((resolve) => setTimeout(resolve, 1700))
  expect((globalThis as any).__odEventSourceCalls || []).toHaveLength(0)
})

test('open dock connects activity EventSource after defer', async () => {
  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" defaultOpen />
    </MemoryRouter>,
  )
  expect(await screen.findByText('Alex')).toBeInTheDocument()
  await waitFor(
    () => {
      expect((globalThis as any).__odEventSourceCalls).toContain('/api/activity/stream')
    },
    { timeout: 2500 },
  )
})

test('failed friends load uses PageStatus with Retry', async () => {
  const user = userEvent.setup()
  let failFriends = true
  stubFetch(async (input: any) => {
    const url = String(input)
    if (url.includes('/api/social/friends')) {
      if (failFriends) {
        throw new Error('network')
      }
      return {
        ok: true,
        json: async () => ({
          friends: [
            {
              id: 1,
              status: 'accepted',
              direction: 'outgoing',
              user: {
                id: 9,
                name: 'Alex',
                presence: { status: 'online', game_uuid: null, game_name: null },
              },
            },
          ],
        }),
      }
    }
    if (url.includes('/api/social/status')) {
      return {
        ok: true,
        json: async () => ({
          friend_count: 1,
          pending_incoming: 0,
          now_playing: [],
          presence: [],
        }),
      }
    }
    return { ok: false, json: async () => ({}) }
  })

  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" defaultOpen />
    </MemoryRouter>,
  )

  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load friends.')
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()

  failFriends = false
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Alex')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('Now playing shows an empty line when nobody is playing', async () => {
  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" defaultOpen />
    </MemoryRouter>,
  )

  expect(await screen.findByText('Alex')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Now playing' })).toBeInTheDocument()
  expect(await screen.findByText('Nobody’s playing right now.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Activity' })).toBeInTheDocument()
})

test('Activity feed off hides Now playing and the Activity link', async () => {
  render(
    <MemoryRouter>
      <SocialCompanionDock mode="dock" defaultOpen enableActivity={false} />
    </MemoryRouter>,
  )

  expect(await screen.findByText('Alex')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Now playing' })).not.toBeInTheDocument()
  expect(screen.queryByText('Nobody’s playing right now.')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Activity' })).not.toBeInTheDocument()
})
