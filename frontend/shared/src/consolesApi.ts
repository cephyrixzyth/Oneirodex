import { apiFetch } from './apiFetch.js'
import { csrfHeaders } from './csrf.js'
import { errorFromResponse } from './envelopeError.js'

/** One download list a console can read. */
export interface ConsoleList {
  key: string
  label: string
  file_name: string
}

export async function getConsoleLists(signal?: AbortSignal): Promise<ConsoleList[]> {
  const response = await apiFetch('/api/me/consoles', { credentials: 'same-origin', signal })
  if (!response.ok) throw await errorFromResponse(response, 'Console lists')
  return ((await response.json()) as { lists: ConsoleList[] }).lists
}

/** Make an address for one console. The server never shows it again. */
export async function createConsoleAddress(name: string): Promise<string> {
  const response = await apiFetch('/api/me/consoles', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name }),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Console address')
  return ((await response.json()) as { path: string }).path
}
