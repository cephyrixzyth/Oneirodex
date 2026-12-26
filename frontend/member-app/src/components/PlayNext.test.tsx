import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { PlayNext } from './PlayNext'
import { fetchPlayNext } from '../api/playtime'

vi.mock('../api/playtime', () => ({ fetchPlayNext: vi.fn() }))

test('offers games that fit the time, with the reason, and then others', async () => {
  const user = userEvent.setup()
  vi.mocked(fetchPlayNext).mockImplementation(async (time, { exclude = [] } = {}) =>
    exclude.length
      ? []
      : [{ uuid: `g-${time}`, name: `Game ${time}`, cover_url: null, reason: 'It fits.' }],
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PlayNext />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await user.click(screen.getByRole('button', { name: 'What should I play?' }))
  expect(await screen.findByRole('link', { name: /Game evening/ })).toHaveAttribute(
    'href',
    '/game_details/g-evening',
  )
  expect(screen.getByText('It fits.')).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: '15 minutes' }))
  expect(await screen.findByRole('link', { name: /Game short/ })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Show others' }))
  expect(await screen.findByText('That was everything that fits.')).toBeInTheDocument()
  expect(vi.mocked(fetchPlayNext).mock.lastCall?.[1]?.exclude).toEqual(['g-short'])

  await user.click(screen.getByRole('button', { name: 'Start again' }))
  await waitFor(() => expect(screen.getByRole('link', { name: /Game short/ })).toBeInTheDocument())
})
