import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { getJson, postJson } from '../api/adminApi'
import { MatchReview } from './MatchReview'
import { PlaceUpdateDialog } from './PlaceUpdateDialog'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))

test('searches the catalog and submits the selected result', async () => {
  vi.mocked(getJson).mockResolvedValue({ items: [{ uuid: 'game-1', name: 'Example Game' }] })
  vi.mocked(postJson).mockResolvedValue({})
  const onChange = vi.fn()
  render(<MatchReview row={{ id: 'scan-1', library_name: 'PC' }} onChange={onChange} />)
  fireEvent.change(screen.getByRole('searchbox', { name: 'Find a title in PC' }), {
    target: { value: 'Example Game' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Search catalog' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Example Game' }))
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Correct edition' } })
  fireEvent.click(screen.getByRole('button', { name: 'Accept match' }))
  await waitFor(() => expect(onChange).toHaveBeenCalledOnce())
  expect(getJson).toHaveBeenCalledWith(
    '/api/unmatched/scan-1/candidates?q=Example%20Game',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(postJson).toHaveBeenCalledWith('/api/unmatched/scan-1/review', {
    action: 'accept',
    candidate: 'game-1',
    note: 'Correct edition',
    revision: 0,
  })
})

test('finds the matching installed title and confirms its UUID for update placement', async () => {
  vi.mocked(getJson).mockResolvedValue({ items: [{ uuid: 'game-1', name: 'Example Game' }] })
  const onPlace = vi.fn().mockResolvedValue(true)
  const onClose = vi.fn()
  render(
    <PlaceUpdateDialog
      row={{ id: 'scan-2', library_name: 'PC', suggested_search_name: 'Example Game' }}
      busy={false}
      onPlace={onPlace}
      onClose={onClose}
    />,
  )
  const link = await screen.findByRole('link', { name: 'Open Example Game in a new tab' })
  expect(link).toHaveAttribute('href', '/game_details/game-1')
  expect(link).toHaveAttribute('target', '_blank')
  fireEvent.click(screen.getByRole('button', { name: 'Move update' }))
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
  expect(onPlace).toHaveBeenCalledWith('Example Game', 'game-1')
})
