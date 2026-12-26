import { apiFetch } from './apiFetch.js'
import { csrfHeaders } from './csrf.js'
import { errorFromResponse } from './envelopeError.js'
import { makePasskey } from './passkeys.js'

export interface Passkey {
  id: number
  name: string
  /** The address it was made for; it works there only. */
  host: string
  created_at: string
  last_used_at: string | null
}

export interface SecurityState {
  two_factor: boolean
  recovery_codes_left: number
  passkeys: Passkey[]
}

export interface TwoFactorSetup {
  secret: string
  uri: string
  /** An SVG data URI. */
  qr: string
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await apiFetch(`/api/me/security${path}`, {
    method,
    credentials: 'same-origin',
    headers: method === 'GET' ? {} : csrfHeaders({ 'Content-Type': 'application/json' }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Security')
  return response.json() as Promise<T>
}

export const getSecurity = () => send<SecurityState>('GET', '')

export const startTwoFactor = (password: string) =>
  send<TwoFactorSetup>('POST', '/start', { password })

export const confirmTwoFactor = (code: string) =>
  send<{ recovery_codes: string[] }>('POST', '/confirm', { code })

export const renewRecoveryCodes = (password: string) =>
  send<{ recovery_codes: string[] }>('POST', '/recovery-codes', { password })

export const turnOffTwoFactor = (password: string) => send('POST', '/off', { password })

export async function addPasskey(password: string, name: string): Promise<void> {
  const options = await send<{ publicKey: Record<string, unknown> }>('POST', '/passkey-options', {
    password,
  })
  await send('POST', '/passkey', { credential: await makePasskey(options), name })
}

export const removePasskey = (id: number) => send('DELETE', `/passkeys/${id}`)
