import { addPushDevice, fetchPush, removePushDevice } from '../../api/household'

/** Why this device cannot show alerts, or null when it can. */
export function alertsBlocked(): string | null {
  if (!window.isSecureContext)
    return 'Alerts need a secure address. Open this server through https to turn them on.'
  if (
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return /iPhone|iPad/.test(navigator.userAgent)
      ? 'On an iPhone or iPad, use Share, then Add to Home Screen, and turn alerts on in the app that appears there.'
      : 'This browser cannot show alerts.'
  }
  return null
}

function deviceName() {
  const agent = navigator.userAgent
  const system = /iPhone|iPad|Android|Windows|Mac OS|CrOS|Linux/.exec(agent)?.[0] ?? 'Device'
  const browser = /Edg|Firefox|Chrome|Safari/.exec(agent)?.[0] ?? 'browser'
  const names: Record<string, string> = { 'Mac OS': 'Mac', CrOS: 'Chromebook', Edg: 'Edge' }
  return `${names[system] ?? system}, ${names[browser] ?? browser}`
}

const registration = () => navigator.serviceWorker.getRegistration('/')

/** How the server names an address without sending the address back. */
async function hashOf(endpoint: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function keyBytes(key: string) {
  const text = atob(key.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(text, (letter) => letter.charCodeAt(0))
}

/** The member's devices, and which of them is this one. */
export async function loadAlerts({ signal }: { signal?: AbortSignal } = {}) {
  const [state, subscription] = await Promise.all([
    fetchPush({ signal }),
    alertsBlocked() ? null : registration().then((found) => found?.pushManager.getSubscription()),
  ])
  const hash = subscription ? await hashOf(subscription.endpoint) : null
  const here = state.devices.find((device) => device.endpoint_hash === hash) ?? null
  return { ...state, here }
}

export async function turnOn(publicKey: string) {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('The browser is set to block alerts from this site. Allow them there first.')
  }
  const worker = await registration()
  if (!worker) throw new Error('The app is still loading. Reload the page and try again.')
  // One made for an older server key would be refused, so start clean.
  await (await worker.pushManager.getSubscription())?.unsubscribe()
  const subscription = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  })
  await addPushDevice(subscription.toJSON(), deviceName())
}

export async function turnOff(id: number, here: boolean) {
  await removePushDevice(id)
  if (here) await (await (await registration())?.pushManager.getSubscription())?.unsubscribe()
}
