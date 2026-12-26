import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

import { SaveSyncPanel } from './SaveSyncPanel'

const api = vi.hoisted(() => ({
  createDevicePassword: vi.fn(),
  getMemoryCards: vi.fn(),
  getRetroarchStatus: vi.fn(),
  cardSaveHref: () => '/api/me/memory-cards/5/0',
}))
vi.mock('../retroarchApi.js', () => api)

const STATUS = {
  enabled: true,
  path: '/api/retroarch/',
  username: 'mira',
  files: 3,
  games: 1,
  bytes: 100,
  last_sync: null,
  waiting: [{ game_uuid: 'g1', game_name: 'Chrono Trigger', path: 'saves/ct.srm' }],
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getRetroarchStatus.mockResolvedValue(STATUS)
  api.getMemoryCards.mockResolvedValue([])
})

test('makes a device password and shows it once with the values to enter', async () => {
  api.createDevicePassword.mockResolvedValue({ username: 'mira', password: 'abcd-efgh' })
  render(<SaveSyncPanel />)
  fireEvent.change(await screen.findByLabelText('Device name'), { target: { value: 'Deck' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create device password' }))
  expect(await screen.findByText('abcd-efgh')).toBeInTheDocument()
  expect(screen.getByText(`${window.location.origin}/api/retroarch/`)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByText('abcd-efgh')).toBeNull()
})

test('links to games waiting for a choice and offers single saves from a card', async () => {
  api.getMemoryCards.mockResolvedValue([
    {
      id: 5,
      path: 'saves/shared.mcr',
      device: 'Deck',
      system: 'ps1',
      updated_at: null,
      saves: [
        {
          index: 0,
          name: 'BASLUS',
          title: 'SNAKE',
          code: 'SLUS-00594',
          size_bytes: 8192,
          modified: null,
          game: null,
        },
      ],
    },
  ])
  render(<SaveSyncPanel />)
  expect(await screen.findByRole('link', { name: 'Open game' })).toHaveAttribute(
    'href',
    '/game_details/g1',
  )
  expect(screen.getByRole('link', { name: 'Download SNAKE' })).toHaveAttribute(
    'href',
    '/api/me/memory-cards/5/0',
  )
})

test('says so when save sync is off', async () => {
  api.getRetroarchStatus.mockResolvedValue({ ...STATUS, enabled: false })
  render(<SaveSyncPanel />)
  expect(await screen.findByText('Save sync is off on this server.')).toBeInTheDocument()
})
