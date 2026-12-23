/**
 * The one `fetch` the SPAs call for same-origin requests.
 *
 * It is plain `fetch` plus the two things every request needs after the
 * response arrives:
 *
 *  - An expired CSRF signature is renewed once and the request is retried, so
 *    a tab left open overnight does not fail its first save.
 *  - A 401 from an API path calls the handler the app registered with
 *    `configureApiFetch` (the member app sends the browser to /login).
 *
 * The request itself is passed through untouched: callers still set their own
 * credentials and CSRF header (`csrfHeaders()`), or use the JSON verbs in
 * `jsonVerbs.ts`, which do.
 */
import { getCsrfToken, setCsrfToken } from './csrf.js'

type UnauthorizedHandler = (url: URL) => void

let onUnauthorized: UnauthorizedHandler | null = null
let csrfRefresh: Promise<string> | undefined

/** Register what a 401 from `/api/...` or `/admin/api/...` should do. */
export function configureApiFetch(options: { onUnauthorized?: UnauthorizedHandler | null }): void {
  onUnauthorized = options.onUnauthorized ?? null
}

function requestUrl(input: RequestInfo | URL): URL | null {
  const raw =
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : input?.url
  try {
    return new URL(String(raw ?? ''), window.location.href)
  } catch {
    return null
  }
}

function isApiPath(pathname: string): boolean {
  return pathname.startsWith('/api/') || pathname.startsWith('/admin/api/')
}

async function renewCsrfToken(): Promise<string> {
  csrfRefresh ??= fetch('/api/auth/runtime-bootstrap?csrf_only=1', {
    credentials: 'same-origin',
    cache: 'no-store',
  })
    .then(async (renewed) => {
      if (!renewed.ok) return ''
      const payload = await renewed.json()
      if (typeof payload.csrf_token !== 'string' || !payload.csrf_token) return ''
      setCsrfToken(payload.csrf_token)
      return payload.csrf_token as string
    })
    .catch(() => '')
    .finally(() => {
      csrfRefresh = undefined
    })
  return csrfRefresh
}

/** Retry once when the server said this request's CSRF signature had expired. */
async function retryExpiredCsrf(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  response: Response,
  url: URL,
): Promise<Response> {
  if (response.status !== 400 || input instanceof Request || init?.body instanceof ReadableStream)
    return response
  const headers = new Headers(init?.headers)
  const sent = headers.get('X-CSRFToken') || headers.get('X-CSRF-Token')
  if (
    !sent ||
    url.origin !== window.location.origin ||
    !response.headers?.get('Content-Type')?.includes('json')
  )
    return response
  const body = await response
    .clone()
    .json()
    .catch(() => null)
  if ((body?.error || body?.message) !== 'The CSRF token has expired.') return response
  let token = getCsrfToken()
  if (!token || token === sent) token = await renewCsrfToken()
  if (!token || init?.signal?.aborted) return response
  headers.delete('X-CSRF-Token')
  headers.set('X-CSRFToken', token)
  return fetch(input, { ...init, headers })
}

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let response = await fetch(input, init)
  if (typeof window === 'undefined') return response
  const url = requestUrl(input)
  if (!url) return response
  response = await retryExpiredCsrf(input, init, response, url)
  if (
    response.status === 401 &&
    onUnauthorized &&
    url.origin === window.location.origin &&
    isApiPath(url.pathname)
  ) {
    onUnauthorized(url)
  }
  return response
}
