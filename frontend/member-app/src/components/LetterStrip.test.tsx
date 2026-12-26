import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { LetterStrip } from './LetterStrip'

test('a letter opens its page and missing letters are off', async () => {
  const go = vi.fn()
  render(
    <LetterStrip
      letters={[
        { letter: '#', page: 1 },
        { letter: 'A', page: 1 },
        { letter: 'M', page: 4 },
      ]}
      page={4}
      onPageChange={go}
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Numbers and symbols' }))
  expect(go).toHaveBeenCalledWith(1)
  expect(screen.getByRole('button', { name: 'B' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'M' })).toHaveAttribute('aria-current', 'true')
})

test('it runs Z to A when the list does', () => {
  render(
    <LetterStrip
      letters={[
        { letter: 'Z', page: 1 },
        { letter: 'A', page: 3 },
      ]}
      page={1}
      onPageChange={() => {}}
    />,
  )
  expect(screen.getAllByRole('button')[0]).toHaveTextContent('Z')
})
