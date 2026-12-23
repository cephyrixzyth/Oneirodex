import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ServerDiscovery, serverAddress } from './ServerDiscovery'

afterEach(() => {
  vi.restoreAllMocks()
})

test('serverAddress drops the scheme, path and letter case', () => {
  expect(serverAddress('udp://192.168.1.20:27015')).toBe('192.168.1.20:27015')
  expect(serverAddress(' steam://NAS.local:2456/join ')).toBe('nas.local:2456')
  expect(serverAddress('192.168.1.20:27015')).toBe('192.168.1.20:27015')
})

test('marks found servers that are already on the list', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(
      JSON.stringify({
        ok: true,
        subnet: '192.168.1.0/24',
        servers: [
          {
            host: '192.168.1.20',
            port: 27015,
            name: 'Valheim night',
            map: '',
            game: 'Valheim',
            players: 1,
            max_players: 10,
            password: false,
          },
          {
            host: '192.168.1.21',
            port: 27015,
            name: 'Rust box',
            map: '',
            game: 'Rust',
            players: 0,
            max_players: 50,
            password: false,
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  )
  const onAdd = vi.fn()
  render(
    <ServerDiscovery existing={[{ connect_string: 'udp://192.168.1.20:27015' }]} onAdd={onAdd} />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Find servers on the network' }))

  expect(await screen.findByText('Already added')).toBeInTheDocument()
  const addButtons = screen.getAllByRole('button', { name: 'Add' })
  expect(addButtons).toHaveLength(1)
  await userEvent.click(addButtons[0])
  expect(onAdd).toHaveBeenCalledWith({
    display_name: 'Rust box',
    connect_string: 'udp://192.168.1.21:27015',
  })
})
