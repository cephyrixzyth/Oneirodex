import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { DiscoverSurprise } from './DiscoverSurprise'

function jsonResponse(body: unknown) {
  const payload = JSON.stringify(body)
  return {
    ok: true,
    headers: {
      get(name: string) {
        return String(name).toLowerCase() === 'content-type' ? 'application/json' : null
      },
    },
    json: async () => body,
    text: async () => payload,
  }
}

function mockSurprise(picks: Array<Record<string, unknown>>) {
  const calls: string[] = []
  let next = 0
  global.fetch = vi.fn((url) => {
    calls.push(String(url))
    const pick = picks[Math.min(next, picks.length - 1)]
    next += 1
    return Promise.resolve(jsonResponse({ ok: true, genres: [], genre: null, ...pick }))
  }) as unknown as typeof global.fetch
  return calls
}

function DetailsStub() {
  const { uuid } = useParams()
  return (
    <div>
      <p>Details for {uuid}</p>
      <DiscoverSurprise />
    </div>
  )
}

function renderSurprise() {
  return render(
    <MemoryRouter initialEntries={['/discover']}>
      <Routes>
        <Route path="/discover" element={<DiscoverSurprise />} />
        <Route path="/game_details/:uuid" element={<DetailsStub />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => window.sessionStorage.clear())

test('one press opens the picked game, with no panel in between', async () => {
  const calls = mockSurprise([{ game: { uuid: 'g-1', name: 'First' }, reason: 'Picked' }])
  renderSurprise()

  expect(calls).toHaveLength(0)
  await userEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
  expect(await screen.findByText('Details for g-1')).toBeInTheDocument()
  expect(calls).toHaveLength(1)
})

test('pressing again skips games it already picked this session', async () => {
  const calls = mockSurprise([
    { game: { uuid: 'g-1', name: 'First' }, reason: 'Picked' },
    { game: { uuid: 'g-2', name: 'Second' }, reason: 'Picked' },
  ])
  renderSurprise()

  await userEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
  await screen.findByText('Details for g-1')
  await userEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
  expect(await screen.findByText('Details for g-2')).toBeInTheDocument()
  expect(calls.at(-1)).toContain('exclude=g-1')
})

test('says why when there is nothing to pick, and stays put', async () => {
  mockSurprise([{ game: null, reason: 'Play a few games first.' }])
  renderSurprise()

  await userEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
  expect(await screen.findByText('Play a few games first.')).toBeInTheDocument()
  expect(screen.queryByText(/Details for/)).not.toBeInTheDocument()
})

test('a failed draw shows a retry note', async () => {
  global.fetch = vi.fn(() => Promise.reject(new Error('down'))) as unknown as typeof global.fetch
  renderSurprise()

  await userEvent.click(screen.getByRole('button', { name: 'Surprise me' }))
  expect(await screen.findByText('Couldn’t pick right now. Try again.')).toBeInTheDocument()
})
