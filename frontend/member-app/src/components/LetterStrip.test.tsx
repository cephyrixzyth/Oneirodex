import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { LetterStrip } from './LetterStrip'

const row = (letter: string, page: number, index = 0) => ({ letter, page, index })

test('a letter goes to its first game and missing letters are off', async () => {
  const jump = vi.fn()
  render(<LetterStrip letters={[row('#', 1), row('A', 1, 3), row('M', 4, 9)]} onJump={jump} />)
  await userEvent.click(screen.getByRole('button', { name: 'Numbers and symbols' }))
  expect(jump).toHaveBeenLastCalledWith(row('#', 1))
  await userEvent.click(screen.getByRole('button', { name: 'M' }))
  expect(jump).toHaveBeenLastCalledWith(row('M', 4, 9))
  expect(screen.getByRole('button', { name: 'B' })).toBeDisabled()
})

test('it runs Z to A when the list does', () => {
  render(<LetterStrip letters={[row('Z', 1), row('A', 3)]} onJump={() => {}} />)
  expect(screen.getAllByRole('button')[0]).toHaveTextContent('Z')
})
