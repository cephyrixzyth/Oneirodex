import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { jsonResponse } from '../testJsonResponse'
import { SpineShelves } from './SpineShelves'

const games = ['Alpha', 'Beta', 'Gamma', 'Delta'].map((name) => ({ uuid: name, name }))

afterEach(() => vi.unstubAllGlobals())

function show(width: number) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => jsonResponse({ uuid: 'Beta', name: 'Beta', summary: 'A quiet harbour.' })),
  )
  render(
    <MemoryRouter>
      <SpineShelves games={games} listRef={null} tileMin={180} width={width} />
    </MemoryRouter>,
  )
}

test('a spine pulls its case out, and it goes back', async () => {
  const user = userEvent.setup()
  show(900)
  const spine = screen.getByRole('button', { name: 'Beta' })
  await user.click(spine)
  expect(spine).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findAllByText('A quiet harbour.')).not.toHaveLength(0)
  expect(screen.getByRole('link', { name: 'Open game page' })).toHaveAttribute(
    'href',
    '/game_details/Beta',
  )
  await user.click(screen.getByRole('button', { name: 'Put back' }))
  expect(spine).toHaveAttribute('aria-expanded', 'false')
})

test('arrow keys walk along and between shelves', async () => {
  const user = userEvent.setup()
  // Room for two spines, so four games fill two shelves.
  show(100)
  expect(screen.getAllByRole('list')).toHaveLength(2)
  screen.getByRole('button', { name: 'Alpha' }).focus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('button', { name: 'Beta' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('button', { name: 'Delta' })).toHaveFocus()
})
