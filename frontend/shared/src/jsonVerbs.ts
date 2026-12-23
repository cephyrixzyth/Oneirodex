/**
 * JSON verbs for the SPAs, on `@oneirodex/api-client`'s browser transport.
 *
 * The transport sends the session cookie, adds `X-CSRFToken` to writes and
 * unwraps the API envelope. These verbs add the error shape pages catch
 * (`errorFromBody`: an `Error` with `.status`, `.error_code` and `.data`).
 * The admin and member apps each create one set with their own sign-in URL.
 */
import { createBrowserRequester, OneirodexApiError, type Requester } from '@oneirodex/api-client'

import { apiFetch } from './apiFetch.js'
import { getCsrfToken } from './csrf.js'
import { errorFromBody } from './envelopeError.js'

export type VerbOptions = { signal?: AbortSignal; label?: string }

function bodyData(body: unknown): Record<string, unknown> | null {
  if (body && typeof body === 'object') return body as Record<string, unknown>
  return body ? { error: String(body) } : null
}

/** Re-throw a transport error in the `errorFromBody` shape pages catch. */
export function rethrowAsEnvelopeError(err: unknown, label: string): never {
  if (err instanceof OneirodexApiError) throw errorFromBody(bodyData(err.body), err.status, label)
  throw err
}

function jsonInit(method: string, body: unknown, signal?: AbortSignal): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal,
  }
}

export function createJsonVerbs(options: { onUnauthorized: () => void }) {
  const request: Requester = createBrowserRequester({
    baseUrl: '',
    fetchImpl: apiFetch,
    csrfToken: getCsrfToken,
    onUnauthorized: options.onUnauthorized,
  })

  /** Any `RequestInit` (FormData, a body-less POST) with the same handling. */
  async function send<T = any>(url: string, init: RequestInit & { label?: string } = {}) {
    const { label, ...rest } = init
    try {
      return await request<T>(url, rest)
    } catch (err) {
      return rethrowAsEnvelopeError(err, label ?? url)
    }
  }

  /** Like `send`, but a 4xx/5xx answers `{ ok: false, status, data }` instead of throwing. */
  async function sendResult(url: string, init: RequestInit = {}) {
    try {
      const data = await request<any>(url, init)
      return { ok: true, status: 200, data: data ?? {} }
    } catch (err) {
      if (err instanceof OneirodexApiError) {
        return { ok: false, status: err.status, data: (bodyData(err.body) ?? {}) as any }
      }
      throw err
    }
  }

  return {
    request,
    send,
    sendResult,
    getJson: (url: string, { signal, label }: VerbOptions = {}) => send(url, { signal, label }),
    postJson: (url: string, body?: unknown, { signal, label }: VerbOptions = {}) =>
      send(url, { ...jsonInit('POST', body, signal), label }),
    putJson: (url: string, body?: unknown, { signal, label }: VerbOptions = {}) =>
      send(url, { ...jsonInit('PUT', body, signal), label }),
    patchJson: (url: string, body?: unknown, { signal, label }: VerbOptions = {}) =>
      send(url, { ...jsonInit('PATCH', body, signal), label }),
    deleteJson: (url: string, body?: unknown, { signal, label }: VerbOptions = {}) =>
      send(url, {
        ...(body === undefined ? { method: 'DELETE', signal } : jsonInit('DELETE', body, signal)),
        label,
      }),
    postForm: <T = unknown>(url: string, body: FormData) => send<T>(url, { method: 'POST', body }),
    putForm: <T = unknown>(url: string, body: FormData) => send<T>(url, { method: 'PUT', body }),
    postJsonResult: (url: string, body?: unknown) => sendResult(url, jsonInit('POST', body)),
  }
}
