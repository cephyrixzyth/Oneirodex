import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PlayLogPanel } from './PlayLogPanel'

const logPlay = vi.hoisted(() => vi.fn())
vi.mock('../api/playtime', () => ({ logPlay }))

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  logPlay.mockReset().mockResolvedValue({})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const panel = (uuid = 'g1', name = 'Alpha') => <PlayLogPanel gameUuid={uuid} gameName={name} />

test('the timer survives a reload and logs from its real start', async () => {
  const start = Date.now()
  const { unmount } = render(panel())
  await userEvent.click(screen.getByRole('button', { name: 'Start play timer' }))
  unmount()
  vi.spyOn(Date, 'now').mockReturnValue(start + 45 * 60_000 + 5000)
  render(panel())
  expect(screen.getByRole('timer')).toHaveTextContent('45 min')
  await userEvent.click(screen.getByRole('button', { name: 'Stop and log' }))
  expect(logPlay).toHaveBeenCalledWith('g1', expect.objectContaining({ minutes: 45 }))
  expect(await screen.findByRole('button', { name: 'Start play timer' })).toBeInTheDocument()
})

test('a failed save keeps the timer', async () => {
  logPlay.mockRejectedValue(new Error('Server is away'))
  render(panel())
  await userEvent.click(screen.getByRole('button', { name: 'Start play timer' }))
  await userEvent.click(screen.getByRole('button', { name: 'Stop and log' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Server is away')
  expect(screen.getByRole('timer')).toBeInTheDocument()
})

test('a timer left on for days asks instead of guessing', async () => {
  const start = Date.now()
  render(panel())
  await userEvent.click(screen.getByRole('button', { name: 'Start play timer' }))
  vi.spyOn(Date, 'now').mockReturnValue(start + 3 * 86_400_000)
  await userEvent.click(screen.getByRole('button', { name: 'Stop and log' }))
  expect(screen.getByRole('alert')).toHaveTextContent('more than a day')
  expect(logPlay).not.toHaveBeenCalled()
})

test('another game points at the running timer', async () => {
  const first = render(panel())
  await userEvent.click(screen.getByRole('button', { name: 'Start play timer' }))
  first.unmount()
  render(panel('g2', 'Beta'))
  expect(screen.getByRole('link', { name: 'Alpha' })).toHaveAttribute(
    'href',
    '/game_details/g1#log-play',
  )
})

test('a past session needs a sensible length', async () => {
  render(panel())
  await userEvent.click(screen.getByRole('button', { name: 'Log a past session' }))
  const minutes = screen.getByLabelText('Minutes played')
  fireEvent.change(minutes, { target: { value: '2000' } })
  fireEvent.submit(minutes.closest('form')!)
  expect(screen.getByRole('alert')).toHaveTextContent('24 hours')
  fireEvent.change(minutes, { target: { value: '30' } })
  fireEvent.submit(minutes.closest('form')!)
  await waitFor(() =>
    expect(logPlay).toHaveBeenCalledWith('g1', {
      minutes: 30,
      startedAt: undefined,
      note: undefined,
    }),
  )
})
