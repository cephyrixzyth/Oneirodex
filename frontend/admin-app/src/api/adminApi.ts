/**
 * Admin SPA fetch helpers: the shared JSON verbs bound to the admin sign-in
 * URL, exported under the names admin call sites already use.
 */
import { createJsonVerbs, getCsrfToken, csrfHeaders, errorFromBody } from '@oneirodex/ui'

/** @deprecated import { getCsrfToken } from '@oneirodex/ui' — kept for admin call sites. */
export { getCsrfToken as csrfToken, csrfHeaders }

/**
 * Build an Error from a failed admin response. Still exported: components
 * that build their own request by hand (`SystemResetPanel`) import this
 * directly.
 */
export const adminError = errorFromBody

export function adminLoginUrl(
  pathname = window.location.pathname,
  search = window.location.search,
  hash = window.location.hash,
) {
  const next = `${pathname}${search}${hash}`
  return `/login?next=${encodeURIComponent(next)}`
}

const verbs = createJsonVerbs({
  onUnauthorized: () => {
    window.location.href = adminLoginUrl()
  },
})

/**
 * `postJsonResult` returns `{ ok, status, data }` without throwing on 4xx/5xx
 * (still redirects on 401). Used for scan conflict / 409 recovery.
 */
export const { send, getJson, postJson, putJson, deleteJson, postForm, putForm, postJsonResult } =
  verbs
