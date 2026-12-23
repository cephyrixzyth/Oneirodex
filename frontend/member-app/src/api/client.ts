/**
 * Member SPA fetch helpers: the shared JSON verbs bound to the member
 * sign-in page. Typed resource modules bind with
 * `memberResource(create*Api)` + `withMemberError` so they share this
 * requester and still throw the `errorFromBody` shape.
 */
import { createJsonVerbs, rethrowAsEnvelopeError } from '@oneirodex/ui'
import type { Requester } from '@oneirodex/api-client'

const verbs = createJsonVerbs({
  onUnauthorized: () => {
    window.location.href = '/login'
  },
})

export const { getJson, postJson, putJson, patchJson, deleteJson, send, sendResult } = verbs

/**
 * Bind one typed `create*Api` factory to the shared browser requester so a
 * resource module does not stand up a second transport (and does not pull the
 * whole composed client into the member bundle).
 */
export function memberResource<T>(factory: (request: Requester) => T): T {
  return factory(verbs.request)
}

/** Map `OneirodexApiError` onto the `errorFromBody` shape pages already catch. */
export async function withMemberError<T>(work: Promise<T>, label: string): Promise<T> {
  try {
    return await work
  } catch (err) {
    return rethrowAsEnvelopeError(err, label)
  }
}
