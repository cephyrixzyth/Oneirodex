import { apiFetch } from './apiFetch.js'
import { csrfHeaders } from './csrf.js'
import { errorFromResponse } from './envelopeError.js'

export type WalkthroughId = 'member' | 'admin'

const URL = '/api/me/walkthroughs'

/** Whether this account has already finished or skipped the walkthrough. */
export async function walkthroughIsDone(id: WalkthroughId, signal?: AbortSignal): Promise<boolean> {
  const response = await apiFetch(URL, { credentials: 'same-origin', signal })
  if (!response.ok) throw await errorFromResponse(response, 'walkthrough load failed')
  const payload = (await response.json()) as { done?: Record<string, boolean> }
  // Only an explicit "not done" offers the tour; anything else stays quiet.
  return payload.done?.[id] !== false
}

export async function saveWalkthroughDone(id: WalkthroughId): Promise<void> {
  const response = await apiFetch(URL, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ done: id }),
  })
  if (!response.ok) throw await errorFromResponse(response, 'walkthrough save failed')
}
