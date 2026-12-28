import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { ShellConfigProvider } from '@oneirodex/ui'
import { MusicPage } from './MusicPage'
import * as api from '../api/music'
import { playTracks } from '../utils/musicPlayer'

vi.mock('../api/music', async (original) => ({
  ...(await original<typeof api>()),
  fetchMusic: vi.fn(),
  fetchMix: vi.fn(),
  fetchPlaylist: vi.fn(),
  fetchSoundtrack: vi.fn(),
  changePlaylist: vi.fn(),
}))
vi.mock('../utils/musicPlayer', async (original) => ({
  ...(await original<object>()),
  playTracks: vi.fn(),
}))

const game = { uuid: 'g', name: 'Alpha', cover_url: null }
const tracks = [1, 2].map((id) => ({ id, title: `Track ${id}`, game }))

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ShellConfigProvider value={{ enableNewChrome: false }}>
        <MemoryRouter>
          <MusicPage />
        </MemoryRouter>
      </ShellConfigProvider>
    </QueryClientProvider>,
  )
}

test('an empty library says how to add a soundtrack', async () => {
  vi.mocked(api.fetchMusic).mockResolvedValue({ albums: [], playlists: [] })
  show()
  expect(await screen.findByText(/folder named “Soundtrack”/)).toBeInTheDocument()
  expect(screen.queryByText('Mixes')).toBeNull()
})

test('plays a mix, and changes the order of a playlist', async () => {
  vi.mocked(api.fetchMusic).mockResolvedValue({
    albums: [{ ...game, tracks: 2 }],
    playlists: [{ id: 5, name: 'Calm', tracks: 2 }],
  })
  vi.mocked(api.fetchMix).mockResolvedValue(tracks)
  vi.mocked(api.fetchPlaylist).mockResolvedValue({ id: 5, name: 'Calm', tracks })
  vi.mocked(api.changePlaylist).mockResolvedValue({
    id: 5,
    name: 'Calm',
    tracks: [tracks[1], tracks[0]],
  })
  show()
  await userEvent.click(await screen.findByRole('button', { name: /Lately played/ }))
  expect(api.fetchMix).toHaveBeenCalledWith('recent')
  expect(playTracks).toHaveBeenCalledWith(tracks)

  await userEvent.click(screen.getByRole('button', { name: /Calm/ }))
  expect(await screen.findByRole('button', { name: 'Move Track 1 up' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Move Track 1 down' }))
  expect(api.changePlaylist).toHaveBeenCalledWith(5, { tracks: [2, 1] })
  expect(await screen.findByRole('button', { name: 'Move Track 2 up' })).toBeDisabled()
})

test('an open playlist is read again after adding to it', async () => {
  vi.mocked(api.fetchMusic).mockResolvedValue({
    albums: [{ ...game, tracks: 3 }],
    playlists: [{ id: 5, name: 'Calm', tracks: 2 }],
  })
  const third = { id: 3, title: 'Track 3', game }
  vi.mocked(api.fetchSoundtrack).mockResolvedValue([third])
  vi.mocked(api.fetchPlaylist).mockResolvedValue({ id: 5, name: 'Calm', tracks })
  vi.mocked(api.changePlaylist).mockReset()
  vi.mocked(api.changePlaylist).mockImplementation(async () => {
    const longer = { id: 5, name: 'Calm', tracks: [...tracks, third] }
    vi.mocked(api.fetchPlaylist).mockResolvedValue(longer)
    return longer
  })
  show()
  await userEvent.click(await screen.findByRole('button', { name: /Calm/ }))
  await screen.findByRole('button', { name: 'Move Track 1 down' })
  await userEvent.click(screen.getByRole('button', { name: 'Add Alpha to a playlist' }))
  await screen.findByRole('option', { name: 'Calm' })
  await userEvent.click(screen.getByRole('button', { name: 'Add' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Take Track 3 off' }))
  expect(api.changePlaylist).toHaveBeenLastCalledWith(5, { tracks: [1, 2] })
  await userEvent.click(screen.getByRole('button', { name: 'Move Track 1 down' }))
  expect(api.changePlaylist).toHaveBeenLastCalledWith(5, { tracks: [2, 1, 3] })
})
