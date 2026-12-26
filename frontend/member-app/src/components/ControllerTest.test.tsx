import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ControllerTest } from './ControllerTest'

afterEach(() => {
  Reflect.deleteProperty(navigator, 'getGamepads')
})

function plug(pads: unknown[]) {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: vi.fn(() => pads) })
}

test('lights the pressed button and reads the stick', async () => {
  const button = (value: number) => ({ pressed: value > 0, value })
  plug([
    { index: 0, id: 'Pad', mapping: 'standard', buttons: [button(1), button(0)], axes: [0.5, -1] },
  ])
  render(<ControllerTest />)
  expect(screen.queryByText('A / Cross')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Test controller' }))
  expect(await screen.findByText('A / Cross')).toHaveAttribute('data-pressed', 'true')
  expect(screen.getByText('B / Circle')).not.toHaveAttribute('data-pressed')
  expect(screen.getByText('Stick 1: 0.50, -1.00')).toBeInTheDocument()
})

test('says what to do when no controller answers', async () => {
  plug([null, null])
  render(<ControllerTest />)
  await userEvent.click(screen.getByRole('button', { name: 'Test controller' }))
  expect(screen.getByRole('status')).toHaveTextContent('Press any button')
})
