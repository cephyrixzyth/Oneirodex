import { apiFetch } from './apiFetch.js'
import { csrfHeaders } from './csrf.js'
import { errorFromResponse } from './envelopeError.js'

export interface HandheldAppsStatus {
  /** False until the administrator turns it on. */
  enabled: boolean
  username: string
  address: string
}

export async function getHandheldApps(signal?: AbortSignal): Promise<HandheldAppsStatus> {
  const response = await apiFetch('/api/me/handheld-apps', { credentials: 'same-origin', signal })
  if (!response.ok) throw await errorFromResponse(response, 'Handheld apps')
  return response.json() as Promise<HandheldAppsStatus>
}

/** Make a password for one handheld. The server never shows it again. */
export async function createHandheldPassword(
  name: string,
): Promise<{ username: string; password: string }> {
  const response = await apiFetch('/api/me/handheld-apps', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name }),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Handheld password')
  return response.json() as Promise<{ username: string; password: string }>
}
