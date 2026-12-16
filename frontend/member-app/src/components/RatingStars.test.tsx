import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { RatingStars, ratingLabel } from './RatingStars'

const saveRating = vi.fn()
vi.mock('../api/ratings', () => ({
  saveRating: (...args: unknown[]) => saveRating(...args),
}))

afterEach(() => saveRating.mockReset())

test('labels ratings in half stars', () => {
  expect(ratingLabel(7)).toBe('3.5 out of 5 stars')
  expect(ratingLabel(null)).toBe('Not rated')
})

test('clicking a star saves the rating and clicking it again clears it', async () => {
  saveRating.mockResolvedValueOnce({ rating: 8, tier: 'A' })
  render(<RatingStars gameUuid="g1" value={null} />)
  fireEvent.click(screen.getByRole('button', { name: '4 stars' }))
  expect(saveRating).toHaveBeenCalledWith('g1', { rating: 8 })
  expect(await screen.findByText('4 out of 5 stars')).toBeTruthy()

  saveRating.mockResolvedValueOnce({ rating: null, tier: null })
  fireEvent.click(screen.getByRole('button', { name: '4 stars' }))
  expect(saveRating).toHaveBeenLastCalledWith('g1', { rating: null })
  expect(await screen.findByText('Rate it')).toBeTruthy()
})

test('arrow keys step half a star', async () => {
  saveRating.mockResolvedValue({ rating: 7, tier: 'B' })
  render(<RatingStars gameUuid="g1" value={6} />)
  fireEvent.keyDown(screen.getByRole('slider', { name: 'Your rating' }), { key: 'ArrowRight' })
  expect(saveRating).toHaveBeenCalledWith('g1', { rating: 7 })
  await waitFor(() =>
    expect(screen.getByRole('slider').getAttribute('aria-valuetext')).toBe('3.5 out of 5 stars'),
  )
})

test('a failed save puts the old rating back', async () => {
  saveRating.mockRejectedValue(new Error('offline'))
  render(<RatingStars gameUuid="g1" value={4} />)
  fireEvent.click(screen.getByRole('button', { name: '5 stars' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByText('2 out of 5 stars')).toBeTruthy()
})
