import { apiFetch, errorFromResponse, setCsrfToken } from '@oneirodex/ui'

export interface RuntimeBootstrap {
  csrf_token: string
  oidc_enabled: boolean
  oidc_display_name: string
}

export type Page =
  'login' | 'register' | 'reset-request' | 'reset-confirm' | 'confirm-email' | 'setup'
/** Which form an address shows. */
export function pageForPath(path: string): Page {
  if (path === '/setup' || path.startsWith('/setup/')) return 'setup'
  if (path === '/register') return 'register'
  if (path === '/reset_password_request') return 'reset-request'
  if (path.startsWith('/reset_password/')) return 'reset-confirm'
  if (path.startsWith('/confirm/')) return 'confirm-email'
  return 'login'
}

/** The one-time token in a reset or confirmation link. */
export function tokenForPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  if (parts.length <= 1) return ''
  try {
    return decodeURIComponent(parts[1])
  } catch {
    return ''
  }
}

/** Settings the page needs before anything can be sent. */
export async function loadBootstrap(): Promise<RuntimeBootstrap> {
  const response = await apiFetch('/api/auth/runtime-bootstrap', { credentials: 'same-origin' })
  if (!response.ok) throw await errorFromResponse(response, 'Load account page')
  const payload = (await response.json()) as RuntimeBootstrap
  setCsrfToken(payload.csrf_token)
  return payload
}
