import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { OpenPathModal } from './OpenPathModal'

afterEach(() => vi.unstubAllGlobals())

test('browses only the registered game through the web app', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [{ name: 'Extras', isDir: true }] })),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [{ name: 'manual.pdf', isDir: false }] })),
    )
  vi.stubGlobal('fetch', request)
  const user = userEvent.setup()
  render(<OpenPathModal open path="/games/demo" gameUuid="game-1" onClose={() => {}} />)
  await user.click(screen.getByRole('button', { name: 'Open in file explorer' }))
  expect(screen.getByRole('region', { name: 'Game files' })).toHaveFocus()
  await user.click(await screen.findByRole('button', { name: 'Extras' }))
  expect(screen.getByRole('region', { name: 'Extras' })).toHaveFocus()
  expect(await screen.findByText('manual.pdf')).toBeInTheDocument()
  expect(request).toHaveBeenLastCalledWith(
    '/api/games/game-1/folder?path=Extras',
    expect.anything(),
  )
})

test('a path without a game identity can be copied', () => {
  render(<OpenPathModal open path="/games/demo" onClose={() => {}} />)
  expect(screen.getByRole('button', { name: 'Copy path' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Open in file explorer' })).toBeNull()
})
