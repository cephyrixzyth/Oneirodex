import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { LoadingTrivia } from './LoadingTrivia'
import { LOADING_TRIVIA } from './lines/index'

test('ships well over a thousand distinct, short loading lines', () => {
  expect(LOADING_TRIVIA.length).toBeGreaterThan(1000)
  expect(new Set(LOADING_TRIVIA).size).toBe(LOADING_TRIVIA.length)
  for (const line of LOADING_TRIVIA) {
    expect(line.length, line).toBeLessThanOrEqual(170)
    expect(line, line).toMatch(/^\S/)
  }
})

test('shows one line under a loader without announcing it', async () => {
  render(<LoadingTrivia rotateMs={0} />)
  const label = await screen.findByText('Did you know?')
  const box = label.closest('.od-loading-trivia')
  expect(box).toHaveAttribute('aria-live', 'off')
  expect(LOADING_TRIVIA).toContain(box?.querySelector('.od-loading-trivia__line')?.textContent)
})
