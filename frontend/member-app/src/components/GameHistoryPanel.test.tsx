import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { GameHistoryPanel } from './GameHistoryPanel'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown) {
  return new Response(JSON.stringify({ ok: true, ...(body as object) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('lists events by year and filters to my activity', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    json({
      events: [
        {
          kind: 'play',
          at: '2026-11-02T20:00:00+00:00',
          title: 'You played for 1 h 5 min',
          detail: 'beat the water temple',
          mine: true,
        },
        {
          kind: 'update',
          at: '2026-03-01T12:00:00+00:00',
          title: 'Update file added',
          detail: 'v1.1.zip',
          mine: false,
        },
        {
          kind: 'released',
          at: '1998-11-21T00:00:00+00:00',
          title: 'Released',
          detail: null,
          mine: false,
        },
      ],
    }),
  )
  render(<GameHistoryPanel gameUuid="g1" />)
  expect(await screen.findByText('You played for 1 h 5 min')).toBeInTheDocument()
  expect(screen.getByText('beat the water temple')).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '2026' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: '1998' })).toBeInTheDocument()

  await userEvent.click(screen.getByLabelText('Only my activity'))
  expect(screen.queryByText('Released')).toBeNull()
  expect(screen.getByText('You played for 1 h 5 min')).toBeInTheDocument()
})

test('says so when there is nothing', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ events: [] }))
  render(<GameHistoryPanel gameUuid="g2" />)
  expect(await screen.findByText('Nothing here yet.')).toBeInTheDocument()
})
