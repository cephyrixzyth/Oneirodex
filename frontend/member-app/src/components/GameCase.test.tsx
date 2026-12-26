import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { GameCase } from './GameCase'
import { caseFormat } from '../utils/caseFormat'

const game = {
  uuid: 'g1',
  name: 'Star Harbor',
  cover_url: '/static/library/images/star.jpg',
  library_platform: 'SNES',
  extras: [{ type: 'manual', download_url: '/api/downloads/manual' }],
}
const body = () => document.querySelector<HTMLElement>('.od-case__body')!

test('the arrow keys turn the box and Enter opens it on the manual', async () => {
  const user = userEvent.setup()
  render(<GameCase game={game} />)
  const box = screen.getByRole('button', { name: /Star Harbor box/ })
  box.focus()
  const before = body().style.transform
  await user.keyboard('{ArrowRight}')
  expect(body().style.transform).not.toBe(before)

  expect(screen.queryByRole('link', { name: 'Get the manual' })).not.toBeInTheDocument()
  await user.keyboard('{Enter}')
  expect(box).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('link', { name: 'Get the manual' })).toHaveAttribute(
    'href',
    '/api/downloads/manual',
  )
})

test('dragging turns the box without opening it, a click opens it', async () => {
  const user = userEvent.setup()
  render(<GameCase game={game} />)
  const box = screen.getByRole('button', { name: /Star Harbor box/ })
  await user.pointer([
    { keys: '[MouseLeft>]', target: box, coords: { clientX: 10, clientY: 10 } },
    { target: box, coords: { clientX: 110, clientY: 10 } },
    { keys: '[/MouseLeft]', target: box, coords: { clientX: 110, clientY: 10 } },
  ])
  expect(body().style.transform).toContain('rotateY(84deg)')
  expect(box).toHaveAttribute('aria-pressed', 'false')

  await user.click(box)
  expect(box).toHaveAttribute('aria-pressed', 'true')
})

test('each system opens on what its games came on', () => {
  expect(caseFormat('N64')).toBe('cart')
  expect(caseFormat('AMIGA')).toBe('floppy')
  expect(caseFormat('PS2')).toBe('disc')
  expect(caseFormat(null)).toBe('disc')
})
