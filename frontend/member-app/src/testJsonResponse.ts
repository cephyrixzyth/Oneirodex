/**
 * Fetch mocks for `createBrowserRequester` / `unwrapResponse`.
 *
 * A 2xx response is only parsed when `Content-Type` includes `application/json`.
 * A 4xx/5xx body is read via `.text()`, not `.json()`.
 */
import { vi } from 'vitest'

export function jsonResponse(body: unknown, { ok = true, status = 200 } = {}): Promise<any> {
  const payload = typeof body === 'string' ? body : JSON.stringify(body ?? {})
  const response = {
    ok,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(payload),
    clone: () => response,
  }
  return Promise.resolve(response)
}

export function jsonFrom(result: any): Promise<any> {
  return Promise.resolve(result).then((res) => {
    if (res == null) return res
    if (
      res.headers &&
      typeof res.headers.get === 'function' &&
      typeof res.text === 'function' &&
      typeof res.json === 'function'
    ) {
      return res
    }
    const jsonFn = typeof res.json === 'function' ? () => res.json() : async () => res
    return Promise.resolve(jsonFn()).then((body) => {
      const response = {
        ok: res.ok !== false && (res.status == null || (res.status >= 200 && res.status < 300)),
        status: res.status ?? (res.ok === false ? 500 : 200),
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve(body),
        text: () => Promise.resolve(JSON.stringify(body ?? {})),
        clone: () => response,
      }
      return response
    })
  })
}

export function stubFetch(impl: (...args: any[]) => unknown) {
  const fn = vi.fn((...args: any[]) => jsonFrom(impl(...args)))
  vi.stubGlobal('fetch', fn)
  return fn
}

export function requestHeaders(call: any[] | undefined) {
  return new Headers(call?.[1]?.headers)
}
