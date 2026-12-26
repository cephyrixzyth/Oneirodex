import { apiFetch } from './apiFetch.js'
import { csrfHeaders } from './csrf.js'
import { errorFromResponse } from './envelopeError.js'
import { notifyAuthBoundary } from './authBoundary.js'
import { askForPasskey } from './passkeys.js'

export interface LoginResult {
  /** Where to go next. Missing when the account also needs a code. */
  next_url?: string
  /** The password was right; ask for a code and call {@link signInWithCode}. */
  second_factor?: boolean
}

/** End the current browser session using the server's CSRF-protected logout route. */
export async function signOut(): Promise<void> {
  const response = await apiFetch('/logout', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders(),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Sign out')
  notifyAuthBoundary()
}

export interface RegistrationResult {
  requested: true
  message: string
  next_url: string
}

export interface RegistrationCredentials {
  username: string
  email: string
  password: string
}

export interface PasswordResetResult {
  requested?: true
  reset?: true
  message?: string
  next_url?: string
}

export interface EmailConfirmationResult {
  confirmed: boolean
  already_confirmed: boolean
}

export interface SetupState {
  complete: boolean
  required: boolean
  step: number | null
  /** A fresh install asks for the code printed in the server log. */
  setup_code_required?: boolean
  platforms: Array<{ key: string; label: string }>
  settings: Record<string, unknown>
}

export async function loadSetupState(): Promise<SetupState> {
  const response = await apiFetch('/api/setup/state', { credentials: 'same-origin' })
  if (!response.ok) throw await errorFromResponse(response, 'Load setup')
  return response.json() as Promise<SetupState>
}

export async function submitSetupStep(payload: Record<string, unknown>): Promise<{
  step?: number
  complete?: boolean
  next_url?: string
  message?: string
}> {
  const response = await apiFetch('/api/setup/step', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Save setup step')
  return response.json()
}

/** Establish the same browser session as the classic login form. */
export async function signIn(
  credentials: { username: string; password: string },
  { next, signal }: { next?: string; signal?: AbortSignal } = {},
): Promise<LoginResult> {
  const query = next ? `?next=${encodeURIComponent(next)}` : ''
  const response = await apiFetch(`/api/auth/login${query}`, {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(credentials),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Sign in')
  const result = (await response.json()) as LoginResult
  if (!result.second_factor) notifyAuthBoundary()
  return result
}

async function finishSignIn(path: string, body: unknown, next?: string): Promise<LoginResult> {
  const query = next ? `?next=${encodeURIComponent(next)}` : ''
  const response = await apiFetch(`${path}${query}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Sign in')
  const result = (await response.json()) as LoginResult
  notifyAuthBoundary()
  return result
}

/** The second step: a code from the authenticator app, or a recovery code. */
export function signInWithCode(code: string, next?: string): Promise<LoginResult> {
  return finishSignIn('/api/auth/second-factor', { code }, next)
}

/** Ask this device for a passkey and sign in with it. */
export async function signInWithPasskey(next?: string): Promise<LoginResult> {
  const response = await apiFetch('/api/auth/passkey/options', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: '{}',
  })
  if (!response.ok) throw await errorFromResponse(response, 'Passkey')
  return finishSignIn('/api/auth/passkey', await askForPasskey(await response.json()), next)
}

/** Register by a valid invite link or an allow-listed email address. */
export async function registerAccount(
  credentials: RegistrationCredentials,
  { inviteToken, signal }: { inviteToken?: string; signal?: AbortSignal } = {},
): Promise<RegistrationResult> {
  const query = inviteToken ? `?token=${encodeURIComponent(inviteToken)}` : ''
  const response = await apiFetch(`/api/auth/register${query}`, {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(credentials),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Create account')
  return response.json() as Promise<RegistrationResult>
}

/** Request instructions; the response is identical for known and unknown email addresses. */
export async function requestPasswordReset(email: string): Promise<PasswordResetResult> {
  const response = await apiFetch('/api/auth/password-reset/request', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ email }),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Request password reset')
  return response.json() as Promise<PasswordResetResult>
}

/** Complete a reset using the opaque, short-lived token from the emailed link. */
export async function resetPassword(
  token: string,
  credentials: { password: string; confirm_password: string },
): Promise<PasswordResetResult> {
  const response = await apiFetch(`/api/auth/password-reset/${encodeURIComponent(token)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(credentials),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Reset password')
  return response.json() as Promise<PasswordResetResult>
}

/** Confirm mailbox ownership and set the password that becomes active for the account. */
export async function confirmEmail(
  token: string,
  credentials: { password: string; confirm_password: string },
): Promise<EmailConfirmationResult> {
  const response = await apiFetch(`/api/auth/confirm/${encodeURIComponent(token)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(credentials),
  })
  if (!response.ok) throw await errorFromResponse(response, 'Confirm email')
  return response.json() as Promise<EmailConfirmationResult>
}
