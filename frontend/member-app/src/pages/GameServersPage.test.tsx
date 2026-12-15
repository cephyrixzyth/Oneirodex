import { vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { GameServersPage } from './GameServersPage'
import * as api from '../api/gameServers'
import { ShellHarness } from '../testShell'

vi.mock('../api/gameServers', () => ({
  listGameServers: vi.fn(),
  fetchGameServerAcl: vi.fn(),
  fetchGameServerStatus: vi.fn(),
  fetchGameServerPower: vi.fn(),
  powerGameServer: vi.fn(),
  createGameServer: vi.fn(),
  updateGameServer: vi.fn(),
  deleteGameServer: vi.fn(),
}))

const SERVER = {
  uuid: 's1',
  display_name: 'Valheim',
  connect_string: 'nas.local:2456',
  game_uuid: 'g1',
  invite_note: 'Password is on the fridge',
  container_id: 'valheim',
}

beforeEach(() => {
  vi.mocked(api.listGameServers).mockResolvedValue([SERVER])
  vi.mocked(api.fetchGameServerStatus).mockResolvedValue({ reachable: true, method: 'tcp' })
  vi.mocked(api.fetchGameServerPower).mockResolvedValue({
    available: true,
    container: 'valheim',
    state: 'exited',
    running: false,
  })
  vi.mocked(api.powerGameServer).mockResolvedValue({
    available: true,
    container: 'valheim',
    state: 'running',
    running: true,
  })
})

function renderPage() {
  return render(
    <MemoryRouter>
      <ShellHarness>
        <GameServersPage />
      </ShellHarness>
    </MemoryRouter>,
  )
}

test('members see status and how to join, without admin controls', async () => {
  vi.mocked(api.fetchGameServerAcl).mockResolvedValue({ can_manage: false })
  renderPage()
  expect(await screen.findByText('Valheim')).toBeInTheDocument()
  expect(screen.getByText('nas.local:2456')).toBeInTheDocument()
  expect(screen.getByText('Password is on the fridge')).toBeInTheDocument()
  expect(await screen.findByText('Online')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Start' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add server' })).not.toBeInTheDocument()
  expect(api.fetchGameServerPower).not.toHaveBeenCalled()
})

test('admins can start a stopped container', async () => {
  vi.mocked(api.fetchGameServerAcl).mockResolvedValue({ can_manage: true })
  renderPage()
  const start = await screen.findByRole('button', { name: 'Start' })
  await waitFor(() => expect(start).toBeEnabled())
  expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
  await userEvent.click(start)
  expect(api.powerGameServer).toHaveBeenCalledWith('s1', 'start')
  expect(await screen.findByText(/Container valheim: running/)).toBeInTheDocument()
})

test('admins can add a server', async () => {
  vi.mocked(api.fetchGameServerAcl).mockResolvedValue({ can_manage: true })
  vi.mocked(api.listGameServers).mockResolvedValue([])
  vi.mocked(api.createGameServer).mockResolvedValue({ ...SERVER, uuid: 's2' })
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: 'Add server' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Minecraft')
  await userEvent.type(screen.getByLabelText('Address'), 'mc.local:25565')
  await userEvent.click(screen.getByRole('button', { name: 'Add server' }))
  expect(api.createGameServer).toHaveBeenCalledWith(
    expect.objectContaining({
      display_name: 'Minecraft',
      connect_string: 'mc.local:25565',
      game_uuid: null,
    }),
  )
})
