import { act, render } from '@testing-library/react'
import { setSoundSettings } from '@oneirodex/ui'
import * as music from '../api/music'
import { useGameMusic } from './gameMusic'

vi.mock('../api/music', async (original) => ({
  ...(await original<typeof music>()),
  fetchSoundtrack: vi.fn(),
}))

function Page({ uuid }: { uuid: string }) {
  useGameMusic(uuid, 100)
  return null
}

const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue()

beforeEach(() => {
  vi.useFakeTimers()
  window.localStorage.clear()
  play.mockClear()
  vi.mocked(music.fetchSoundtrack).mockReset()
  vi.mocked(music.fetchSoundtrack).mockResolvedValue([
    { id: 5, title: 'Theme', game: { uuid: 'g', name: 'G', cover_url: null } },
  ])
})
afterEach(() => vi.useRealTimers())
afterAll(() => {
  play.mockRestore()
  pause.mockRestore()
})

test('asks for nothing while it is off, plays when on, and gives way to a video with sound', async () => {
  const { rerender } = render(<Page uuid="g" />)
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(music.fetchSoundtrack).not.toHaveBeenCalled()

  act(() => setSoundSettings({ gameMusic: true }))
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(play).toHaveBeenCalledTimes(1)

  // Passing over a game does not fetch its music.
  rerender(<Page uuid="h" />)
  await act(() => vi.advanceTimersByTimeAsync(50))
  rerender(<Page uuid="i" />)
  const video = document.body.appendChild(document.createElement('video'))
  video.dispatchEvent(new Event('play'))
  await act(() => vi.advanceTimersByTimeAsync(500))
  expect(vi.mocked(music.fetchSoundtrack).mock.calls.map(([uuid]) => uuid)).toEqual(['g', 'i'])
  expect(play).toHaveBeenCalledTimes(1)
  video.remove()
})
