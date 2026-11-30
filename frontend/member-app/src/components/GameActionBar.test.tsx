import { onTestFinished, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { GameActionBar } from './GameActionBar'
import * as clientCommands from '../api/clientCommands'
import { getJson, postJson } from '../api/client'
import * as downloadsApi from '../api/downloads'
import { showToast } from '../utils/toast'

vi.mock('../api/clientCommands', async (importOriginal) => ({
  ...(await importOriginal<typeof clientCommands>()),
  queueClientCommand: vi.fn(),
  fetchCompanionQueue: vi.fn(),
}))

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

vi.mock('../api/downloads', () => ({
  initiateGameDownload: vi.fn(),
}))

vi.mock('../utils/toast', () => ({
  showToast: vi.fn(),
}))

vi.mock('../api/assists', () => ({
  fetchGameAssists: vi.fn().mockResolvedValue({ enabled: false, pack: null }),
}))

vi.mock('../api/remotePlay', () => ({
  fetchRemotePlayStatus: vi.fn().mockResolvedValue({ enabled: false, configured: false }),
}))

beforeEach(() => {
  vi.mocked(clientCommands.queueClientCommand).mockReset()
  vi.mocked(clientCommands.fetchCompanionQueue).mockReset()
  vi.mocked(getJson).mockReset()
  vi.mocked(postJson).mockReset()
  vi.mocked(downloadsApi.initiateGameDownload).mockReset()
  vi.mocked(showToast).mockReset()
})

test('Download queues via API and an offline companion requires an explicit choice', async () => {
  const user = userEvent.setup()
  vi.mocked(downloadsApi.initiateGameDownload).mockResolvedValue({
    download_id: 1,
    status: 'available',
  })
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  const { queueClientCommand } =
    await vi.importActual<typeof clientCommands>('../api/clientCommands')
  vi.mocked(clientCommands.queueClientCommand).mockImplementation(queueClientCommand)
  vi.mocked(getJson).mockResolvedValue({
    devices: [{ device_id: 'offline-fixture', device_name: 'Fixture companion', online: false }],
  })
  vi.mocked(postJson).mockResolvedValue({})
  const dialogPrototype = HTMLDialogElement.prototype
  if (!dialogPrototype.showModal) {
    Object.defineProperty(dialogPrototype, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    })
    onTestFinished(() => {
      Reflect.deleteProperty(dialogPrototype, 'showModal')
    })
  }

  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      lifecycleState="not_downloaded"
      assistPack={null}
    />,
  )
  expect(screen.getByRole('button', { name: /^Download$/i })).toBeInTheDocument()
  expect(screen.getByText(/companion offline/i)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Download$/i }))
  await waitFor(() => {
    expect(downloadsApi.initiateGameDownload).toHaveBeenCalledWith('abc')
  })
  expect(assign).toHaveBeenCalledWith('/downloads')
  await user.click(screen.getByRole('button', { name: 'Queue companion download' }))
  const dialog = (await screen.findByText('Choose a companion')).closest('dialog')!
  expect(dialog).toHaveTextContent('Fixture companion')
  expect(dialog).toHaveTextContent('Offline')
  expect(postJson).not.toHaveBeenCalled()
  dialog.returnValue = 'continue'
  fireEvent(dialog, new Event('close'))
  await waitFor(() => {
    expect(postJson).toHaveBeenCalledWith(
      '/api/client/commands',
      {
        game_uuid: 'abc',
        action: 'download',
        target_device_id: 'offline-fixture',
      },
      { label: 'client/commands' },
    )
  })
  vi.unstubAllGlobals()
})

test('Download toasts Backend hint on 410 path_missing', async () => {
  const user = userEvent.setup()
  const err = new Error('Version file is missing on disk')
  ;(err as any).status = 410
  ;(err as any).code = 'path_missing'
  ;(err as any).hint = 'This install path is gone. Use Remove missing versions.'
  ;(err as any).data = { code: 'path_missing', hint: (err as any).hint }
  vi.mocked(downloadsApi.initiateGameDownload).mockRejectedValue(err)

  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      lifecycleState="not_downloaded"
      assistPack={null}
    />,
  )
  await user.click(screen.getByRole('button', { name: /^Download$/i }))
  await waitFor(() => {
    expect(showToast).toHaveBeenCalledWith(
      'This install path is gone. Use Remove missing versions.',
      'error',
    )
  })
})

test('Get with companion queues download when connected and not downloaded', async () => {
  const user = userEvent.setup()
  vi.mocked(clientCommands.queueClientCommand).mockResolvedValue({ ok: true })
  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      clientConnected
      lifecycleState="not_downloaded"
      assistPack={null}
    />,
  )
  await user.click(screen.getByRole('button', { name: /Get with companion/i }))
  await waitFor(() => {
    expect(clientCommands.queueClientCommand).toHaveBeenCalledWith('abc', 'download')
  })
})

test('Install enabled when companion client connected and downloaded', () => {
  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      clientConnected
      lifecycleState="downloaded"
      assistPack={null}
    />,
  )
  expect(screen.getByRole('button', { name: /^Install$/i })).toBeInTheDocument()
})

test('Install click queues companion command', async () => {
  const user = userEvent.setup()
  vi.mocked(clientCommands.queueClientCommand).mockResolvedValue({ ok: true })

  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      clientConnected
      lifecycleState="downloaded"
      assistPack={null}
    />,
  )

  await user.click(screen.getByRole('button', { name: /^Install$/i }))

  await waitFor(() => {
    expect(clientCommands.queueClientCommand).toHaveBeenCalledWith('abc', 'install')
  })
  expect(await screen.findByRole('status')).toHaveTextContent('Install queued for companion')
})

test('Assists button shows when pack has toggles', () => {
  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      assistPack={{
        title: 'Demo Assists',
        policy: 'single_player_offline_only',
        toggles: [{ id: 'god', label: 'God mode' }],
      }}
      remotePlay={null}
    />,
  )
  expect(screen.getByRole('button', { name: /^Assists$/i })).toBeInTheDocument()
})

test('Play via Moonlight copies host hint when remote play configured', async () => {
  const user = userEvent.setup()
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      assistPack={null}
      remotePlay={{
        enabled: true,
        configured: true,
        moonlight_host: '192.168.1.50',
        moonlight_port: 47989,
        copy_hint: 'GPU PC — 192.168.1.50:47989 — App: Steam',
      }}
    />,
  )

  await user.click(screen.getByRole('button', { name: /Play via Moonlight/i }))
  expect(writeText).toHaveBeenCalledWith('GPU PC — 192.168.1.50:47989 — App: Steam')
  expect(await screen.findByRole('status')).toHaveTextContent(/Copied Moonlight host/i)
  vi.unstubAllGlobals()
})

test('a thin seat explains instead of offering lifecycle buttons it cannot finish', () => {
  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      lifecycleState="downloaded"
      clientConnected
      assistPack={null}
      remotePlay={null}
      thinSeat
    />,
  )

  for (const label of [/Download/i, /Install/i, /^Update$/i, /Uninstall/i]) {
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument()
  }
  expect(screen.getByRole('status')).toHaveTextContent(/desktop companion/i)
})

test('a thin seat keeps Moonlight — streaming is not a local install', () => {
  render(
    <GameActionBar
      gameUuid="abc"
      gameName="Demo"
      assistPack={null}
      remotePlay={{
        enabled: true,
        configured: true,
        moonlight_host: '192.168.1.50',
        moonlight_port: 47989,
        copy_hint: 'GPU PC — 192.168.1.50:47989 — App: Steam',
      }}
      thinSeat
    />,
  )

  expect(screen.getByRole('button', { name: /Play via Moonlight/i })).toBeInTheDocument()
})

test('Companion queue is a segment button that opens the queue as its own row', async () => {
  const user = userEvent.setup()
  vi.mocked(clientCommands.fetchCompanionQueue).mockResolvedValue([
    { action: 'install', status: 'pending', target_device_id: 'device-abcdef12' },
  ] as any)
  const { container } = render(
    <GameActionBar gameUuid="abc" lifecycleState="downloaded" clientConnected thinSeat={false} />,
  )
  expect(container.querySelector('details')).toBeNull()
  const toggle = screen.getByRole('button', { name: /Companion queue/ })
  expect(toggle).toHaveClass('od-action-bar__btn')
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findByText(/install · pending · device abcdef12/)).toBeInTheDocument()
  await user.click(toggle)
  expect(container.querySelector('.od-action-bar__queue')).toBeNull()
})

test('an open Companion queue refreshes after a remote acknowledgement', async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(clientCommands.fetchCompanionQueue)
      .mockResolvedValueOnce([{ id: 'one', action: 'install', status: 'in_flight' }])
      .mockResolvedValue([])
    render(<GameActionBar gameUuid="abc" clientConnected thinSeat={false} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Companion queue/ }))
    })
    expect(screen.getByText(/install · in flight/)).toBeInTheDocument()
    await act(async () => vi.advanceTimersByTimeAsync(10_000))
    expect(screen.getByText('No outstanding commands for this game.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Companion queue/ }))
    await act(async () => vi.advanceTimersByTimeAsync(10_000))
    expect(clientCommands.fetchCompanionQueue).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

test('an open Companion queue shows a newly submitted install command', async () => {
  const user = userEvent.setup()
  const { queueClientCommand } =
    await vi.importActual<typeof clientCommands>('../api/clientCommands')
  vi.mocked(clientCommands.fetchCompanionQueue)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: 'install-1', action: 'install', status: 'pending' }])
  vi.mocked(getJson).mockResolvedValue({
    devices: [{ device_id: 'fixture-companion', online: true }],
  })
  vi.mocked(postJson).mockResolvedValue({ ok: true })
  vi.mocked(clientCommands.queueClientCommand).mockImplementation(queueClientCommand)
  render(
    <GameActionBar
      gameUuid="abc"
      lifecycleState="downloaded"
      clientConnected
      thinSeat={false}
      assistPack={null}
    />,
  )

  await user.click(screen.getByRole('button', { name: /Companion queue/ }))
  expect(await screen.findByText('No outstanding commands for this game.')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Install$/i }))

  expect(await screen.findByText('Install queued for companion')).toBeInTheDocument()
  expect(await screen.findByText('install · pending')).toBeInTheDocument()
})

test('an update queued outside the action bar supersedes an earlier queue read', async () => {
  const user = userEvent.setup()
  const { queueClientCommand } =
    await vi.importActual<typeof clientCommands>('../api/clientCommands')
  let resolveInitialRead: (rows: []) => void = () => {}
  const initialRead = new Promise<[]>((resolve) => {
    resolveInitialRead = resolve
  })
  vi.mocked(clientCommands.fetchCompanionQueue)
    .mockReturnValueOnce(initialRead)
    .mockResolvedValueOnce([{ id: 'update-1', action: 'update', status: 'pending' }])
  vi.mocked(postJson).mockResolvedValue({ ok: true })
  render(
    <GameActionBar gameUuid="abc" lifecycleState="downloaded" clientConnected thinSeat={false} />,
  )

  await user.click(screen.getByRole('button', { name: /Companion queue/ }))
  expect(screen.getByText('Loading companion queue…')).toBeInTheDocument()

  await act(async () => {
    await queueClientCommand('abc', 'update', { kind: 'extra', targetDeviceId: 'companion-1' })
  })
  expect(await screen.findByText('update · pending')).toBeInTheDocument()

  await act(async () => resolveInitialRead([]))
  expect(screen.getByText('update · pending')).toBeInTheDocument()
})
