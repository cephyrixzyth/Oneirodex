import { render, screen } from '@testing-library/react'
import { InstalledOnLine, installedOnLabel } from './InstalledOnLine'

test('names each PC that reports the game installed', () => {
  expect(installedOnLabel(null)).toBeNull()
  expect(installedOnLabel([{ device_id: 'abc', device_name: 'Den PC' }])).toBe('Den PC')
  expect(
    installedOnLabel([
      { device_id: 'a', device_name: 'Den PC' },
      { device_id: 'device-0123456789', device_name: null },
      { device_id: 'c', device_name: 'Laptop' },
    ]),
  ).toBe('Den PC, Device 23456789 and Laptop')
})

test('renders nothing when no device has it installed', () => {
  const { container } = render(<InstalledOnLine devices={[]} />)
  expect(container).toBeEmptyDOMElement()
  render(<InstalledOnLine devices={[{ device_id: 'x', device_name: 'Living room' }]} />)
  expect(screen.getByText('Living room')).toBeInTheDocument()
})
