import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { NativePortsPage, parseHashes } from './NativePortsPage'
import { getJson, putJson } from '../api/adminApi'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), putJson: vi.fn() }))
vi.mock('@oneirodex/ui', async () => {
  const actual = await vi.importActual<typeof import('@oneirodex/ui')>('@oneirodex/ui')
  return { ...actual, confirmAction: vi.fn().mockResolvedValue(true) }
})
afterEach(() => vi.clearAllMocks())

const SEED = {
  slug: 'zelda64recomp',
  name: 'Zelda 64: Recompiled',
  platform: 'N64',
  titles: ["The Legend of Zelda: Majora's Mask"],
  project_url: 'https://github.com/Mr-Wiseguy/Zelda64Recomp',
  accepted_hashes: [{ algo: 'md5' as const, value: '2a0a8acb61538235bc1094d297fb6556' }],
  os: ['windows'],
}
const MINE = {
  slug: 'my-port',
  name: 'My Port',
  platform: 'N64',
  titles: ['Mystery Game'],
  game_uuids: [],
  project_url: 'https://example.org/port',
  accepted_hashes: [],
  os: ['linux'],
}

test('reads hash lines with or without the kind', () => {
  expect(parseHashes('md5 ABCDEF0123456789abcdef0123456789 USA\n0123abcd')).toEqual([
    { algo: 'md5', value: 'abcdef0123456789abcdef0123456789', region: 'USA' },
    { algo: 'crc32', value: '0123abcd' },
  ])
})

test('lists release ports read-only and adds a household port', async () => {
  vi.mocked(getJson).mockResolvedValue({ seed: [SEED], custom: [], platforms: ['N64', 'SNES'] })
  vi.mocked(putJson).mockResolvedValue({ custom: [MINE] })
  render(<NativePortsPage />)
  const seed = await screen.findByTestId('seed-ports')
  expect(within(seed).getByText('Zelda 64: Recompiled')).toBeInTheDocument()
  expect(within(seed).queryByRole('button')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Add a port' }))
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My Port' } })
  fireEvent.change(screen.getByLabelText('Project page (https)'), {
    target: { value: 'https://example.org/port' },
  })
  fireEvent.change(screen.getByLabelText('Game titles it recompiles, one per line'), {
    target: { value: 'Mystery Game\n' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add port' }))

  expect(await screen.findByTestId('custom-ports')).toHaveTextContent('My Port')
  expect(putJson).toHaveBeenCalledWith('/api/admin/native-ports', {
    custom: [
      expect.objectContaining({
        name: 'My Port',
        platform: 'N64',
        titles: ['Mystery Game'],
        project_url: 'https://example.org/port',
        accepted_hashes: [],
      }),
    ],
  })
})

test('a rejected save keeps the form open with the reason', async () => {
  vi.mocked(getJson).mockResolvedValue({ seed: [], custom: [MINE], platforms: ['N64'] })
  vi.mocked(putJson).mockRejectedValue(new Error('The project link must be an https:// address.'))
  render(<NativePortsPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit My Port' }))
  fireEvent.change(screen.getByLabelText('Project page (https)'), {
    target: { value: 'https://example.org/other' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save port' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('https:// address')
  expect(screen.getByLabelText('Name')).toHaveValue('My Port')
})

test('removing a port saves the list without it', async () => {
  vi.mocked(getJson).mockResolvedValue({ seed: [], custom: [MINE], platforms: ['N64'] })
  vi.mocked(putJson).mockResolvedValue({ custom: [] })
  render(<NativePortsPage />)
  fireEvent.click(await screen.findByRole('button', { name: 'Remove My Port' }))
  expect(await screen.findByText(/None yet/)).toBeInTheDocument()
  expect(putJson).toHaveBeenCalledWith('/api/admin/native-ports', { custom: [] })
})
