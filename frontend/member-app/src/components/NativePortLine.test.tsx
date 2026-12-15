import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { NativePortLine } from './NativePortLine'
import type { NativePort } from '../pages/gameDetails/detailsTypes'

const port = (rom_status: NativePort['rom_status']): NativePort => ({
  slug: 'zelda64recomp',
  name: 'Zelda 64: Recompiled',
  project_url: 'https://github.com/Mr-Wiseguy/Zelda64Recomp',
  license: 'GPL-3.0',
  requires: 'USA ROM',
  os: ['windows', 'linux'],
  rom_status,
})

const renderLine = (ports: NativePort[] | null) =>
  render(
    <MemoryRouter>
      <NativePortLine ports={ports} />
    </MemoryRouter>,
  )

test('names the project, links its page and says the dump is accepted', () => {
  renderLine([port('verified')])
  const project = screen.getByRole('link', { name: 'Zelda 64: Recompiled' })
  expect(project).toHaveAttribute('href', 'https://github.com/Mr-Wiseguy/Zelda64Recomp')
  expect(project).toHaveAttribute('rel', 'noreferrer noopener')
  expect(screen.getByText(/Your ROM is the one it accepts/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'More native ports' })).toHaveAttribute(
    'href',
    '/library?play_mode=port',
  )
})

test('says which dump is needed when the ROM differs or is unknown', () => {
  const { container, rerender } = renderLine([port('mismatch')])
  expect(container.querySelector('[data-rom-status="mismatch"]')).toBeTruthy()
  expect(screen.getByText(/different dump; it needs the USA ROM/)).toBeInTheDocument()
  rerender(
    <MemoryRouter>
      <NativePortLine ports={[port('unverified')]} />
    </MemoryRouter>,
  )
  expect(screen.getByText(/Needs the USA ROM/)).toBeInTheDocument()
})

test('renders nothing without ports', () => {
  const { container } = renderLine(null)
  expect(container).toBeEmptyDOMElement()
})

test('points at the companion when the server keeps a build of the port', () => {
  renderLine([
    {
      ...port('verified'),
      packages: [
        { os: 'windows', filename: 'Z-Windows.zip', size: 1 },
        { os: 'linux', filename: 'Z-Linux.zip', size: 1 },
      ],
    },
  ])
  expect(
    screen.getByText(/Your server has it for Windows, Linux: use Get native port/),
  ).toBeInTheDocument()
})
