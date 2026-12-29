import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { fetchGameDetails } from '../api/gameDetails'
import { ShellHarness } from '../testShell'
import { TapPage } from './TapPage'

vi.mock('../api/gameDetails')

afterEach(() => vi.clearAllMocks())

function open(path: string) {
  render(
    <ShellHarness>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/tap/:uuid" element={<TapPage />} />
          <Route path="/game_details/:uuid" element={<p>The game page</p>} />
        </Routes>
      </MemoryRouter>
    </ShellHarness>,
  )
}

test('a plain code opens the game page', async () => {
  open('/tap/g1')
  expect(await screen.findByText('The game page')).toBeInTheDocument()
  expect(fetchGameDetails).not.toHaveBeenCalled()
})

test('a code that starts a game falls back to its page', async () => {
  vi.mocked(fetchGameDetails).mockResolvedValue({ uuid: 'g1', can_play_in_browser: false })
  open('/tap/g1?do=play')
  expect(await screen.findByText('The game page')).toBeInTheDocument()
})

test('says so when the game cannot be opened', async () => {
  vi.mocked(fetchGameDetails).mockRejectedValue(new Error('Game not found'))
  open('/tap/g1?do=play')
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
})
