import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CalendarSubscribe } from './CalendarSubscribe'

const createFeed = vi.hoisted(() => vi.fn())
vi.mock('../api/feeds', () => ({ createFeed }))

test('shows the calendar address once it is made', async () => {
  createFeed.mockResolvedValue({ ics_url: 'https://games.example/api/feeds/t.ics' })
  render(<CalendarSubscribe />)
  await userEvent.click(screen.getByRole('button', { name: 'Subscribe from my calendar app' }))
  expect(createFeed).toHaveBeenCalledWith('releases')
  expect(await screen.findByText('https://games.example/api/feeds/t.ics')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open in calendar app' })).toHaveAttribute(
    'href',
    'webcal://games.example/api/feeds/t.ics',
  )
})
