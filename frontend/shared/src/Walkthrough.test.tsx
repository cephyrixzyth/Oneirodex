import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openWalkthrough, Walkthrough } from './Walkthrough.js'
import { placeCard } from './walkthroughPlacement.js'

const STEPS = [
  { title: 'First stop', body: 'One.', to: '/one' },
  { title: 'Second stop', body: 'Two.', to: '/two' },
]

let done: Record<string, boolean>
let puts: unknown[]
let putStatus: number
const visited: string[] = []

function Host({ start = '/start' }: { start?: string }) {
  const [location, setLocation] = useState(start)
  return (
    <Walkthrough
      id="member"
      welcome={{ title: 'Welcome', body: 'Look around?' }}
      steps={STEPS}
      location={location}
      navigate={(to) => {
        visited.push(to)
        setLocation(to)
      }}
    />
  )
}

beforeEach(() => {
  done = { member: false }
  puts = []
  putStatus = 200
  visited.length = 0
  window.localStorage.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        puts.push(JSON.parse(String(init.body)))
        return new Response('{}', { status: putStatus })
      }
      return new Response(JSON.stringify({ ok: true, done }), { status: 200 })
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))))

test('offers the tour, visits each page and records the finish', async () => {
  render(<Host />)
  fireEvent.click(await screen.findByRole('button', { name: 'Start the tour' }))
  expect(screen.getByRole('dialog', { name: 'First stop' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByRole('dialog', { name: 'Second stop' })).toBeInTheDocument()
  expect(visited).toEqual(['/one', '/two'])
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(visited).toEqual(['/one', '/two', '/one'])
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(puts).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(puts).toEqual([{ done: 'member' }]))
})

test('skipping from the offer records it without opening any page', async () => {
  render(<Host />)
  fireEvent.click(await screen.findByRole('button', { name: 'Skip the tour' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(puts).toEqual([{ done: 'member' }]))
  expect(visited).toEqual([])
})

test('Escape skips part-way through', async () => {
  render(<Host />)
  fireEvent.click(await screen.findByRole('button', { name: 'Start the tour' }))
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(puts).toHaveLength(1))
})

test('stays closed once done, and can be replayed', async () => {
  done = { member: true }
  render(<Host />)
  await settle()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  act(() => openWalkthrough())
  expect(screen.getByRole('dialog', { name: 'First stop' })).toBeInTheDocument()
})

test('stays closed when the server gives no usable answer', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 500 })),
  )
  render(<Host />)
  await settle()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('a server that cannot save does not ask again in this browser', async () => {
  putStatus = 403
  const first = render(<Host />)
  fireEvent.click(await screen.findByRole('button', { name: 'Skip the tour' }))
  await settle()
  first.unmount()
  render(<Host />)
  await settle()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('?tour=1 starts at the first step and leaves the address clean', async () => {
  done = { member: true }
  render(<Host start="/start?x=1&tour=1" />)
  expect(await screen.findByRole('dialog', { name: 'First stop' })).toBeInTheDocument()
  expect(visited[0]).toBe('/start?x=1')
})

test('the card sits beside its target and never leaves the screen', () => {
  const card = { width: 400, height: 200 }
  const wide = { width: 1280, height: 800 }
  expect(placeCard({ left: 10, top: 100, width: 200, height: 40 }, card, wide)).toEqual({
    left: 226,
    top: 100,
  })
  expect(placeCard({ left: 1100, top: 10, width: 150, height: 40 }, card, wide)).toEqual({
    left: 684,
    top: 12,
  })
  const phone = { width: 390, height: 700 }
  const small = { width: 366, height: 260 }
  expect(placeCard({ left: 8, top: 8, width: 40, height: 40 }, small, phone)).toEqual({
    left: 12,
    top: 64,
  })
  // Too tall to fit above or below: take the end that covers less of it.
  const tall = placeCard({ left: 0, top: 200, width: 390, height: 300 }, small, phone)
  expect(tall.top).toBeGreaterThanOrEqual(12)
  expect(tall.top + small.height).toBeLessThanOrEqual(700)
  expect(placeCard(null, card, wide)).toEqual({ left: 440, top: 300 })
})
