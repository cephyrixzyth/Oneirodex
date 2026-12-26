import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import { GameCarousel } from './GameCarousel'

const page = (names: string[]) => names.map((name) => ({ uuid: name, name }))

test('steps through the games, runs into the next page and leaves on Escape', async () => {
  const user = userEvent.setup()
  const onLeave = vi.fn()
  const onNextPage = vi.fn()
  const view = (names: string[]) => (
    <MemoryRouter>
      <GameCarousel games={page(names)} onLeave={onLeave} onNextPage={onNextPage} />
    </MemoryRouter>
  )
  const { rerender } = render(view(['Alpha', 'Beta']))
  expect(screen.getByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('heading', { name: 'Beta' })).toBeInTheDocument()
  expect(onNextPage).not.toHaveBeenCalled()
  await user.keyboard('{ArrowRight}')
  expect(onNextPage).toHaveBeenCalledTimes(1)

  rerender(view(['Gamma', 'Delta']))
  expect(screen.getByRole('heading', { name: 'Gamma' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(onLeave).toHaveBeenCalled()
})
