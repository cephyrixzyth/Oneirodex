import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PlayDiagnostics } from './PlayDiagnostics'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('lists why each play route is or is not ready', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (String(url).includes('/play_routes'))
      return json({
        ok: true,
        routes: [
          { device: 'download', available: true, reason: 'ready', next_action: 'Ready.' },
          {
            device: 'companion',
            available: true,
            reason: 'ready',
            next_action: 'Ready.',
            device_names: ['Den PC'],
          },
          {
            device: 'remote',
            available: false,
            reason: 'remote_not_configured',
            next_action: 'Ask an administrator to set up the remote-play host.',
          },
        ],
      })
    return json({ devices: [], commands: [] })
  })
  render(
    <PlayDiagnostics
      gameId="g1"
      browser={{
        device: 'browser',
        available: true,
        reason: 'ready',
        next_action: 'Open the game.',
      }}
    />,
  )
  await userEvent.click(screen.getByText('Play setup and diagnostics'))
  expect(await screen.findByText('Ready on Den PC')).toBeInTheDocument()
  expect(screen.getByText('Download to this device')).toBeInTheDocument()
  expect(
    screen.getByText('Ask an administrator to set up the remote-play host.'),
  ).toBeInTheDocument()
  expect((screen.getByLabelText('Diagnostic preview') as HTMLTextAreaElement).value).toContain(
    'Remote play: remote_not_configured',
  )
})
