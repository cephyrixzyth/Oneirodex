import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { setSoundSettings } from '@oneirodex/ui'
import * as client from '../api/client'
import { wakeAndWait } from '../api/devices'
import { WakeButtons } from '../components/WakeButtons'
import { ShellHarness } from '../testShell'
import { hushMenu, speakMenu } from '../utils/speakMenu'
import { SecondScreenPage } from './SecondScreenPage'

vi.mock('../api/client', async (original) => ({
  ...(await original<typeof client>()),
  getJson: vi.fn(),
  postJson: vi.fn(),
}))
vi.mock('../components/GuidesPanel', () => ({
  GuidesPanel: ({ gameUuid }: { gameUuid: string }) => <p>Guides of {gameUuid}</p>,
}))
vi.mock('../components/NotebookPanel', () => ({
  NotebookPanel: ({ gameUuid }: { gameUuid: string }) => <p>Notes of {gameUuid}</p>,
}))

const getJson = vi.mocked(client.getJson)
const postJson = vi.mocked(client.postJson)

beforeEach(() => {
  getJson.mockReset()
  postJson.mockReset().mockResolvedValue({ sent: true })
})

test('the second screen shows the papers of the running game', async () => {
  getJson.mockResolvedValue({
    game: { uuid: 'g1', name: 'Star Fox' },
    playing: true,
    since: '2026-01-01T00:00:00Z',
  })
  render(
    <ShellHarness router viewer={{ userId: 1 }}>
      <SecondScreenPage />
    </ShellHarness>,
  )
  await screen.findByText('Playing now')
  screen.getByText('Guides of g1')
  fireEvent.click(screen.getByRole('button', { name: 'Notes' }))
  await screen.findByText('Notes of g1')
})

test('the second screen says what it is for when nothing was played yet', async () => {
  getJson.mockResolvedValue({ game: null, playing: false, since: null })
  render(
    <ShellHarness router viewer={{ userId: 1 }}>
      <SecondScreenPage />
    </ShellHarness>,
  )
  await screen.findByText(/Leave this open on your phone/)
})

test('waking says when the device answers', async () => {
  getJson.mockImplementation(async (url: string) =>
    url === '/api/me/wake'
      ? { devices: [{ id: 'pc', name: 'Gaming PC', can_tell: true }] }
      : { on: true },
  )
  render(
    <ShellHarness router viewer={{ userId: 1 }}>
      <WakeButtons />
    </ShellHarness>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Gaming PC' }))
  await screen.findByText('Gaming PC is on.')
  expect(postJson).toHaveBeenCalledWith('/api/me/wake/pc', {})
})

test('waking gives up after a while, and asks nothing when nobody can tell', async () => {
  getJson.mockResolvedValue({ on: false })
  expect(await wakeAndWait({ id: 'pc', name: 'PC', can_tell: true }, 0)).toBe(false)
  getJson.mockClear()
  expect(await wakeAndWait({ id: 'tv', name: 'TV', can_tell: false }, 0)).toBe(null)
  expect(getJson).not.toHaveBeenCalled()
})

test('names are spoken only when asked for, and only the last one', async () => {
  const speak = vi.fn()
  vi.stubGlobal('speechSynthesis', { speak, cancel: vi.fn() })
  vi.stubGlobal(
    'SpeechSynthesisUtterance',
    class {
      constructor(public text: string) {}
    },
  )
  vi.useFakeTimers()
  try {
    speakMenu('Zelda')
    vi.runAllTimers()
    expect(speak).not.toHaveBeenCalled()
    act(() => setSoundSettings({ speak: true }))
    speakMenu('Zelda')
    speakMenu('  Star \n Fox ')
    vi.runAllTimers()
    expect(speak.mock.calls.map(([spoken]) => spoken.text)).toEqual(['Star Fox'])
    speakMenu('Gone')
    hushMenu()
    vi.runAllTimers()
    expect(speak).toHaveBeenCalledTimes(1)
  } finally {
    act(() => setSoundSettings({ speak: false }))
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
