import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../../api/household'
import { ShellHarness } from '../../testShell'
import { DeviceAlerts } from './DeviceAlerts'

vi.mock('../../api/household')

const subscription = {
  endpoint: 'https://push.example/abc',
  toJSON: () => ({ endpoint: 'https://push.example/abc', keys: { p256dh: 'p', auth: 'a' } }),
  unsubscribe: vi.fn(async () => true),
}
const pushManager = {
  getSubscription: vi.fn(async () => null as typeof subscription | null),
  subscribe: vi.fn(async () => subscription),
}
const requestPermission = vi.fn(async () => 'granted')

const show = () =>
  render(
    <ShellHarness shell={{}}>
      <DeviceAlerts />
    </ShellHarness>,
  )

beforeEach(() => {
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { requestPermission })
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager }) },
  })
  vi.mocked(api.fetchPush).mockResolvedValue({ public_key: 'AQID', devices: [] })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

test('turns alerts on with the server key', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
  expect(pushManager.subscribe).toHaveBeenCalledWith({
    userVisibleOnly: true,
    applicationServerKey: new Uint8Array([1, 2, 3]),
  })
  expect(api.addPushDevice).toHaveBeenCalledWith(subscription.toJSON(), expect.any(String))
})

test('says so when the browser blocks alerts', async () => {
  requestPermission.mockResolvedValueOnce('denied')
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
  expect(await screen.findByText(/set to block alerts/)).toBeInTheDocument()
  expect(api.addPushDevice).not.toHaveBeenCalled()
})

test('explains that a plain http address cannot show alerts', async () => {
  vi.stubGlobal('isSecureContext', false)
  show()
  expect(await screen.findByText(/need a secure address/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
})
