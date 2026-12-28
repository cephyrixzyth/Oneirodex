import { render, screen, waitFor } from '@testing-library/react'
import { ShellHarness } from '../testShell'
import { expect, test, vi } from 'vitest'
import { ContinueStrip } from './ContinueStrip'

const fetchContinueGames = vi.fn()
vi.mock('../api/saves', async () => ({
  ...(await vi.importActual<object>('../api/saves')),
  fetchContinueGames: () => fetchContinueGames(),
}))

const state = { slot_name: 'auto', updated_at: '2026-03-01T10:00:00Z', has_picture: true }

test('each game shows its last screen and opens there', async () => {
  fetchContinueGames.mockResolvedValue({
    games: [
      {
        uuid: 'g1',
        name: 'Tin Can Tennis',
        play_url: '/static/vendor/webretro/webretro.html?guid=g1',
        state,
      },
      {
        uuid: 'g2',
        name: 'Orbit Brawl',
        play_url: '/play?guid=g2',
        state: { ...state, has_picture: false },
      },
    ],
  })
  const { container } = render(<ContinueStrip />, { wrapper: ShellHarness })
  const link = await screen.findByRole('link', { name: /Tin Can Tennis/ })
  expect(link).toHaveAttribute('href', '/static/vendor/webretro/webretro.html?guid=g1&resume=auto')
  expect(container.querySelectorAll('img')).toHaveLength(1)
  expect(container.querySelector('img')?.getAttribute('src')).toContain(
    '/api/games/g1/saves/auto/picture?v=',
  )
})

test('stays away when there is nothing to continue or the list fails', async () => {
  fetchContinueGames.mockRejectedValue(new Error('down'))
  const { container } = render(<ContinueStrip />, { wrapper: ShellHarness })
  await waitFor(() => expect(fetchContinueGames).toHaveBeenCalled())
  expect(container).toBeEmptyDOMElement()
})
